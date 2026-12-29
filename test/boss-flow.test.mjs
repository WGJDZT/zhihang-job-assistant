import { test, suite, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright-core'
import { BossPilot } from '../server/boss-pilot.mjs'
import { BossWindow } from '../server/boss-window.mjs'

// Use the production origin for domain and path checks. DNS, browser networking
// and all requests are blocked independently of the application's own checks.
let browser
before(async () => {
  browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
  })
})
after(async () => browser?.close())

const nav = '<header><a href="/web/geek/chat">消息</a></header>'
const guest = '<header><a href="/web/user/">登录 / 注册</a></header>'
const scan = '<div class="login-box">扫码登录</div>'
const verification = '<div role="dialog" id="verify">请完成安全验证</div>'
const resume = {
  version: 'local-only',
  filename: '测试附件.docx',
  profile: { keywords: ['智能体'] },
}
const codes = ['first_001', 'prior_002', 'other_003']
const [first, prior, other] = codes.map((code) => 'boss-' + code)
const title = (code) => '测试研发岗' + code
const company = (code) => '测试公司' + code
const details = (code) => '/job_detail/' + code + '.html'
const cards = codes
  .map(
    (code) => `
  <li class="job-card-wrap"><a class="job-name" href="${details(code)}">${title(code)}</a>
    <span class="company-name">${company(code)}</span><span class="job-area">广州·天河区</span>
    <span class="salary">10-15K</span><ul class="tag-list"><li>本科</li><li>Python</li></ul>
  </li>`,
  )
  .join('')

function renderDetail(code, state) {
  const existing = state.opened.has(code)
  const blocked = state.before === code ? verification : ''
  const effect = existing
    ? 'location.href = "/web/geek/chat?job=' + code + '"'
    : state.after === code
      ? 'document.body.insertAdjacentHTML("beforeend", ' + JSON.stringify(verification) + ')'
      : 'button.innerText = "继续沟通"'
  return `${nav}${blocked}
    <div class="job-banner">
      <h1>${title(code)}</h1><span class="company-name">${company(code)}</span>
      <button id="act">${existing ? '继续沟通' : '立即沟通'}</button>
    </div>
    <script>
      const button = document.querySelector('#act')
      button.onclick = async () => {
        await noteClick('${existing ? 'chat' : 'greet'}', '${code}')
        ${effect}
      }
    </script>`
}

function renderChat(code, state) {
  const receipt = state.afterSend
    ? verification
    : `
    <div class="message-item item-myself"><div class="resume-card">
      <span class="resume-name">${resume.filename}</span><span>已送达</span>
    </div></div>`
  return `${nav}
    <div class="chat-conversation">
      <div class="chat-header">
        <span class="company-name">${company(code)}</span>
        <a class="job-name" href="${details(code)}">${title(code)}</a>
      </div>
      <div class="message-content">
        <div class="message-item item-friend">${state.approved ? '请发一份简历' : '你好'}</div>
      </div>
      <div class="message-controls"><button id="choose">选择附件简历</button></div>
    </div>
    <div class="choose-resume-dialog" hidden>
      <h3>请选择需要投递的附件简历</h3>
      <div class="list-item"><input type="radio" checked><span class="resume-name">${resume.filename}</span></div>
      <button id="send">确认发送</button>
    </div>
    <script>
      const picker = document.querySelector('.choose-resume-dialog')
      document.querySelector('#choose').onclick = async () => {
        await noteClick('choose', '${code}')
        picker.hidden = false
      }
      document.querySelector('#send').onclick = async () => {
        await noteClick('send', '${code}')
        picker.remove()
        document.querySelector('.message-content').insertAdjacentHTML('beforeend', ${JSON.stringify(receipt)})
      }
    </script>`
}

function setup(t, options = {}) {
  const state = { opened: new Set([codes[1]]), ...options }
  const catalog = new Map(),
    records = new Map()
  const visits = [],
    events = []
  let context
  const window = new BossWindow(async () => ({
    isConnected: () => !!context && browser.isConnected(),
    async close() {
      await context?.close()
    },
    async newContext(config) {
      context = await browser.newContext({ ...config, offline: true, serviceWorkers: 'block' })
      await context.exposeFunction('noteClick', (action, code) => {
        events.push(action + ':' + code)
        if (action === 'greet') state.opened.add(code)
      })
      await context.route('**/*', (route) => {
        const req = route.request()
        const url = new URL(req.url())
        if (
          !req.isNavigationRequest() ||
          req.method() !== 'GET' ||
          url.origin !== 'https://www.zhipin.com'
        )
          return route.abort()
        visits.push(url)
        const path = url.pathname
        const code = codes.find((key) => details(key) === path)
        let body
        if (path === '/web/user/') body = scan
        else if (path === '/web/geek/jobs') {
          if (state.scanning) body = scan
          else
            body =
              (state.guest ? guest : nav) +
              '<ul class="job-list-box">' +
              cards +
              '</ul>' +
              (state.challenge ? verification : '')
        } else if (code) body = renderDetail(code, state)
        else if (path === '/web/geek/chat' && codes.includes(url.searchParams.get('job'))) {
          body = renderChat(url.searchParams.get('job'), state)
        } else return route.abort()
        return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body })
      })
      return context
    },
  }))
  const pilot = new BossPilot({
    window,
    getResume: () => resume,
    lookup: (id) => catalog.get(id),
    getRecord: (id) => records.get(id),
    saveJobs: (list) => list.forEach((job) => catalog.set(job.id, job)),
    writeRecord(job, status, note) {
      events.push(status + ':' + job.id.slice(5))
      records.set(job.id, { status, note, filename: resume.filename })
    },
  })
  // Drive the periodic approval check explicitly instead of waiting ten minutes.
  clearInterval(pilot.timer)
  t.after(async () => {
    await pilot.command({ action: 'stop' })
    await window.close()
  })
  async function wait(phase) {
    const end = Date.now() + 15000
    let status
    do {
      status = pilot.status()
      if (!status.running || (status.phase === phase && phase === 'login')) break
      await delay(25)
    } while (Date.now() < end)
    assert.equal(status.phase, phase, JSON.stringify(status))
    return status
  }
  const command = (action, extras = {}) =>
    pilot.command({ action, version: resume.version, ...extras })
  async function connect() {
    await command('connect', { city: '广州' })
    if (state.scanning) {
      assert.equal((await wait('paused')).reason, 'login')
      await command('resume')
      await wait('login')
      assert.deepEqual(
        visits.map((u) => u.pathname),
        ['/web/geek/jobs'],
      )
      state.scanning = false
      await window.page.setContent(nav)
    }
    const status = await wait('idle')
    assert.ok(status.loggedIn && status.searched)
    assert.deepEqual(status.ids, [first, prior, other])
    assert.equal(visits[0].searchParams.get('query'), '智能体')
    assert.equal(visits[0].searchParams.get('city'), '101280100')
  }
  async function continueAfterCheck() {
    await window.page.locator('#verify').evaluate((node) => node.remove())
    await command('resume')
  }
  return {
    pilot,
    window,
    command,
    connect,
    wait,
    state,
    visits,
    events,
    records,
    continueAfterCheck,
  }
}

suite('BOSS 直聘离线投递流程', { concurrency: true }, () => {
  test('先搜公开职位，单独扫码登录保留本轮结果，不会自动发起沟通', async (t) => {
    const { command, wait, window, visits, events } = setup(t, { guest: true })
    await command('search', { city: '广州', maxPages: 1 })
    const result = await wait('idle')
    assert.deepEqual(
      visits.map((u) => u.pathname),
      ['/web/geek/jobs'],
    )
    assert.ok(!result.loggedIn && result.searched)
    assert.deepEqual(result.ids, [first, prior, other])
    await assert.rejects(command('greet', { ids: [first], confirm: 'greet-only' }), /登录/)
    await command('login')
    assert.equal((await wait('login')).operation, 'login')
    await window.page.setContent(nav)
    const done = await wait('idle')
    assert.ok(done.loggedIn)
    assert.deepEqual(done.ids, result.ids)
    assert.deepEqual(done.searchStats, result.searchStats)
    assert.deepEqual(
      visits.map((u) => u.pathname),
      ['/web/geek/jobs', '/web/user/'],
    )
    assert.deepEqual(events, [])
  })

  test('公开搜索遇到验证不读遮罩下的职位、不跳到登录页、不继续翻页', async (t) => {
    const { command, wait, state, visits, events, continueAfterCheck } = setup(t, {
      guest: true,
      challenge: true,
    })
    await command('search', { city: '广州', maxPages: 1 })
    const paused = await wait('paused')
    assert.equal(paused.reason, 'verify')
    assert.deepEqual(paused.ids, [])
    assert.deepEqual(
      visits.map((u) => u.pathname),
      ['/web/geek/jobs'],
    )
    state.challenge = false
    await continueAfterCheck()
    assert.deepEqual((await wait('idle')).ids, [first, prior, other])
    assert.deepEqual(events, [])
  })

  test('扫码后跳回空白只暂停一次，点重试才重新打开，确认后不重复搜索', async (t) => {
    const { command, wait, window, visits, events } = setup(t)
    await command('login')
    await wait('login')
    await window.page.goto('about:blank')
    assert.equal((await wait('paused')).reason, 'blank')
    assert.equal(visits.length, 1)
    await command('resume')
    await wait('login')
    assert.deepEqual(
      visits.map((u) => u.pathname),
      ['/web/user/', '/web/user/'],
    )
    await window.page.setContent(nav)
    assert.equal((await wait('idle')).loggedIn, true)
    assert.deepEqual(events, [])
  })

  test('模拟扫码后自动搜索，仅对选中且未沟通过的岗位开聊，获准后才发送一次附件', async (t) => {
    const { pilot, command, connect, wait, state, visits, events, records } = setup(t, {
      scanning: true,
    })
    await connect()
    const ids = [first, prior, first]
    await assert.rejects(command('greet', { ids, watch: true, confirm: 'greet-only' }), /确认/)
    await assert.rejects(
      command('greet', { ids: [first, 'boss-missing'], confirm: 'greet-only' }),
      /失效/,
    )
    assert.deepEqual(events, [])
    await command('greet', { ids, watch: true, confirm: 'greet-then-send-approved' })
    assert.deepEqual((await wait('idle')).watchIds, [first])
    assert.deepEqual(events, [
      'opening:first_001',
      'greet:first_001',
      'greeted:first_001',
      'existing:prior_002',
    ])
    assert.equal(records.has(other), false)
    await assert.rejects(command('greet', { ids: [first], confirm: 'greet-only' }), /已有记录/)
    const check = async () => {
      pilot.nextCheck = Date.now() - 1
      pilot.tick()
      return wait('idle')
    }
    assert.deepEqual((await check()).watchIds, [first])
    assert.equal(records.get(first).status, 'waiting')
    assert.deepEqual(events.slice(-2), ['chat:first_001', 'waiting:first_001'])
    state.approved = true
    assert.deepEqual((await check()).watchIds, [])
    assert.deepEqual(events.slice(-5), [
      'chat:first_001',
      'choose:first_001',
      'sendingResume:first_001',
      'send:first_001',
      'resumeSent:first_001',
    ])
    await assert.rejects(
      command('attach', { ids: [first], confirm: 'send-approved-resume' }),
      /仅能检查/,
    )
    assert.ok(!visits.some((u) => u.pathname === details(codes[2])))
  })

  test('点击前出现验证保留当前岗位，点击后验证则标记待核对，恢复时不重发', async (t) => {
    const { command, connect, wait, state, visits, events, records, continueAfterCheck } = setup(
      t,
      {
        before: codes[0],
        after: codes[0],
      },
    )
    await connect()
    await command('greet', { ids: [first, other], confirm: 'greet-only' })
    const before = await wait('paused')
    assert.equal(before.reason, 'verify')
    assert.equal(before.activeId, first)
    assert.deepEqual(events, [])
    state.before = ''
    await continueAfterCheck()
    const after = await wait('paused')
    assert.equal(after.reason, 'verify')
    assert.equal(after.activeId, other)
    assert.equal(records.get(first).status, 'review')
    assert.deepEqual(events, ['opening:first_001', 'greet:first_001', 'review:first_001'])
    await continueAfterCheck()
    assert.deepEqual((await wait('idle')).watchIds, [])
    assert.equal(records.get(other).status, 'greeted')
    assert.deepEqual(
      events.filter((e) => e.startsWith('greet:')),
      ['greet:first_001', 'greet:other_003'],
    )
    assert.equal(visits.filter((u) => u.pathname === details(codes[0])).length, 2)
    assert.ok(!events.some((e) => e.startsWith('send:')))
  })

  test('附件确认后出现验证，不自动重发，也不把待核对记作已送达', async (t) => {
    const { command, connect, wait, events, records, continueAfterCheck } = setup(t, {
      approved: true,
      afterSend: true,
    })
    await connect()
    await command('greet', { ids: [prior], confirm: 'greet-only' })
    await wait('idle')
    assert.deepEqual(events, ['existing:prior_002'])
    await command('attach', { ids: [prior], confirm: 'send-approved-resume' })
    assert.equal((await wait('paused')).reason, 'verify')
    assert.equal(records.get(prior).status, 'review')
    await continueAfterCheck()
    await wait('idle')
    assert.deepEqual(events, [
      'existing:prior_002',
      'chat:prior_002',
      'choose:prior_002',
      'sendingResume:prior_002',
      'send:prior_002',
      'review:prior_002',
    ])
  })
})

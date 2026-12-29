import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { readFileSync } from 'node:fs'
import { listOperation } from '../server/job-view.mjs'

const content = readFileSync(new URL('../extension/list.js', import.meta.url), 'utf8')
const receiver = readFileSync(new URL('../extension/receiver.js', import.meta.url), 'utf8')
let browser, page
let body = ''
const list = 'https://www.zhipin.com/web/geek/jobs?city=101280100&query=test'
const guest = '<header><a href="/web/user/">登录 / 注册</a></header>'
const signed = '<header><a href="/web/geek/chat">消息</a></header>'
const next = '<button onclick="document.title+=1">下一页</button>'
const card = (n, url = true) =>
  '<li class="job-card-wrap"><div class="job-card-box">' +
  (url
    ? '<a class="job-name" href="/job_detail/trial_' +
      n +
      '.html?token=ignore#abc">嵌入式开发' +
      n +
      '</a>'
    : '<span class="job-name">嵌入式开发' + n + '</span>') +
  '<span class="job-salary">15-20K·13薪</span><div class="job-card-footer"><span class="boss-name">示例科技</span>' +
  '<span class="company-location">广州·天河区</span></div>' +
  '<ul class="tag-list"><li>本科</li><li>3-5年</li><li>STM32</li><li hidden>隐藏</li></ul></div></li>'
const inspect = () => page.evaluate(() => globalThis.zhBossList.inspect())
const advance = () => page.evaluate(() => globalThis.zhBossList.advance().state)
const checkGate = () => page.evaluate(() => globalThis.zhBossList.checkGate())
async function render(html, url = list) {
  body = html
  await page.goto(url)
}
before(async () => {
  browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
  })
  page = await browser.newPage({ offline: true, serviceWorkers: 'block' })
  await page.addInitScript({ content })
  await page.route('**/*', (route) =>
    route.request().isNavigationRequest()
      ? route.fulfill({ contentType: 'text/html; charset=utf-8', body })
      : route.abort(),
  )
})
after(async () => browser?.close())

test('职航内置窗口区分扫码后的默认页、其他城市和验证页，不收录默认列表', async () => {
  const check = () => page.evaluate(listOperation(list))
  const landing = 'https://www.zhipin.com/web/geek/jobs'
  const jobs = signed + '<ul>' + card(4).replace('广州', '东莞') + '</ul>'
  await render(jobs, landing)
  assert.deepEqual(await check(), { state: 'lostSearch' })
  await render(jobs + '<div class="security-check">安全验证</div>', landing)
  assert.deepEqual(await check(), { state: 'verify' })
  await render(jobs + '<div class="login-mask">请先登录</div>', landing)
  assert.deepEqual(await check(), { state: 'login' })
  await render(jobs + '<div role="alert">访问频繁</div>', landing)
  assert.deepEqual(await check(), { state: 'limit' })
  for (const url of [
    landing + '?city=101281600',
    landing + '?query=test',
    landing + '#other',
    list.replace('101280100', '101281600'),
  ]) {
    await render(jobs, url)
    assert.deepEqual(await check(), { state: 'changed' })
  }
  const signature = JSON.stringify(['https://www.zhipin.com/job_detail/trial_4.html'])
  for (const [url, overlay, state] of [
    [landing + '?city=101281600', '<div class="login-modal">扫码登录</div>', 'login'],
    [list.replace('101280100', '101281600'), '<div role="dialog">滑块验证</div>', 'verify'],
  ]) {
    await render(jobs + overlay + next, url)
    assert.deepEqual(await check(), { state })
    assert.deepEqual(await page.evaluate(listOperation(list, signature)), { state })
    assert.equal(await page.title(), '')
  }
  await render(signed + '<ul>' + card(5) + '</ul>')
  assert.equal((await check()).state, 'ready')
})

test('扫码浮层与滑块验证优先于列表，验证码登录仍按登录处理', async () => {
  for (const [overlay, state] of [
    ['<header><div role="dialog">请用 BOSS 直聘 App 扫一扫</div></header>', 'login'],
    ['<header><div class="login-modal">扫描二维码登录</div></header>', 'login'],
    ['<div style="position:fixed;inset:0">请用手机扫码</div>', 'login'],
    ['<div role="dialog">请先完成验证码登录</div>', 'login'],
    ['<div role="dialog">账号登录 / 短信登录</div>', 'login'],
    ['<div role="dialog"><iframe title="验证码登录" srcdoc=""></iframe></div>', 'login'],
    ['<header><div class="login-modal">请进行滑块验证</div></header>', 'verify'],
    ['<div class="login-dialog">请按住滑块完成拼图</div>', 'verify'],
  ]) {
    await render(guest + card(1) + overlay + next)
    assert.equal(await checkGate(), state, overlay)
    assert.deepEqual(await inspect(), { state })
    assert.equal(await advance(), state)
    assert.equal(await page.title(), '')
  }
})

test('检查登录门槛时忽略顶部链接、侧栏扫码和隐藏弹层，不读取岗位内容或推进', async () => {
  const layout =
    '<div id="app" style="position:fixed;inset:0">' +
    '<header><a class="login-box" href="/web/user/">登录 / 注册</a></header>' +
    '<aside><div class="login-qrcode">请使用手机扫描二维码登录</div></aside>' +
    '<div hidden class="login-modal">扫码登录</div>'
  await render(layout + '</div>')
  assert.equal(await checkGate(), '')
  await render(layout + '<ul>' + card(1) + '</ul>' + next + '</div>')
  assert.equal((await inspect()).state, 'ready')
  await page.locator('.job-name').evaluate((el) => {
    Object.defineProperty(el, 'innerText', {
      get() {
        throw Error('门槛检查不应读取岗位内容')
      },
    })
  })
  assert.equal(await checkGate(), '')
  assert.equal(await page.title(), '')
})

test('扩展只导出可见职位字段，游客提示不阻断读取或翻页', async () => {
  await render(
    guest +
      '<aside><form class="login-form">扫码登录后查看更多</form></aside><ul class="job-list">' +
      card(1) +
      card(1) +
      card(2, false) +
      '</ul>' +
      next,
  )
  const info = await inspect()
  assert.equal(info.state, 'ready')
  assert.equal(info.loggedIn, false)
  assert.equal(info.items.length, 2)
  assert.deepEqual(info.items[0], {
    title: '嵌入式开发1',
    company: '示例科技',
    city: '广州',
    description: 'STM32',
    salary: '15-20K·13薪',
    education: '本科',
    experience: '3-5年',
    url: 'https://www.zhipin.com/job_detail/trial_1.html',
  })
  assert.equal(info.items[1].url, '')
  assert.equal(await advance(), 'advanced')
  assert.equal(await page.title(), '1')
})

test('扩展按登录导航识别状态，过滤外链、歧义链接、隐藏和含联系方式的卡片', async () => {
  await render(
    signed +
      '<ul>' +
      card(1) +
      '<li class="job-card-wrapper"><a href="https://m.zhipin.com/job_detail/trial_2.html?x=ignore">' +
      '<div class="job-title"><span class="job-name">固件实习生</span><span class="job-area">深圳市南山区</span></div>' +
      '<span class="salary">200-300元/天</span><div class="job-info">经验不限 大专及以上</div></a>' +
      '<h3 class="company-name"><a href="/gongsi/demo">云谷电子</a></h3></li>' +
      card(3).replace('/job_detail/', 'https://evil.test/job_detail/') +
      card(4).replace('示例科技', 'somebody@example.org') +
      card(5).replace(
        'job-card-box">',
        'job-card-box"><a href="/job_detail/other_9.html">其他</a>',
      ) +
      '<div hidden>' +
      card(6) +
      '</div><div style="filter:blur(2px)">' +
      card(7) +
      '</div>' +
      '<div class="chat-wrap">' +
      card(8) +
      '</div><div class="job-detail-box">' +
      card(9) +
      '</div></ul>',
  )
  const result = await inspect()
  assert.equal(result.loggedIn, true)
  assert.equal(result.items.length, 2)
  assert.equal(result.items[1].city, '深圳')
  assert.equal(result.items[1].education, '大专及以上')
  assert.equal(result.items[1].salary, '200-300元/天')
  assert.equal(result.items[1].url, 'https://www.zhipin.com/job_detail/trial_2.html')
  assert.doesNotMatch(JSON.stringify(result), /example.org|ignore|token|隐藏/)
})

test('扩展在点击前重新检查验证、登录门槛、限流和遮罩，拒绝访问非搜索页', async () => {
  for (const [html, state] of [
    ['<div role="dialog">请先登录后继续</div>', 'login'],
    ['<div style="position:fixed;inset:0"><div class="login-box">扫码登录</div></div>', 'login'],
    ['<div class="dialog-login">登录<div>请完成安全验证</div></div>', 'verify'],
    ['<p class="notice">请求过于频繁</p>', 'limit'],
    ['<div role="dialog">确认</div>', 'unknown'],
  ]) {
    await render(signed + card(1) + next)
    assert.equal((await inspect()).state, 'ready')
    await page.evaluate((html) => document.body.insertAdjacentHTML('beforeend', html), html)
    assert.equal(await advance(), state)
    assert.deepEqual(await inspect(), { state })
    assert.equal(await page.title(), '')
  }
  for (const url of [
    'https://www.zhipin.com/web/geek/chat',
    'https://www.zhipin.com/web/geek/resume',
    'https://www.zhipin.com.invalid/web/geek/jobs',
    'http://www.zhipin.com/web/geek/jobs',
  ]) {
    await render(card(1) + next, url)
    assert.equal((await inspect()).state, 'unknown')
    assert.equal(await advance(), 'unknown')
  }
  await render(guest + '<div class="no-data">暂无符合条件的职位</div>' + card(1))
  assert.deepEqual(await inspect(), { state: 'empty' })
  await render(guest + '<div class="job-list-box"></div>')
  assert.equal((await inspect()).state, 'loading')
})

test('扩展只允许唯一的下一页或加载更多，屏蔽沟通、详情、非原搜索和禁用按钮', async () => {
  const inert =
    '<div class="pagination"><button disabled>下一页</button><button class="next">立即沟通</button>' +
    '<a href="/web/geek/chat">下一页</a><a href="?query=other">下一页</a><a href="https://example.org">下一页</a></div>' +
    '<div class="job-detail-box">' +
    next +
    '</div>'
  await render(card(1) + inert)
  assert.equal(await advance(), 'end')
  await render(card(1) + inert + next + next)
  assert.equal(await advance(), 'unknown')
  assert.equal(await page.title(), '')
  await render(
    card(1) +
      inert +
      '<div class="options-pages"><button onclick="document.title=1"><i class="ui-icon-arrow-right">›</i></button></div>',
  )
  assert.equal(await advance(), 'advanced')
  assert.equal(await page.title(), '1')
  await render(
    card(1, false) + '<button onclick="document.title=2">加载更多职位</button>',
    'https://www.zhipin.com/c101280100/',
  )
  assert.equal(await advance(), 'advanced')
  assert.equal(await page.title(), '2')
})

test('扩展滚动无链接的职位列表，每次只返回最后 50 个去重结果', async () => {
  await render(
    '<style>.job-list-box{overflow:auto;height:60px}</style><div class="job-list-box"><ul>' +
      Array.from({ length: 55 }, (_, i) => card(i, false)).join('') +
      '</ul></div>',
    'https://www.zhipin.com/web/geek/job',
  )
  const result = await inspect()
  assert.equal(result.items.length, 50)
  assert.equal(result.items[0].title, '嵌入式开发5')
  assert.equal(result.items.at(-1).title, '嵌入式开发54')
  assert.equal(await advance(), 'advanced')
  assert.ok(await page.locator('.job-list-box').evaluate((el) => el.scrollTop > 0))
  assert.equal(await advance(), 'end')
})

test('扩展翻页在一次读取中复核最新签名，缺失或过期时不点击、不滚动', async () => {
  await render(
    guest +
      '<div class="job-list" style="overflow:auto;height:150px"><ul>' +
      Array.from({ length: 90 }, (_, i) => card(i, i % 2 === 0)).join('') +
      '</ul></div>' +
      next,
  )
  await page.evaluate((source) => {
    // Exercise the message receiver with a local runtime and count style
    // checks on one common ancestor. No wall-clock threshold is needed.
    let receive
    const runtime = { id: 'test', onMessage: { addListener: (fn) => (receive = fn) } }
    new Function('chrome', source)({ runtime })
    const list = document.querySelector('.job-list')
    const style = window.getComputedStyle
    window.step = (signature) => {
      let checks = 0
      let reply
      window.getComputedStyle = (node, ...args) => {
        if (node === list) checks++
        return style(node, ...args)
      }
      try {
        receive(
          {
            channel: 'zhihang-list',
            action: 'advance',
            city: '101280100',
            query: 'test',
            signature,
          },
          { id: runtime.id },
          (result) => (reply = result),
        )
      } finally {
        window.getComputedStyle = style
      }
      return { state: reply.state, checks, top: list.scrollTop }
    }
  }, receiver)
  const step = (key) => page.evaluate((key) => window.step(key), key)
  const snapshot = async () =>
    JSON.stringify((await inspect()).items.map((j) => j.url || [j.title, j.company, j.city]))
  const key = await snapshot()
  assert.equal((await step()).state, 'changed')
  assert.equal((await step('')).state, 'changed')
  await page
    .locator('.job-name')
    .last()
    .evaluate((el) => (el.textContent = '新岗位'))
  assert.deepEqual(await step(key), { state: 'changed', checks: 1, top: 0 })
  const current = await snapshot()
  assert.notEqual(key, current)
  assert.equal(await page.title(), '')
  assert.deepEqual(await step(current), { state: 'advanced', checks: 1, top: 0 })
  assert.equal(await page.title(), '1')
  await page.locator('button').evaluate((el) => el.remove())
  assert.equal((await step(key)).top, 0)
  assert.ok((await step(current)).top > 0)
})

test('翻页签名相同仍须重新检查新弹窗、验证、限流和模糊遮罩', async () => {
  await render(signed + '<div id="list">' + card(1) + '</div>' + next)
  const key = JSON.stringify((await inspect()).items.map((j) => j.url))
  for (const [html, state] of [
    ['<div class="security-check">安全验证</div>', 'verify'],
    ['<div role="alert">访问过于频繁</div>', 'limit'],
    ['<div class="login-dialog">登录</div>', 'login'],
    ['<div role="dialog">确认</div>', 'unknown'],
  ]) {
    await page.evaluate((html) => document.body.insertAdjacentHTML('beforeend', html), html)
    assert.deepEqual(await page.evaluate((key) => window.zhBossList.advance(key), key), { state })
    await page.evaluate(() => document.body.lastElementChild.remove())
  }
  await page.locator('#list').evaluate((el) => (el.style.filter = 'blur(2px)'))
  assert.equal((await page.evaluate((key) => window.zhBossList.advance(key), key)).state, 'loading')
  assert.equal(await page.title(), '')
})

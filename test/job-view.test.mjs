import test from 'node:test'
import assert from 'node:assert/strict'
import { JobView, listOperation } from '../server/job-view.mjs'
import { BossPilot } from '../server/boss-pilot.mjs'

const plan = ['101280100', '101280600'].map((city) => ({
  url: 'https://www.zhipin.com/web/geek/jobs?city=' + city + '&query=STM32',
}))

test('后台等待由本机服务计时，不点击网页，关闭后立刻结束', async () => {
  const view = new JobView('', plan, () => assert.fail('计时不应启动浏览器'))
  for (const ms of [0, -1, 0.5, 1601, '100', null]) {
    await assert.rejects(view.command({ op: 'wait', ms }), /时间/)
  }
  assert.equal((await view.command({ op: 'wait', ms: 2 })).state, 'elapsed')
  const waiting = view.command({ op: 'wait', ms: 1600 })
  await assert.rejects(view.command({ op: 'read' }), /等待/)
  view.close()
  assert.equal((await waiting).state, 'closed')
})

test('内置窗口只接受计划内下一组，禁止注入脚本，遇验证时不跳转', async () => {
  const commands = []
  let gate = 'ready',
    closed = 0
  const view = new JobView('', plan, async () => ({
    request: async (req) => {
      commands.push(req)
      return { state: req.action === 'open' ? 'opened' : gate }
    },
    close: () => closed++,
  }))
  const open = (index) => view.command({ op: 'open', url: plan[index].url })
  await assert.rejects(open(1), /计划/)
  await assert.rejects(view.command({ op: 'open', url: 'https://example.com' }), /计划/)
  await assert.rejects(view.command({ op: 'execute' }), /无效/)
  assert.equal((await open(0)).state, 'opened')
  await view.command({ op: 'read', script: 'untrustedFunction()' })
  assert.equal(commands[1].script, listOperation(plan[0].url))
  assert.ok(!commands[1].script.includes('untrustedFunction'))
  await assert.rejects(view.command({ op: 'advance', signature: {} }), /核对/)
  gate = 'verify'
  assert.equal((await open(1)).state, 'verify')
  assert.equal(commands.filter((c) => c.action === 'open').length, 1)
  gate = 'ready'
  assert.equal((await open(1)).state, 'opened')
  view.close()
  assert.equal(closed, 1)
  assert.equal((await view.command({ op: 'read' })).state, 'closed')
})

test('默认列表只恢复到后端原计划，重新检查验证，恢复不推进组号', async () => {
  let state = 'lostSearch'
  const opened = []
  const view = new JobView('', plan, async () => ({
    request: async ({ action, url }) => {
      if (action === 'open') {
        opened.push(url)
        return { state: 'opened' }
      }
      return { state }
    },
  }))
  const restore = () => view.command({ op: 'restore', url: 'https://example.org/' })
  await assert.rejects(restore(), /先打开/)
  await view.command({ op: 'open', url: plan[0].url })
  for (state of ['login', 'limit', 'verify', 'changed', 'loading', 'unknown', 'ready']) {
    assert.equal((await restore()).state, state)
  }
  state = 'lostSearch'
  assert.equal((await restore()).state, 'opened')
  assert.equal((await restore()).state, 'repeatedReset')
  assert.equal(view.index, 0)
  assert.deepEqual(opened, [plan[0].url, plan[0].url])
})

test('换组或恢复前核对页面，保留最小化状态和验证提示，不返回无关职位', async () => {
  let state = 'loading'
  const opened = []
  const view = new JobView('', plan, async () => ({
    request: async ({ action, url }) => {
      if (action === 'open') {
        opened.push(url)
        return { state: 'opened' }
      }
      return { state, minimized: true, items: [{ title: '其他岗位' }] }
    },
  }))
  await view.command({ op: 'open', url: plan[0].url })
  for (state of ['loading', 'verify', 'login', 'limit']) {
    for (const op of ['open', 'restore']) {
      assert.deepEqual(await view.command({ op, url: plan[1].url }), { state, minimized: true })
    }
  }
  assert.deepEqual(opened, [plan[0].url])
  assert.equal(view.index, 0)
})

test('停止等待启动中的窗口，不再导航', async () => {
  const pending = Promise.withResolvers()
  let closed = 0
  const window = new JobView('', plan, () => pending.promise)
  const result = window.command({ op: 'open', url: plan[0].url })
  window.close()
  pending.resolve({ close: () => closed++, request: () => assert.fail('不应打开网页') })
  assert.equal((await result).state, 'closed')
  assert.equal(closed, 1)
})

test('同一份简历只有一轮内置搜岗，窗口失联时清理，不触发沟通', async (t) => {
  let closed = 0
  const pilot = new BossPilot({
    window: { open: false },
    getResume: () => ({ version: 'v', profile: { keywords: ['嵌入式'] } }),
    createView: () => ({ close: () => closed++, command: () => ({ state: 'opened' }) }),
  })
  t.after(() => clearInterval(pilot.timer))
  const start = () => pilot.browserCommand({ action: 'start', version: 'v', builtIn: true })
  const { run } = start()
  assert.throws(start, /其他窗口/)
  assert.throws(
    () => pilot.browserCommand({ action: 'view', op: 'open', version: 'v', run: 'invalid' }),
    /结束/,
  )
  assert.equal(
    (await pilot.browserCommand({ action: 'view', op: 'open', version: 'v', run })).state,
    'opened',
  )
  assert.ok(pilot.status().viewActive)
  pilot.browserRun.lastSeen = Date.now() - 190000
  pilot.tick()
  assert.equal(closed, 1)
  assert.equal(pilot.status().viewActive, false)
  assert.equal(pilot.status().loggedIn, false)
  assert.deepEqual(pilot.status().watchIds, [])
})

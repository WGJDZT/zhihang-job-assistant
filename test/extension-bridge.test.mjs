import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

const source = (file) => readFileSync(new URL('../extension/' + file, import.meta.url), 'utf8')
const origin = 'http://127.0.0.1:4318'
const url = 'https://www.zhipin.com/web/geek/jobs?city=101280100&query=STM32'
const next = url.replace('STM32', 'Linux')
const owner = {
  id: 'test-extension',
  documentId: 'doc',
  documentLifecycle: 'active',
  origin,
  url: origin + '/',
  frameId: 0,
  tab: { id: 5, windowId: 2 },
}
const items = [{ url: 'https://www.zhipin.com/job_detail/sample123.html' }]
const signature = JSON.stringify(items.map((j) => j.url))

// Each simulated restart gets a fresh worker and keeps only chrome.storage.session.
function fixture() {
  let worker, receiver
  const storage = {}
  const calls = []
  const tab = { id: 8, windowId: 2, status: 'complete' }
  const state = { state: 'ready', loggedIn: false, items }
  const runtime = {
    id: owner.id,
    onMessage: {
      addListener(fn) {
        worker = fn
      },
    },
  }
  const chrome = {
    runtime,
    storage: {
      session: {
        get: async () => ({ ...storage }),
        set: async (obj) => Object.assign(storage, obj),
        remove: async (key) => delete storage[key],
      },
    },
    tabs: {
      onRemoved: { addListener() {} },
      async create(opts) {
        calls.push('create')
        tab.url = opts.url
        return tab
      },
      async get(id) {
        if (id !== tab.id) throw Error('tab closed')
        return { ...tab }
      },
      async update(id, opts) {
        assert.equal(id, tab.id)
        calls.push(opts.url ? 'navigate' : 'focus')
        Object.assign(tab, opts)
      },
      async sendMessage(id, msg, opts) {
        assert.equal(id, tab.id)
        assert.equal(opts.frameId, 0)
        let result
        receiver(msg, { id: runtime.id }, (value) => {
          result = value
        })
        return result
      },
    },
    windows: {
      async update(id) {
        assert.equal(id, tab.windowId)
      },
    },
  }
  const page = {
    chrome: {
      runtime: {
        id: runtime.id,
        onMessage: {
          addListener(fn) {
            receiver = fn
          },
        },
      },
    },
    URL,
    get location() {
      return new URL(tab.url || url)
    },
    zhBossList: {
      inspect: () => state,
      // The list reader now combines the live gate, signature check and
      // click. Its DOM implementation is covered by extension-list.test.
      advance(expected) {
        if (state.state !== 'ready') return { state: state.state }
        if (expected !== signature) return { state: 'changed' }
        calls.push('advance')
        return { state: 'advanced' }
      },
    },
  }
  page.window = page.top = page
  runInNewContext(source('receiver.js'), page)
  const restart = () => runInNewContext(source('worker.js'), { chrome, URL, URLSearchParams })
  restart()
  const send = (action, extra = {}, sender = owner) =>
    new Promise((resolve) => {
      if (!worker({ run: 'run1', action, ...extra }, sender, resolve)) resolve(null)
    })
  return { tab, calls, state, send, restart, receiver }
}

test('扩展拒绝非职航、子框架、失效文档、伪造目标和任意命令', async () => {
  const { calls, send, receiver } = fixture()
  for (const patch of [
    { id: 'outsider' },
    { origin: 'http://127.0.0.1:4319' },
    { url: origin + '/elsewhere' },
    { frameId: 2 },
    { documentLifecycle: 'cached' },
    { tab: undefined },
  ])
    assert.equal(await send('open', { url }, { ...owner, ...patch }), null)
  for (const dest of [
    'invalid',
    url.replace('https:', 'http:'),
    url.replace('www.', 'name@www.'),
    url.replace('.com', '.com.example'),
    url.replace('/jobs', '/chat'),
    url + '&other=yes',
    url + '&query=duplicate',
    url + '#fragment',
    url + '@example.org',
    url + '123456',
    url.replace('101280100', '0'),
  ])
    assert.equal((await send('open', { url: dest })).state, 'unknown')
  assert.equal(await send('greet'), null)
  receiver({ channel: 'zhihang-list', action: 'advance', signature }, owner, () => assert.fail())
  assert.deepEqual(calls, [])
})

test('扩展复用本轮搜索标签，游客可翻页，签名和群组不符时不点击，重启后仍隔离任务', async () => {
  const { calls, send, tab, restart } = fixture()
  assert.equal((await send('ping')).version, 1)
  assert.equal((await send('open', { url })).state, 'opened')
  restart()
  assert.equal((await send('read')).loggedIn, false)
  assert.equal((await send('read', { run: 'other' })).state, 'closed')
  assert.equal((await send('read', {}, { ...owner, tab: { id: 11 } })).state, 'closed')
  assert.equal((await send('advance', { signature: 'stale' })).state, 'changed')
  assert.equal((await send('advance', { signature })).state, 'advanced')
  assert.equal((await send('open', { url: next })).state, 'opened')
  assert.equal(tab.url, next)
  tab.url = url
  assert.equal((await send('advance', { signature })).state, 'changed')
  tab.url = next.replace('101280100', '101280600')
  assert.equal((await send('read')).state, 'changed')
  assert.equal((await send('open', { url })).state, 'changed')
  tab.url = next
  assert.equal((await send('focus')).state, 'focused')
  assert.equal((await send('close')).state, 'closed')
  assert.equal((await send('read')).state, 'closed')
  assert.deepEqual(calls, ['create', 'advance', 'navigate', 'focus'])
})

test('扩展遇验证、登录门槛和用户切换标签内容时暂停，不导航到新词', async () => {
  const { calls, send, tab, state } = fixture()
  await send('open', { url })
  for (const reason of ['verify', 'limit', 'login', 'unknown']) {
    state.state = reason
    assert.equal((await send('open', { url: next })).state, reason)
    assert.equal((await send('advance', { signature })).state, reason)
  }
  state.state = 'ready'
  for (const [dest, expected] of [
    ['https://login.zhipin.com/', 'login'],
    ['https://www.zhipin.com/web/security-check.html', 'verify'],
    ['https://www.zhipin.com/web/geek/chat', 'changed'],
    ['https://example.org/', 'changed'],
    [undefined, 'changed'],
  ]) {
    tab.url = dest
    assert.equal((await send('open', { url: next })).state, expected)
    assert.equal((await send('read')).state, expected)
  }
  assert.deepEqual(calls, ['create'])
})

test('职航页面桥接仅接收同源顶层窗口请求，不转发无关字段', async () => {
  const outgoing = [],
    replies = []
  let listen
  const window = {
    addEventListener: (_, fn) => {
      listen = fn
    },
    postMessage: (message, recipient) => replies.push({ message, recipient }),
  }
  runInNewContext(source('dashboard.js'), {
    window,
    top: window,
    location: new URL(origin),
    document: { getElementById: () => true, querySelector: () => true },
    chrome: {
      runtime: {
        sendMessage: async (m) => {
          outgoing.push(m)
          return { state: 'connected' }
        },
      },
    },
  })
  const event = {
    source: window,
    origin,
    data: { source: 'zhihang-app', id: 'test-1', action: 'ping', extra: 'not forwarded' },
  }
  await listen({ ...event, source: {} })
  await listen({ ...event, origin: 'https://example.org' })
  await listen(event)
  assert.equal(outgoing.length, 1)
  assert.ok(!('extra' in outgoing[0]))
  assert.equal(replies[0].recipient, origin)
  assert.equal(replies[0].message.id, event.data.id)
})

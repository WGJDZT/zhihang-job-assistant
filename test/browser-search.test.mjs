import test from 'node:test'
import assert from 'node:assert/strict'
import { BrowserSearch } from '../src/browser-search.js'

const plan = ['广州', '深圳'].map((city) => ({
  city,
  keyword: '嵌入式',
  url:
    'https://www.zhipin.com/web/geek/jobs?query=' +
    encodeURIComponent('嵌入式') +
    '&city=' +
    (city === '广州' ? '101280100' : '101280600'),
}))
const run = 'local-run'
const one = { run, plan: plan.slice(0, 1), maxPages: 3 }
const a = { title: '嵌入式开发工程师', company: '甲', city: '广州' }
const b = { title: '嵌入式软件工程师', company: '乙', city: '广州' }
const ready = (...items) => ({ state: 'ready', items })
function setup(handle, progress = () => {}) {
  const calls = []
  const pages = []
  const flow = new BrowserSearch({
    progress,
    save: async (page) => pages.push(page),
    wait: async () => {},
    send: async (action, data) => {
      assert.equal(data.run, run)
      calls.push(action)
      if (action === 'close') return { state: 'closed' }
      return handle(action, data)
    },
  })
  return { flow, calls, pages }
}

test('公开列表稳定后同步，滚动追加只保存新卡片，自动切换搜索组并跳过空页', async () => {
  let group = -1,
    reads = 0,
    advances = 0
  const { flow, pages, calls } = setup((action, data) => {
    if (action === 'open') {
      assert.equal(data.url, plan[++group].url)
      return { state: 'opened' }
    }
    if (action === 'read') {
      reads++
      if (group === 1) return { state: 'empty' }
      if (reads === 1) return { state: 'loading' }
      return advances ? ready(a, b) : ready(a)
    }
    assert.equal(action, 'advance')
    assert.equal(data.signature, JSON.stringify([[a.title, a.company, a.city]]))
    advances++
    return { state: 'advanced' }
  })
  assert.equal(await flow.execute({ run, plan, maxPages: 2 }), true)
  assert.deepEqual(pages, [
    { run, index: 0, page: 1, items: [a] },
    { run, index: 0, page: 2, items: [b] },
    { run, index: 1, page: 1, items: [] },
  ])
  assert.equal(advances, 1)
  assert.equal(reads, 7)
  assert.equal(calls.at(-1), 'close')
})

for (const reason of ['verify', 'login', 'limit']) {
  test('官网要求 ' + reason + ' 时暂停，保留已存页，手动继续后才读取下一页', async () => {
    const paused = Promise.withResolvers()
    let advance = 0,
      blocked = true
    const { flow, pages, calls } = setup(
      (action) => {
        if (action === 'open') return { state: 'opened' }
        if (action === 'advance') {
          advance++
          return { state: advance === 1 ? 'advanced' : 'end' }
        }
        if (!advance) return ready(a)
        return blocked ? { state: reason } : ready(b)
      },
      (s) => {
        if (s.phase === 'paused') paused.resolve(s)
      },
    )
    const work = flow.execute(one)
    const state = await paused.promise
    assert.equal(state.reason, reason)
    assert.deepEqual(
      pages.map((p) => p.items),
      [[a]],
    )
    assert.equal(advance, 1)
    assert.equal(calls.at(-1), 'read')
    blocked = false
    flow.resume()
    assert.equal(await work, true)
    assert.deepEqual(
      pages.map((p) => p.items),
      [[a], [b]],
    )
    assert.equal(advance, 2)
  })
}

test('停止后忽略尚未返回的页面，释放标签页关联', async () => {
  const reading = Promise.withResolvers(),
    result = Promise.withResolvers()
  const { flow, pages, calls } = setup((action) => {
    if (action === 'open') return { state: 'opened' }
    reading.resolve()
    return result.promise
  })
  const work = flow.execute(one)
  await reading.promise
  flow.stop()
  result.resolve(ready(a))
  assert.equal(await work, false)
  assert.deepEqual(calls, ['open', 'read', 'close'])
  assert.equal(pages.length, 0)
})

test('翻页后内容不变时只点击一次，不重复导入', async () => {
  const { flow, pages, calls } = setup((action) => {
    if (action === 'open') return { state: 'opened' }
    if (action === 'advance') return { state: 'advanced' }
    return ready(a)
  })
  assert.equal(await flow.execute(one), true)
  assert.equal(calls.filter((x) => x === 'advance').length, 1)
  assert.equal(pages.length, 1)
})

test('页面加载与写入计入翻页和换组间隔，稳定两次才写入，末页不多等一轮', async () => {
  let clock = 0,
    page = 1,
    reads = 0,
    group = -1
  const moves = [],
    saved = []
  const flow = new BrowserSearch({
    now: () => clock,
    wait: async (ms) => {
      clock += ms
    },
    progress: () => {},
    send: async (action) => {
      if (action === 'open') {
        group++
        moves.push([action, clock])
        page = 1
        reads = 0
        return { state: 'opened' }
      }
      if (action === 'read') {
        clock += 100
        reads++
        return ready(a, b, { ...a, company: '示例' + page })
      }
      if (action === 'advance') {
        moves.push([action, clock])
        page++
        reads = 0
        return { state: 'advanced' }
      }
      return { state: 'closed' }
    },
    save: async (data) => {
      assert.equal(reads, 2)
      saved.push([data.index, data.page])
      clock += group === 1 ? 1800 : 160
    },
  })
  await flow.execute({ run, plan, maxPages: 2 })
  assert.deepEqual(moves, [
    ['open', 0],
    ['advance', 1200],
    ['open', 2800],
    ['advance', 5040],
  ])
  assert.deepEqual(saved, [
    [0, 1],
    [0, 2],
    [1, 1],
    [1, 2],
  ])
})

test('前一页长时间不变时仍接收延迟到达的新列表，等待中出现的验证优先暂停', async () => {
  let clock = 0,
    turnedAt,
    verified = false
  const pages = []
  const flow = new BrowserSearch({
    now: () => clock,
    wait: async (n) => {
      clock += n
    },
    progress: (s) => {
      if (s.phase === 'paused') {
        assert.equal(s.reason, 'verify')
        assert.equal(pages.length, 1)
        verified = true
        flow.resume()
      }
    },
    send: async (action) => {
      if (action === 'open') return { state: 'opened' }
      if (action === 'advance') {
        turnedAt = clock
        return { state: 'advanced' }
      }
      if (action !== 'read') return { state: 'closed' }
      if (turnedAt === undefined) return ready(a)
      if (clock - turnedAt > 3000 && !verified) return { state: 'verify' }
      return clock - turnedAt < 6800 ? ready(a) : ready(b)
    },
    save: async (data) => pages.push(data.items),
  })
  assert.equal(await flow.execute({ ...one, maxPages: 2 }), true)
  assert.equal(verified, true)
  assert.deepEqual(pages, [[a], [b]])
})

test('人工暂停期间不计时，继续后重新读取，既不误判超时也不沿用旧列表', async () => {
  let clock = 0,
    reads = 0
  const paused = Promise.withResolvers()
  const saved = []
  const flow = new BrowserSearch({
    now: () => clock,
    wait: async (ms) => {
      clock += ms
    },
    progress: (state) => {
      if (state.phase === 'paused') {
        assert.equal(state.reason, 'pause')
        paused.resolve()
      }
    },
    send: async (action) => {
      if (action === 'open') return { state: 'opened' }
      if (action !== 'read') return { state: 'closed' }
      if (++reads === 2) flow.pause()
      return reads < 3 ? ready(a) : reads === 3 ? { state: 'loading' } : ready(b)
    },
    save: async (data) => saved.push(data.items),
  })
  const work = flow.execute({ ...one, maxPages: 1 })
  await paused.promise
  clock += 60000
  flow.resume()
  assert.equal(await work, true)
  assert.equal(reads, 5)
  assert.deepEqual(saved, [[b]])
})

test('最小化后翻页迟迟未更新，先还原再读，不跳过当前搜索组', async () => {
  let clock = 0,
    turned = false,
    minimized = true
  const saved = []
  const flow = new BrowserSearch({
    now: () => clock,
    wait: async (ms) => {
      clock += ms
    },
    progress: (state) => {
      if (state.phase === 'paused') {
        assert.equal(state.reason, 'minimized')
        assert.ok(clock >= 16500)
        minimized = false
        flow.resume()
      }
    },
    send: async (action) => {
      if (action === 'open') return { state: 'opened' }
      if (action === 'advance') {
        assert.equal(turned, false)
        turned = true
        return { state: 'advanced' }
      }
      if (action !== 'read') return { state: 'closed' }
      if (!turned) return ready(a)
      return minimized ? { ...ready(a), minimized } : ready(b)
    },
    save: async (data) => saved.push(data.items),
  })
  assert.equal(await flow.execute({ ...one, maxPages: 2 }), true)
  assert.deepEqual(saved, [[a], [b]])
})

test('窗口最小化且列表超时，给出可恢复状态，原窗口继续后不跳页', async () => {
  let clock = 0,
    minimized = true
  const pages = []
  const flow = new BrowserSearch({
    now: () => clock,
    wait: async (n) => {
      clock += n
    },
    progress: (s) => {
      if (s.phase === 'paused') {
        assert.equal(s.reason, 'minimized')
        assert.ok(clock >= 16500 && clock < 17300)
        minimized = false
        flow.resume()
      }
    },
    send: async (action) =>
      action === 'open'
        ? { state: 'opened' }
        : minimized
          ? { state: 'loading', minimized }
          : ready(a),
    save: async (data) => pages.push(data.page),
  })
  assert.equal(await flow.execute({ ...one, maxPages: 1 }), true)
  assert.deepEqual(pages, [1])
})

for (const interrupt of ['advance', 'read']) {
  test('扫码后丢失城市和搜索词，恢复到原进度且不重复写入 · ' + interrupt, async () => {
    const paused = Promise.withResolvers()
    let mode = 'before',
      page = 1
    const c = { ...b, company: '丙' }
    const { flow, calls, pages } = setup(
      (action, data) => {
        if (action === 'open') return { state: 'opened' }
        if (action === 'restore') {
          mode = 'after'
          page = 1
          return { state: 'opened' }
        }
        if (mode === 'default') return { state: 'lostSearch' }
        if (mode === 'before' && page === (interrupt === 'read' ? 3 : 2) && action === interrupt)
          return { state: 'login' }
        if (action === 'advance') {
          if (mode === 'after' && page === 1)
            assert.equal(data.signature, JSON.stringify([[c.title, c.company, c.city]]))
          page++
          return { state: 'advanced' }
        }
        if (page === 1) return ready(mode === 'after' ? c : a)
        if (page === 2) return ready(b)
        return ready({ ...a, company: '丁' })
      },
      (s) => {
        if (s.phase === 'paused') paused.resolve(s)
      },
    )
    const work = flow.execute(one)
    assert.equal((await paused.promise).reason, 'login')
    assert.deepEqual(
      pages.map((p) => p.page),
      [1, 2],
    )
    mode = 'default'
    flow.resume()
    assert.equal(await work, true)
    assert.deepEqual(
      pages.map((p) => p.page),
      [1, 2, 3],
    )
    assert.deepEqual(
      pages.flatMap((p) => p.items.map((j) => j.company)),
      ['甲', '乙', '丁'],
    )
    assert.equal(calls.filter((a) => a === 'restore').length, 1)
  })
}

test('默认页要求确认，校验过程中遇到验证先暂停，同组重复跳转不循环', async () => {
  const blocked = Promise.withResolvers(),
    verify = Promise.withResolvers()
  let attempts = 0
  const { flow, pages } = setup(
    (action) => {
      if (action === 'open') return { state: 'opened' }
      if (action === 'restore') return { state: ++attempts === 1 ? 'verify' : 'opened' }
      return { state: 'lostSearch' }
    },
    (s) => {
      if (s.reason === 'lostSearch') blocked.resolve()
      if (s.reason === 'verify') verify.resolve()
    },
  )
  const work = flow.execute(one)
  await blocked.promise
  assert.equal(attempts, 0)
  flow.resume()
  await verify.promise
  assert.equal(attempts, 1)
  flow.resume()
  await assert.rejects(work, /再次返回默认列表/)
  assert.deepEqual(pages, [])
  assert.equal(attempts, 2)
})

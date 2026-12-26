import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import { BossPilot } from '../server/boss-pilot.mjs'
import { Pause } from '../server/boss-window.mjs'
import { readProgress } from '../server/search-progress.mjs'
const makeJob = (n) => ({ id: 'boss-sample' + n, company: '示例公司' })
function setup(t) {
  const catalog = new Map([[makeJob(1).id, makeJob(1)]])
  const resume = {
    fingerprint: 'abc',
    version: 'a',
    profile: { keywords: ['产品'] },
    filename: 'sample.txt',
  }
  let store = null
  const checkpoint = {
    write: (v) => {
      store = structuredClone(v)
    },
    read: () => structuredClone(store),
  }
  const seen = []
  let simulateDisconnect = true
  function open() {
    const window = {
      open: true,
      inspect: async () => ({ state: 'ready', loggedIn: true }),
      async search(item, prev) {
        seen.push([item.city, prev?.length || 0])
        if (item.city === '广州') return prev ? null : [makeJob(1)]
        if (!prev) return [makeJob(2)]
        if (simulateDisconnect) {
          window.open = false
          throw new Pause('disconnected', '专用窗口已关闭')
        }
        return [makeJob(3)]
      },
    }
    const pilot = new BossPilot({
      window,
      getResume: () => resume,
      checkpoint,
      lookup: (id) => catalog.get(id),
      saveJobs: (list) => {
        let added = 0
        for (const job of list) {
          if (!catalog.has(job.id)) added++
          catalog.set(job.id, job)
        }
        return { added, duplicates: list.length - added }
      },
    })
    clearInterval(pilot.timer)
    return pilot
  }
  async function run(pilot, action = 'search') {
    await pilot.command({ action, version: resume.version, maxPages: 2, extraCities: [] })
    for (let i = 0; i < 40 && pilot.running; i++) await setImmediate()
    assert.equal(pilot.running, false)
    return pilot.status()
  }
  return {
    open,
    run,
    checkpoint,
    resume,
    catalog,
    seen,
    restore: () => {
      simulateDisconnect = false
    },
  }
}
test('断开后重新开启服务须主动续搜，保留去重统计，不恢复登录和任何投递任务', async (t) => {
  const { open, run, checkpoint, resume, seen, restore } = setup(t)
  const first = await run(open())
  assert.equal(first.phase, 'offline')
  assert.deepEqual(first.recovery, { completed: 1, groups: 2, pages: 2 })
  assert.deepEqual(first.newIds, [makeJob(2).id])
  const raw = checkpoint.read()
  assert.ok(!JSON.stringify(raw).includes('sample.txt'))
  raw.operation = 'greet'
  raw.groups[1].sync = true
  raw.watch = true
  checkpoint.write(raw)
  resume.version = 'b'
  const p = open()
  assert.equal(p.status().running, false)
  assert.equal(p.status().loggedIn, false)
  assert.deepEqual(p.status().watchIds, [])
  assert.equal(seen.length, 4)
  restore()
  const result = await run(p, 'recover-search')
  assert.equal(result.phase, 'idle')
  assert.deepEqual(result.ids, [makeJob(1).id, makeJob(2).id, makeJob(3).id])
  assert.deepEqual(result.newIds, [makeJob(2).id, makeJob(3).id])
  assert.deepEqual(seen.slice(4), [
    ['深圳', 0],
    ['深圳', 1],
  ])
  assert.equal(result.searchStats.pages, 3)
  assert.equal(result.searchStats.added, 2)
  assert.equal(result.searchStats.duplicates, 1)
  assert.equal(checkpoint.read(), null)
  assert.equal(result.recovery, null)
})
test('换简历、损坏的记录、手机号和用户放弃的进度不能恢复', async (t) => {
  const { run, open, checkpoint, resume } = setup(t)
  await run(open())
  assert.equal(readProgress(checkpoint, { fingerprint: 'xyz' }), null)
  assert.equal(
    readProgress(
      {
        read() {
          throw Error('invalid')
        },
      },
      resume,
    ),
    null,
  )
  const raw = checkpoint.read()
  raw.groups[1].keyword = 'React Native'
  assert.equal(readProgress({ read: () => raw }, resume).items[1].keyword, 'React Native')
  for (const word of ['12345678900', 'example.org', '示例同学 产品经理']) {
    raw.groups[1].keyword = word
    assert.equal(
      readProgress({ read: () => raw }, { ...resume, profile: { name: '示例同学' } }),
      null,
    )
  }
  const p = open()
  await run(p, 'discard-search')
  assert.equal(checkpoint.read(), null)
  await assert.rejects(run(p, 'recover-search'), /没有/)
})
test('增量更新只返回变更的岗位和状态，落后超过缓存窗口才要求完整同步', (t) => {
  const p = setup(t).open()
  p.changed(['A', 'B'])
  p.changed(['B', 'C'])
  p.changed([], true)
  assert.deepEqual(p.changesSince(0), { jobs: ['A', 'B', 'C'], records: true })
  assert.deepEqual(p.changesSince(2), { jobs: [], records: true })
  assert.deepEqual(p.changesSince(3), { jobs: [], records: false })
  for (let i = 0; i < 65; i++) p.changed([i])
  assert.equal(p.changesSince(0), null)
  assert.deepEqual(p.changesSince(p.revision - 1), { jobs: [64], records: false })
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runPublicSearch, mergeSearchJobs, portalCounts } from '../src/portal-search.js'
import { createPortalSearch } from '../server/portals.mjs'

const args = {
  body: { version: 'test', city: '广深优先', query: '开发' },
  terms: ['开发'],
  maxPages: 5,
  stopped: () => false,
  stale: () => false,
  rest: async () => {},
  onProgress: () => {},
  onBatch: () => {},
}
const rows = (ids, more = true, fields = {}) => ({
  jobs: ids.map((id) => ({ id })),
  sources: [{ hasMore: more, ...fields }],
})
function gateway(mock) {
  const site = (key) => ({
    search: () => '',
    read: ({ city, keywords, page }) => mock(key, city, keywords[0], page),
  })
  const search = createPortalSearch({ '51job': site('前程'), zhaopin: site('智联') })
  const known = new Set(['旧'])
  return async ({ city, query, targets, page }) => {
    const data = await search({ city, keywords: [query], targets, page })
    const newIds = []
    for (const { id } of data.jobs) {
      if (!known.has(id)) newIds.push(id)
      known.add(id)
    }
    return { ...data, newIds, updated: data.jobs.length }
  }
}

test('公开搜索逐页更新，末页、重复页各自停止，保留有交集的下一页', async () => {
  const calls = [],
    updates = []
  const request = gateway((site, city, q, n) => {
    calls.push([site, city, n])
    if (site === '智联') return rows(['智联' + city], false, { moreReason: '登录后查看更多' })
    if (city === '深圳') return rows(['深'])
    return rows(n === 1 ? ['旧', '甲'] : n === 2 ? ['甲', '乙'] : ['丙'], n < 3)
  })
  const info = await runPublicSearch({
    ...args,
    request,
    onBatch: (_, s) => updates.push(portalCounts(s, '51job').ids.size),
  })
  assert.deepEqual(updates, [3, 4, 5])
  assert.deepEqual(calls.slice(4), [
    ['前程', '广州', 2],
    ['前程', '深圳', 2],
    ['前程', '广州', 3],
  ])
  const counts = portalCounts(info, '51job')
  assert.equal(counts.pages, 4)
  assert.equal(counts.newIds.size, 4)
  assert.equal(counts.duplicates, 2)
  assert.ok(!counts.newIds.has('旧'))
  assert.equal(portalCounts(info, 'zhaopin').pages, 2)
  assert.match(info.sources[1].moreReason, /重复/)
})

test('扩搜跨词去重，一城遇到验证暂停整个平台，其他平台仍可读取公开首页', async () => {
  const calls = []
  const request = gateway((site, city, word, n) => {
    calls.push([site, city, word, n])
    if (site === '前程' && city === '深圳' && n === 2)
      return rows([], false, { paused: true, error: '请完成验证' })
    if (site === '智联') return rows([city, city + word], false)
    return rows([city + n])
  })
  const info = await runPublicSearch({ ...args, request, terms: ['开发', '开发', '固件', 'MCU'] })
  assert.deepEqual(info.keys, ['开发', '固件', 'MCU'])
  assert.ok(calls.filter((c) => c[0] === '前程').every((c) => c[2] === '开发' && c[3] <= 2))
  assert.equal(calls.filter((c) => c[0] === '智联').length, 6)
  assert.equal(portalCounts(info, 'zhaopin').ids.size, 8)
  assert.equal(portalCounts(info, '51job').ids.size, 3)
  assert.equal(info.sources[1].paused, true)
  assert.equal(info.sources[1].count, 1)
})

test('每个词独立计算页数，首屏重复仍可继续本词的后续页', async () => {
  const request = gateway((site, city, word, n) =>
    site === '智联' ? rows([], false) : rows([city + (n === 1 ? '固定' : word + n)]),
  )
  const info = await runPublicSearch({ ...args, terms: ['开发', '单片机'], request, maxPages: 2 })
  assert.equal(portalCounts(info, '51job').pages, 8)
  assert.equal(portalCounts(info, '51job').ids.size, 6)
})

test('用户停止后保留在途一页，简历版本过期时丢弃在途结果', async () => {
  for (const changed of [false, true]) {
    let stop = false,
      received = 0,
      sent = 0
    const info = await runPublicSearch({
      ...args,
      request: async (data) => {
        stop = true
        sent++
        return gateway(() => rows(['岗位']))(data)
      },
      onBatch: () => received++,
      stale: () => changed && stop,
      stopped: () => stop,
    })
    assert.equal(sent, 1)
    assert.equal(received, changed ? 0 : 1)
    if (changed) assert.equal(info, null)
    else assert.equal(info.stopped, true)
  }
})
test('后续页只合并发生变化的岗位，保留 BOSS 最新记录并剔除已过期岗位', () => {
  const boss = { id: 'b', boss: true, fresh: true }
  const before = [boss, { id: 'a' }, { id: 'c' }]
  const jobs = [{ id: 'b', boss: true }, { id: 'd' }]
  const check = (j) => j.boss
  assert.deepEqual(mergeSearchJobs(before, { jobs }, check), [boss, { id: 'd' }])
  assert.deepEqual(mergeSearchJobs(before, { jobs, partial: true, removedIds: ['c'] }, check), [
    boss,
    { id: 'a' },
    { id: 'd' },
  ])
})

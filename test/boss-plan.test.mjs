import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { BossPilot } from '../server/boss-pilot.mjs'
import { Pause } from '../server/boss-window.mjs'
import { searchPlan } from '../shared/search-plan.mjs'

const profile = { role: 'AI应用工程师', keywords: ['AI应用', '智能体', '大模型', 'AI产品'] }
const job = (n) => ({ id: 'boss-job000' + n })
function setup(t, load, initial = []) {
  const catalog = new Set(initial.map((n) => job(n).id))
  const visited = []
  const saved = []
  const window = {
    open: true,
    inspect: async () => ({ state: 'ready', loggedIn: true }),
    async search(item, previousIds) {
      visited.push([item.city, item.keyword, previousIds])
      return load(item, previousIds)
    },
  }
  const pilot = new BossPilot({
    window,
    getResume: () => ({ profile, version: 'local' }),
    lookup: (id) => (catalog.has(id) ? { id } : null),
    saveJobs(list) {
      saved.push(list.map((j) => j.id))
      const before = catalog.size
      for (const j of list) catalog.add(j.id)
      const added = catalog.size - before
      return { added, duplicates: list.length - added }
    },
  })
  t.after(() => clearInterval(pilot.timer))
  const command = (action, params = {}) => pilot.command({ action, version: 'local', ...params })
  async function wait() {
    for (let i = 0; i < 50 && pilot.running; i++) await setImmediate()
    assert.ok(!pilot.running)
    return pilot.status()
  }
  return { pilot, command, wait, visited, saved, catalog }
}

test('优先完成广深全部关键词，再查其他城市和全国，显式选择单城不扩大范围', async (t) => {
  const { command, wait, visited } = setup(t, () => [])
  await command('connect')
  const s = await wait()
  assert.equal(s.phase, 'idle')
  assert.equal(s.searchStats.groups, 60)
  assert.equal(s.searchStats.completed, 60)
  assert.equal(s.searchStats.pages, 60)
  assert.deepEqual(
    visited.slice(0, 4).map((v) => v.slice(0, 2)),
    [
      ['广州', 'AI应用'],
      ['深圳', 'AI应用'],
      ['广州', '智能体'],
      ['深圳', '智能体'],
    ],
  )
  assert.deepEqual(new Set(visited.slice(0, 20).map((v) => v[0])), new Set(['广州', '深圳']))
  assert.deepEqual(
    new Set(visited.slice(20).map((v) => v[0])),
    new Set(['佛山', '东莞', '杭州', '全国']),
  )
  assert.equal(visited.filter(([, w]) => w === 'AI产品助理').length, 6)
  await command('search', { city: '上海', query: '算法开发', maxPages: 2 })
  assert.equal((await wait()).searchStats.groups, 1)
  assert.deepEqual(visited.at(-1), ['上海', '算法开发', undefined])
  assert.deepEqual(searchPlan({ city: '', words: ['产品'] }), [{ city: '全国', keyword: '产品' }])
})

test('自定义搜索词合并推荐词，仍按广深优先执行；单次手输不改变设置', async (t) => {
  const { command, wait, visited } = setup(t, () => [])
  const settings = {
    keywords: ['AI应用'],
    customKeywords: ['ai 应用', '智能硬件', '硬件测试'],
    extraCities: [],
  }
  await command('search', settings)
  assert.equal((await wait()).searchStats.groups, 6)
  assert.deepEqual(
    visited.map(([city, keyword]) => [city, keyword]),
    ['AI应用', '智能硬件', '硬件测试'].flatMap((word) => [
      ['广州', word],
      ['深圳', word],
    ]),
  )
  await command('search', { ...settings, query: '嵌入式' })
  assert.equal((await wait()).searchStats.groups, 2)
  assert.equal(visited.at(-1)[1], '嵌入式')
  await assert.rejects(
    command('search', { ...settings, customKeywords: ['https://example.org'] }),
    /个人信息/,
  )
  await assert.rejects(command('search', { customKeywords: ['硬件测试'] }), /最多 10/)
  assert.equal(visited.length, 8)
})

test('验证暂停后重放上一页，按页保存、跨轮次去重，页数与重复量都不虚增', async (t) => {
  let verify = true
  const { command, wait, visited, saved, catalog } = setup(
    t,
    (_, ids) => {
      if (!ids) return [job(1), job(2)]
      if (verify) throw new Pause('verify', '安全验证')
      if (ids.includes(job(3).id)) return [job(4)]
      return [job(2), job(3)]
    },
    [1],
  )
  const options = { city: '广州', keywords: ['AI应用'], maxPages: 2 }
  await command('search', options)
  const paused = await wait()
  assert.equal(paused.phase, 'paused')
  assert.equal(paused.reason, 'verify')
  assert.equal(paused.searchStats.pages, 1)
  assert.equal(paused.searchStats.added, 1)
  assert.equal(paused.searchStats.duplicates, 1)
  assert.equal(paused.searchStats.page, 2)
  assert.equal(paused.searchStats.completed, 0)
  assert.equal(visited.length, 2)
  assert.equal(catalog.size, 2)
  await command('resume')
  assert.equal((await wait()).phase, 'paused')
  assert.equal(saved.length, 1)
  verify = false
  await command('resume')
  const s = await wait()
  assert.equal(s.phase, 'idle')
  assert.equal(s.searchStats.pages, 2)
  assert.equal(s.searchStats.completed, 1)
  assert.equal(s.searchStats.added, 2)
  assert.equal(s.searchStats.duplicates, 2)
  assert.equal(s.ids.length, 3)
  assert.equal(catalog.size, 3)
  assert.equal(saved.length, 2)
  await command('search', options)
  const again = await wait()
  assert.equal(again.searchStats.added, 0)
  assert.equal(again.searchStats.duplicates, 4)
  assert.equal(again.ids.length, 3)
  assert.equal(catalog.size, 3)
})

test('重复页和没有下一页提前结束，单页同步不会翻页', async (t) => {
  const { command, wait, visited } = setup(t, (item, previous) =>
    previous ? (item.city === '广州' ? [job(2), job(1)] : null) : [job(1), job(2)],
  )
  await command('search', { query: '产品', extraCities: [], maxPages: 10 })
  const s = await wait()
  assert.equal(visited.length, 4)
  assert.deepEqual([s.searchStats.pages, s.searchStats.added, s.searchStats.duplicates], [2, 2, 2])
  await command('sync')
  assert.equal((await wait()).searchStats.pages, 1)
  assert.equal(visited.length, 5)
})

test('暂停或停止不会保存中断页，手动恢复不会越过限额', async (t) => {
  let release
  const block = new Promise((resolve) => {
    release = resolve
  })
  let reached
  const ready = new Promise((resolve) => {
    reached = resolve
  })
  let limited = false
  const { command, wait, catalog, visited } = setup(t, async (_, prev) => {
    if (!prev) return [job(1)]
    reached()
    await block
    if (limited) throw new Pause('limit', '操作频繁')
    return [job(2)]
  })
  await command('search', { city: '深圳', query: '产品' })
  await ready
  await command('pause')
  release()
  const p = await wait()
  assert.equal(p.reason, 'pause')
  assert.equal(p.searchStats.pages, 1)
  limited = true
  await command('resume')
  assert.equal((await wait()).reason, 'limit')
  await command('stop')
  assert.equal((await wait()).locked, false)
  assert.equal(catalog.size, 1)
  assert.equal(visited.length, 4)
  await assert.rejects(command('resume'), /没有可恢复/)
})

test('每个搜索组的页数、城市和推荐词由服务端校验', async (t) => {
  const { command, visited } = setup(t, () => [])
  for (const maxPages of [0, 11, 0.5, '3'])
    await assert.rejects(command('search', { maxPages }), /页数/)
  await assert.rejects(command('search', { extraCities: ['测试'] }), /城市/)
  await assert.rejects(command('search', { keywords: ['未推荐的词'] }), /职位词/)
  await assert.rejects(command('search', { query: 'abc@example.org' }), /个人信息/)
  assert.equal(visited.length, 0)
})

test('空白暂停后可直接导入，保留已有岗位，未确认搜索或验证期间不替换任务', async (t) => {
  let reason = 'blank'
  const { pilot, command, wait, catalog } = setup(t, () => {
    throw new Pause(reason, '中断')
  }, [1])
  await command('search', { city: '广州' })
  assert.equal((await wait()).reason, 'blank')
  pilot.importListings([job(2), job(3)])
  assert.equal(pilot.status().locked, false)
  assert.equal(pilot.status().imported, true)
  assert.deepEqual(pilot.status().ids, [job(2).id, job(3).id])
  assert.ok(catalog.has(job(1).id))
  reason = 'verify'
  await command('search', { city: '深圳' })
  assert.equal((await wait()).reason, 'verify')
  assert.equal(pilot.status().imported, false)
  assert.throws(() => pilot.importListings([job(4)]), /请先完成/)
  assert.ok(!catalog.has(job(4).id))
})

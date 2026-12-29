import { randomUUID } from 'node:crypto'
import { defaults, moreCities, preferred, searchPlan } from '../shared/search-plan.mjs'
import { bossSearchUrl } from './boss.mjs'
import { searchTerms } from './expand-keywords.mjs'
import { importBossBatch } from './import-boss.mjs'
import { assertInput } from './resume.mjs'

// Both windows use the same validated terms, city priority and page limits.
export function searchConfig(profile, input) {
  const city = input.city ?? preferred
  assertInput(typeof city === 'string' && /^[\p{Script=Han}]{0,10}$/u.test(city), '请选择城市。')
  const sync = input.action === 'sync'
  const maxPages = sync ? 1 : (input.maxPages ?? defaults.maxPages)
  assertInput(
    Number.isInteger(maxPages) && maxPages >= 1 && maxPages <= 10,
    '每组搜索页数应在 1 到 10 页之间。',
  )
  const extraCities = input.extraCities ?? defaults.extraCities
  assertInput(
    Array.isArray(extraCities) && extraCities.every((c) => moreCities.includes(c)),
    '请选择支持的扩展城市。',
  )
  const plan = sync
    ? [{ sync: true, city: city === preferred ? '' : city }]
    : searchPlan({ words: searchTerms(profile, input), city, extraCities })
  assertInput(plan.length, '请在搜索框输入职位关键词。')
  return {
    plan,
    stats: {
      pages: 0,
      added: 0,
      duplicates: 0,
      completed: 0,
      groups: plan.length,
      maxPages,
      city: '',
      keyword: '',
      page: 0,
    },
  }
}

function browserTarget({ city, keyword }) {
  const source = new URL(bossSearchUrl(keyword, city))
  assertInput(source.searchParams.get('query') === keyword, '请缩短职位词后重试。')
  const code = source.pathname.slice(2, -1)
  const url = new URL('https://www.zhipin.com/web/geek/jobs')
  url.searchParams.set('city', code)
  url.searchParams.set('query', keyword)
  return { city: code === '100010000' ? '全国' : city, keyword, url: url.href }
}

// The extension never authenticates the pilot or creates a delivery task.
// Only the current dashboard run can commit the next page. Closing the
// dashboard leaves no lock or background job to recover.
export class BrowserRun {
  constructor(resume, input) {
    const { plan, stats } = searchConfig(resume.profile, input)
    this.run = randomUUID()
    this.version = resume.version
    this.plan = plan.map(browserTarget)
    this.stats = stats
    this.last = null
  }
  page({ index, page, items }, pilot) {
    const { stats, last } = this
    assertInput(
      Number.isInteger(index) &&
        index >= 0 &&
        index < this.plan.length &&
        Number.isInteger(page) &&
        page >= 1 &&
        page <= stats.maxPages,
      '搜索组或页码超出当前计划。',
    )
    assertInput(Array.isArray(items), '未收到有效职位列表。')
    const city = this.plan[index].city
    const listed = items.map((item) =>
      item?.city === '未注明' && city !== '全国' ? { ...item, city } : item,
    )
    const jobs = listed.length ? importBossBatch(listed) : []
    const ids = jobs.map((job) => job.id)
    const signature = JSON.stringify([...ids].sort())
    // A response can be lost after writing a page. A retry must return its
    // stored jobs without re-counting the page or trusting replacement fields.
    if (last && index === last.index && page === last.page) {
      assertInput(signature === last.signature, '本页已同步，职位列表已变化。')
      return last.ids
    }
    const first = index === (last?.index ?? -1) + 1 && page === 1
    const next = last && index === last.index && page === last.page + 1 && last.ids.length
    assertInput(first || next, '同步顺序已变化，请重新搜索。')
    if (next && signature === last.signature) return last.ids

    const fresh = ids.filter((id) => !pilot.results.has(id) && !pilot.lookup(id))
    // Do not advance the cursor if a disk write fails.
    if (jobs.length) pilot.saveJobs(jobs.map((job) => ({ ...job, fromSearch: true })))
    this.last = { index, page, ids, signature }
    for (const id of ids) pilot.results.add(id)
    for (const id of fresh) pilot.newIds.add(id)
    stats.city = this.plan[index].city
    stats.keyword = this.plan[index].keyword
    stats.page = page
    stats.pages++
    stats.added += fresh.length
    stats.duplicates += items.length - fresh.length
    stats.completed = index + Number(!ids.length || page === stats.maxPages)
    pilot.searched = true
    pilot.changed(ids)
    return ids
  }
}

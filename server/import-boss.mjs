import { assertInput } from './resume.mjs'
import { createHash } from 'node:crypto'
import { bossSearchUrl } from './boss.mjs'

// Accept only deliberate, user-supplied job details and a public job-detail URL.
// Drop tracking parameters. A pasted job can never supply an email recipient.
export function importBoss(input) {
  const raw = field(input.url, 2000)
  const code = raw.match(
    /^https:\/\/(?:(?:www|m)\.)?zhipin\.com\/job_detail\/([a-z0-9_~-]{6,100})\.html(?:[?#].*)?$/i,
  )?.[1]
  assertInput(code, '请粘贴 BOSS 直聘网页版的职位详情链接（含 job_detail）。')
  return jobFields(input, code)
}

const field = (value, max = 80) => (typeof value === 'string' ? value.trim().slice(0, max) : '')
function jobFields(input, code) {
  const title = field(input.title, 120),
    company = field(input.company),
    city = field(input.city, 12).replace(/市$/, '')
  assertInput(
    title && company && /^[\p{Script=Han}]{2,10}$/u.test(city),
    '请检查岗位名称、公司和城市。',
  )
  const description = field(input.description, 6000)
  assertInput(description.length >= 8, '请粘贴岗位职责或任职要求。')
  const text = title + '\n' + description
  const identity = code
    ? { id: 'boss-' + code, url: 'https://www.zhipin.com/job_detail/' + code + '.html' }
    : referenceFields({ title, company, city })
  const salary = text.match(
    /\d+(?:\.\d+)?\s*[-~至]\s*\d+(?:\.\d+)?\s*(?:[kK]|千|万|元\/天)(?:[·×*]\d+薪)?/,
  )?.[0]
  const education = text.match(
    /(?:学历不限|大学本科|本科|大专|博士|硕士|高中|中专)(?:及以上)?/,
  )?.[0]
  const experience = text.match(
    /(?:经验不限|应届(?:毕业)?生|\d+\s*(?:[-~至]\s*\d+)?年(?:及以上|以上|以下)?)/,
  )?.[0]
  return {
    ...identity,
    source: 'BOSS 直聘',
    title,
    company,
    city,
    description,
    salary: salary || '面议',
    education: education || '未注明',
    experience: experience || '未注明',
    type: /实习/.test(title) ? '实习' : '未注明',
    publishedAt: '',
    addedAt: Date.now(),
  }
}

// An unlinked listing can be ranked and saved, but has no BOSS job ID.
// Keep it outside the namespace used for opening conversations.
export function referenceFields({ title, company, city }) {
  const key = JSON.stringify([title, company, city]).normalize('NFKC').toLowerCase()
  return {
    id: 'reference-' + createHash('sha256').update(key).digest('hex'),
    url: bossSearchUrl(title, city),
    referenceOnly: true,
  }
}

export function importBossBatch(items) {
  assertInput(
    Array.isArray(items) && items.length > 0 && items.length <= 50,
    '每次可导入 1 至 50 个岗位。',
  )
  const result = new Map()
  for (const item of items) {
    assertInput(
      item && typeof item === 'object' && typeof item.url === 'string',
      '请核对职位信息。',
    )
    const title = field(item.title, 120)
    const company = field(item.company)
    const city = field(item.city, 12)
    const summary = [
      title,
      company,
      city,
      field(item.salary, 25),
      field(item.experience, 20),
      field(item.education, 20),
      field(item.description, 1400),
    ].filter(Boolean)
    assertInput(
      !/https?:\/\/|[\w.+-]+@[\w.-]+|\b1[3-9]\d{9}\b|<[^>]+>/i.test(summary.join(' ')),
      '职位信息中含链接、联系方式或网页代码，请取消勾选该条再导入。',
    )
    const info = {
      title,
      company,
      city,
      description: '职位列表信息 · ' + [...new Set(summary)].join(' · '),
      url: item.url,
    }
    const job = item.url ? importBoss(info) : jobFields(info)
    result.set(job.id, job)
  }
  return [...result.values()]
}

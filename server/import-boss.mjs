import { assertInput } from './resume.mjs'

// Accept only deliberate, user-supplied job details and a public job-detail URL.
// Drop tracking parameters. A pasted job can never supply an email recipient.
export function importBoss(input) {
  const field = (value, max = 80) => (typeof value === 'string' ? value.trim().slice(0, max) : '')
  const raw = field(input.url, 2000)
  const code = raw.match(
    /^https:\/\/(?:(?:www|m)\.)?zhipin\.com\/job_detail\/([a-z0-9_~-]{6,100})\.html(?:[?#].*)?$/i,
  )?.[1]
  assertInput(code, '请粘贴 BOSS 直聘网页版的职位详情链接（含 job_detail）。')
  const title = field(input.title, 120),
    company = field(input.company),
    city = field(input.city, 12).replace(/市$/, '')
  assertInput(title && company && /^[\p{Script=Han}]{2,10}$/u.test(city), '请检查岗位名称、公司和城市。')
  const description = field(input.description, 6000)
  assertInput(description.length >= 8, '请粘贴岗位职责或任职要求。')
  const text = title + '\n' + description
  const salary = text.match(
    /\d+(?:\.\d+)?\s*[-~至]\s*\d+(?:\.\d+)?\s*(?:[kK]|千|万|元\/天)(?:[·×*]\d+薪)?/,
  )?.[0]
  const education = text.match(/(?:学历不限|大学本科|本科|大专|博士|硕士|高中|中专)(?:及以上)?/)?.[0]
  const experience = text.match(
    /(?:经验不限|应届(?:毕业)?生|\d+\s*(?:[-~至]\s*\d+)?年(?:及以上|以上|以下)?)/,
  )?.[0]
  return {
    id: 'boss-' + code,
    source: 'BOSS 直聘',
    title,
    company,
    city,
    description,
    url: 'https://www.zhipin.com/job_detail/' + code + '.html',
    salary: salary || '面议',
    education: education || '未注明',
    experience: experience || '未注明',
    type: /实习/.test(title) ? '实习' : '未注明',
    publishedAt: '',
    addedAt: Date.now(),
  }
}

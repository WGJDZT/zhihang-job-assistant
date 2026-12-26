import { resolveTerms } from '../shared/job-terms.mjs'
import { plain, readLimitedText, stripHiddenElements } from './live.mjs'

const source = '智联招聘'
const origin = 'https://www.zhaopin.com'
const cityCodes = {
  广州: 763,
  深圳: 765,
  佛山: 768,
  东莞: 779,
  杭州: 653,
  上海: 538,
  北京: 530,
  珠海: 766,
  成都: 801,
  武汉: 736,
  长沙: 749,
  南京: 635,
  苏州: 639,
  厦门: 682,
  西安: 854,
  重庆: 551,
  天津: 531,
  郑州: 719,
  合肥: 664,
  青岛: 703,
  济南: 702,
  大连: 600,
  福州: 681,
  南昌: 691,
  宁波: 654,
  无锡: 636,
  昆明: 831,
  南宁: 785,
}
const cache = new Map()
const unknown = '未注明'
const blocked = '智联招聘需要登录或验证，已暂停获取，请前往官网查看。'
const changed = '未能识别智联招聘的公开职位列表，请前往官网查看。'

function cityName(city) {
  if (typeof city !== 'string') return null
  const target = city.trim()
  if (!target || target === '全国' || target === '不限') return ''
  const name = target.replace(/市$/, '')
  return Object.hasOwn(cityCodes, name) ? name : null
}

export function zhaopinSearchUrl(word, city = '') {
  const target = cityName(city)
  if (target === null) return ''
  const params = new URLSearchParams()
  if (target) params.set('jl', cityCodes[target])
  try {
    params.set('kw', resolveTerms([], [], [word])[0])
  } catch {
    return ''
  }
  return origin + '/jobs/?' + params
}

export function zhaopinDetailUrl(value) {
  if (typeof value !== 'string' || value.length > 2048) return ''
  const match = value.match(
    /^(?:https:\/\/www\.zhaopin\.com)?(\/jobdetail\/CCL?\d{8,12}J\d{9,13}\.htm)(?:[?#][^\s]*)?$/,
  )
  return match ? origin + match[1] : ''
}

function attribute(tag, name) {
  for (const [, key, value, single] of tag.matchAll(/\s([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    if (key.toLowerCase() === name) return value ?? single
  }
  return ''
}

// Only consume complete cards. Links elsewhere on the page can be unrelated recommendations.
function* cards(html) {
  let depth = 0
  let start = 0
  for (const token of html.matchAll(/<(\/?)div\b[^<>]{0,2048}>/gi)) {
    if (!depth) {
      if (token[1] || !attribute(token[0], 'class').split(/\s+/).includes('job-card')) continue
      start = token.index
    }
    depth += token[1] ? -1 : 1
    if (!depth) yield html.slice(start, token.index + token[0].length)
  }
}

function parseCard(card) {
  const fields = {}
  const tags = []
  for (const token of card.matchAll(/<(div|span|a|p)\b[^<>]{0,2048}>/gi)) {
    const field = attribute(token[0], 'class').match(
      /(?:^|\s)job-card__(name|company-name|skill-tag|seo-description|seo-meta|location|salary)(?=\s|$)/,
    )?.[1]
    if (!field) continue
    const start = token.index + token[0].length
    const end = card.indexOf('</' + token[1] + '>', start)
    if (end < 0) continue
    const raw = card.slice(start, end)
    // Salary graphics are intentionally masked by the site. Never infer a number from them.
    if (field === 'salary' && /salary-mask|<svg/i.test(raw)) continue
    const text = plain(raw).slice(0, field === 'seo-description' ? 2000 : 140)
    if (field === 'name' && token[1] === 'a')
      fields.url = zhaopinDetailUrl(attribute(token[0], 'href'))
    if (field === 'skill-tag') {
      if (text && tags.length < 12 && !tags.includes(text)) tags.push(text)
    } else fields[field] = text
  }
  const { name: title, 'company-name': company, location, url } = fields
  const city = location?.split(/[\s·-]/)[0].replace(/市$/, '')
  if (!title || !company || !url || !city || !/^[\p{Script=Han}]{2,12}$/u.test(city)) return null
  const meta = [...(fields['seo-meta'] || '').split(/\s*·\s*/), ...tags]
  return {
    id: 'zl-' + url.slice(url.lastIndexOf('/') + 1, -4),
    title,
    company,
    city,
    tags,
    url,
    source,
    email: '',
    publishedAt: '',
    salary: fields.salary || unknown,
    education:
      meta.find((t) => /^(?:大专|本科|硕士|研究生|博士|中专|高中|中技|学历不限)/.test(t)) ||
      unknown,
    experience:
      meta.find((t) => /^(?:经验不限|应届|无经验|在校|不足\d+年|\d+(?:[-~至]\d+)?年)/.test(t)) ||
      unknown,
    type: /实习/.test(title) ? '实习' : /兼职/.test(title) ? '兼职' : unknown,
    description: [tags.join('、'), fields['seo-description']].filter(Boolean).join('\n'),
  }
}

function result(jobs, error) {
  const status = { name: source, count: jobs.length }
  if (error) status.error = error
  if (error === blocked) status.paused = true
  return { jobs, sources: [status] }
}

function parseList(text, city) {
  const html = stripHiddenElements(text)
  const visible = plain(html)
  if (/安全验证|访问过于频繁|请完成验证|请先登录|请登录后查看|登录后才能|滑块验证/.test(visible))
    return result([], blocked)
  const jobs = new Map()
  let valid = false
  for (const card of cards(html)) {
    if (card.length > 32768) continue
    const job = parseCard(card)
    if (!job) continue
    valid = true
    if (!city || city === job.city) jobs.set(job.id, job)
    if (jobs.size >= 20) break
  }
  if (valid || /没有找到相关职位|暂无相关职位/.test(visible)) return result([...jobs.values()])
  return result([], /验证码|扫码登录|短信登录|登录后/.test(visible) ? blocked : changed)
}

export async function fetchZhaopin({ keywords = [], city = '', signal } = {}) {
  const word = Array.isArray(keywords) && keywords.find((k) => typeof k === 'string' && k.trim())
  if (!word) return { jobs: [], sources: [] }
  const url = zhaopinSearchUrl(word, city)
  if (!url) return result([], '智联招聘暂不支持该城市或职位词。')
  const timeout = AbortSignal.timeout(5000)
  const guard = signal ? AbortSignal.any([signal, timeout]) : timeout
  try {
    guard.throwIfAborted()
    const cached = cache.get(url)
    if (cached?.until > Date.now()) return result(cached.jobs)
    const response = await fetch(url, { signal: guard, redirect: 'manual', credentials: 'omit' })
    if (!response.ok || response.redirected || (response.url && response.url !== url)) {
      await response.body?.cancel().catch(() => {})
      if (
        (response.status >= 300 && response.status < 400) ||
        [401, 403, 429].includes(response.status)
      )
        return result([], blocked)
      return result([], '暂时无法获取智联招聘岗位。')
    }
    const text = await readLimitedText(response)
    guard.throwIfAborted()
    const out = parseList(text, cityName(city))
    if (out.jobs.length) {
      if (cache.size >= 60) cache.delete(cache.keys().next().value)
      cache.set(url, { jobs: out.jobs, until: Date.now() + 180000 })
    }
    return out
  } catch (error) {
    if (guard.aborted) return result([], '智联招聘请求已取消或超时。')
    if (error.message === '响应过大') return result([], '智联招聘响应过大，已停止读取。')
    return result([], '暂时无法获取智联招聘岗位，请稍后重试。')
  }
}

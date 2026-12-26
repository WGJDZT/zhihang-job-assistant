import { existsSync, readFileSync } from 'node:fs'
import { searchUniversity, plain, parsePosting, university } from './mailjobs-nankai.mjs'
import { isSafeRemoteHttpsUrl } from './launch-service.mjs'

const local = new URL('../data/mailjobs.json', import.meta.url)
const seed = new URL('../data/mail-seed.json', import.meta.url)
export const mailEntries = JSON.parse(readFileSync(existsSync(local) ? local : seed, 'utf8'))
const entries = mailEntries
const known = new Set(entries.map((j) => j.id))
const cache = new Map()
const inactive = new Set()
const maxBytes = 512 * 1024
const interval = 15 * 60 * 1000
const normalize = (s) => s.toLowerCase().replace(/\s/g, '')

// The only request targets are audited URLs from the local catalogue, the
// employer's public job data file and numeric links from the university index.
async function readPage(url, signal) {
  if (!isSafeRemoteHttpsUrl(url)) throw new Error('不支持的招聘链接')
  const hit = cache.get(url)
  if (hit?.end > Date.now()) return hit.text
  const response = await fetch(url, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(3500)]),
    redirect: 'error',
  })
  if (!response.ok || !response.body) {
    await response.body?.cancel()
    if (response.status === 404 || response.status === 410) return ''
    throw new Error('网页暂时不可用')
  }
  const chunks = []
  let length = 0
  for await (const chunk of response.body) {
    length += chunk.length
    if (length > maxBytes) throw new Error('网页过大')
    chunks.push(chunk)
  }
  const text = Buffer.concat(chunks).toString('utf8')
  if (!text.trim()) throw new Error('网页内容为空')
  if (cache.size >= 80) cache.delete(cache.keys().next().value)
  cache.set(url, { text, end: Date.now() + interval })
  return text
}

function relevant(job, keywords, city) {
  if (city && !job.city.includes(city)) return false
  const text = normalize([job.title, job.company, job.description, ...(job.tags || [])].join(' '))
  return keywords.some((term) => {
    const key = normalize(term)
    if (text.includes(key)) return true
    return (
      /^(ai应用|agent|智能体|人工智能|大模型|rag|llm)/.test(key) &&
      /ai|agent|智能体|大模型|人工智能|rag|llm/.test(text)
    )
  })
}

function hasExactEmail(text, email) {
  if (!email) return false
  const escaped = email.replace(/[.*+?^$()|[\]\\]/g, '\\$&')
  return new RegExp('(?<![a-z0-9._%+-])' + escaped + '(?![a-z0-9.-])', 'i').test(text)
}

async function verify(job, read, today) {
  const html = await read(job.url)
  if (!html) return false
  if (job.source === university) {
    if (!html.includes('class="title1"')) throw new Error('无法识别招聘页')
    const current = parsePosting(html, job.id.replace(/^mail-nk-/, ''), today)
    return (
      current?.email === job.email &&
      current.publishedAt === job.publishedAt &&
      normalize(current.title).includes(normalize(job.title))
    )
  }
  // Some pages advertise multiple roles or keep hidden cards for closed ones.
  // Only compare against the card for the previously reviewed position.
  let visible = plain(html)
  if (job.id.startsWith('mail-rongyi-')) {
    const catalogue = await read('https://rongyi.ink/js/jobs.js')
    visible = catalogue.split('const JOBS =')[1] || ''
    if (!visible) throw new Error('无法复核职位列表')
    return (
      visible.includes("title: '" + job.title + "'") &&
      hasExactEmail(catalogue, job.email) &&
      hasExactEmail(plain(html), job.email)
    )
  }
  if (job.id.startsWith('mail-ideaos-')) {
    const cards = html.split('<div class="job-card"')
    if (cards.length < 2) throw new Error('无法复核职位卡片')
    return cards
      .slice(1)
      .filter(
        (card) =>
          !/display:\s*none|visibility:\s*hidden|\bhidden\b|aria-hidden\s*=\s*["']?true["']?/i.test(
            card.split('>')[0],
          ),
      )
      .some((card) => plain(card).includes(job.title) && card.includes('mailto:' + job.email))
  }
  if (job.id.startsWith('mail-flypai-')) {
    const cards = html.split('<h3 class="role-title">')
    if (cards.length < 2) throw new Error('无法复核社招职位')
    return cards.some(
      (card) =>
        card.startsWith(job.title + '</h3>') &&
        card.includes('广州 · 社招') &&
        card.includes('mailto:' + job.email + '?subject=应聘：' + job.title + '（社招）'),
    )
  }
  if (!hasExactEmail(visible, job.email) && !/投递|招聘邮箱/.test(visible))
    throw new Error('无法复核招聘邮箱')
  return normalize(visible).includes(normalize(job.title)) && hasExactEmail(visible, job.email)
}

export async function fetchMailJobs({ keywords = [], city = '', signal } = {}) {
  const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10)
  const deadline = AbortSignal.timeout(7200)
  const combined = signal ? AbortSignal.any([signal, deadline]) : deadline
  const pending = new Map()
  const read = (url) => {
    if (!pending.has(url)) pending.set(url, readPage(url, combined))
    return pending.get(url)
  }
  const terms = keywords.filter(
    (s) => typeof s === 'string' && /^[\p{L}0-9. #+-]{1,32}$/u.test(s) && !/\d{5}/.test(s) && s.trim(),
  )
  const region = city.replace(/市$/, '')
  const candidates = entries.filter((j) => relevant(j, terms, region))
  const [reviews, live] = await Promise.all([
    Promise.allSettled(candidates.map((job) => verify(job, read, today))),
    searchUniversity({ keywords: terms, city: region, read, today, existing: known }),
  ])
  const jobs = [],
    removedIds = []
  let unavailable = 0
  reviews.forEach((result, i) => {
    const job = candidates[i]
    if (result.status === 'fulfilled') {
      if (result.value) inactive.delete(job.id)
      else inactive.add(job.id)
    }
    if (inactive.has(job.id)) return removedIds.push(job.id)
    if (result.status === 'rejected') unavailable++
    jobs.push(result.status === 'rejected' ? job : { ...job, verifiedAt: today })
  })
  const cached = { name: '公开招聘邮箱', count: jobs.length }
  if (unavailable) cached.error = unavailable + ' 个岗位暂时无法复核，保留原记录'
  const key = (job) => normalize(job.email + '|' + job.title)
  const unique = new Set(entries.map(key))
  const fresh = live.jobs.filter((job) => {
    const id = key(job)
    if (unique.has(id) || !relevant(job, terms, region)) return false
    unique.add(id)
    return true
  })
  const source = { name: university, count: fresh.length }
  if (live.failures) source.error = '部分招聘页面连接失败'
  return { jobs: [...jobs, ...fresh], removedIds, sources: [cached, source] }
}

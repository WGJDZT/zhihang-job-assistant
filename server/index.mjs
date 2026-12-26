import { createServer } from 'node:http'
import { readFileSync, existsSync, mkdirSync, writeFileSync, renameSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createHash, randomUUID } from 'node:crypto'
import { basename, extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readResume, InputError, limit, assertInput } from './resume.mjs'
import { analyzeResume, matchJob } from './match.mjs'
import {
  assertMailReview,
  createMailer,
  deliver,
  describeError,
  isAddress,
  mailFailure,
  restoreMailReview,
} from './delivery.mjs'
import { fetchLiveJobs } from './live.mjs'
import { fetchMailJobs, mailEntries } from './mailjobs.mjs'
import { importBoss } from './import-boss.mjs'
import { BossPilot } from './boss-pilot.mjs'
import { createBossLibrary } from './boss-library.mjs'
import { expandKeywords, searchTerms } from './expand-keywords.mjs'
import { createLaunchGuard } from './launch-service.mjs'

const root = fileURLToPath(new URL('../', import.meta.url)),
  dist = join(root, 'dist')
const priv = process.env.ZH_DATA_DIR || join(root, '.private')
const host = '127.0.0.1',
  port = Number(process.env.PORT || 4318)
mkdirSync(priv, { recursive: true })
function load(path, ifMissing) {
  return existsSync(path)
    ? JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''))
    : ifMissing
}
function save(file, value) {
  const dest = join(priv, file)
  writeFileSync(dest + '.tmp', JSON.stringify(value), { mode: 0o600 })
  renameSync(dest + '.tmp', dest)
}
let active = null
const catalog = new Map()
const records = load(join(priv, 'history.json'), [])
const pins = load(join(priv, 'bookmarks.json'), [])
const chinaToday = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10)
function valid(j) {
  return (
    j?.id &&
    j.company &&
    j.title &&
    /^https:\/\/[^\s]+$/i.test(j.url) &&
    (!j.deadline || j.deadline >= chinaToday())
  )
}
function register(jobs) {
  for (const job of jobs) {
    if (!valid(job)) continue
    const email = isAddress(job.email) ? job.email : ''
    catalog.set(job.id, { ...job, email })
  }
}
const starter = [
  ...load(join(root, 'data', 'boss-seed.json'), []),
  ...mailEntries,
  ...load(join(root, 'data', 'livejobs.json'), []),
]
register(pins)
register(starter)
const storeBossJobs = createBossLibrary({ priv, valid, lookup: (id) => catalog.get(id), register })
register(load(join(priv, 'listings.json'), []).filter((j) => j.seenAt > Date.now() - 24 * 3600000))
function makeResume(file) {
  const profile = { ...analyzeResume(file.text, file.filename), preferredCities: ['广州', '深圳'] }
  const warning = /@(?:163|qq|126|gmail|hotmail|outlook)com\b/i.test(file.text)
    ? '简历中有邮箱域名可能漏写了英文句点，请检查原件，确认无误后再投递。'
    : ''
  const fingerprint = createHash('sha256').update(file.data).digest('hex')
  return { ...file, profile, warning, version: randomUUID(), fingerprint }
}
try {
  const cd = load(join(priv, 'resume.json'), load(join(priv, 'default.json'), null))
  if (cd?.file) active = makeResume(await readResume(basename(cd.file), readFileSync(cd.file)))
  if (cd?.filename)
    active = makeResume(await readResume(cd.filename, Buffer.from(cd.base64, 'base64')))
} catch {
  console.warn('未能载入上次使用的简历，请打开网页重新导入。')
}

function resumeInfo() {
  if (!active) return null
  const { profile, filename, version, warning } = active
  return {
    profile,
    bossKeywords: expandKeywords(profile),
    filename,
    version,
    warning,
    size: active.data.length,
  }
}
// Unchanged job objects retain their scores while new pages arrive.
// Replacing a job or changing the resume invalidates just those cache entries.
const scores = new WeakMap()
function rank(jobs, profile) {
  if (!profile) return []
  return jobs.filter(valid).map((job) => {
    const cached = scores.get(job)
    if (cached?.profile === profile) return cached.job
    const ranked = { ...job, ...matchJob(profile, job) }
    if (profile === active?.profile) scores.set(job, { profile, job: ranked })
    return ranked
  })
}
function localJobs(city) {
  const profile = active?.profile
  return rank(
    [...catalog.values()],
    profile && city && city !== '广深优先' ? { ...profile, preferredCities: [city] } : profile,
  )
}
function state() {
  return {
    resume: resumeInfo(),
    jobs: localJobs(),
    records,
    pins: pins.map((j) => j.id),
    pilot: pilot.status(),
  }
}
function requireVersion(v) {
  assertInput(active && active.version === v, '简历已更换，请刷新页面后重新选择。')
}
const inFlight = new Map()
async function refresh({ city = '', version, query = '' }) {
  requireVersion(version)
  assertInput(typeof city === 'string' && /^[\p{Script=Han}]{0,10}$/u.test(city), '城市名称无效。')
  assertInput(typeof query === 'string', '请输入简短的职位关键词。')
  const keywords = query.trim()
    ? searchTerms(active.profile, { query })
    : active.profile.keywords.filter((k) => k.length <= 24 && !/@|\d{5}/.test(k))
  const key = JSON.stringify([city, keywords])
  if (!keywords.length) return { jobs: localJobs(city), sources: [], noKeywords: true }
  if (!inFlight.has(key)) {
    const signal = AbortSignal.timeout(10500)
    const region = city === '广深优先'
    const feeds = [
      ...(region ? ['广州', '深圳'] : [city]).map((c) => [fetchLiveJobs, c]),
      [fetchMailJobs, region ? '' : city],
    ]
    const task = Promise.all(
      feeds.map(async ([fn, place]) => {
        try {
          const out = await fn({ keywords, city: place, signal })
          if (region && place)
            out.sources = out.sources.map((s) => ({ ...s, name: s.name + '（' + place + '）' }))
          return out
        } catch {
          return {
            jobs: [],
            sources: [
              {
                name: (fn === fetchMailJobs ? '招聘邮箱' : '公开岗位') + place,
                count: 0,
                error: '暂时无法连接',
              },
            ],
          }
        }
      }),
    )
      .then((results) => {
        const items = results.flatMap((r) => r.jobs).map((j) => ({ ...j, seenAt: Date.now() }))
        for (const id of results.flatMap((r) => r.removedIds || [])) catalog.delete(id)
        register(items)
        save(
          'listings.json',
          [...catalog.values()]
            .filter((j) => j.seenAt)
            .sort((a, b) => b.seenAt - a.seenAt)
            .slice(0, 400),
        )
        return { sources: results.flatMap((r) => r.sources), updated: items.length }
      })
      .finally(() => inFlight.delete(key))
    inFlight.set(key, task)
  }
  const info = await inFlight.get(key)
  requireVersion(version)
  return { ...info, jobs: localJobs(city) }
}

function saveRecord(rec) {
  const other = records.filter((r) => r.id !== rec.id)
  save('history.json', [rec, ...other])
  records.splice(0, records.length, rec, ...other)
  return rec
}
function record(job, status, note = '', details = {}) {
  const rec = {
    id: job.id,
    title: job.title,
    company: job.company,
    url: job.url,
    email: job.email,
    city: job.city,
    status,
    note,
    source: job.source,
    at: Date.now(),
    filename: active.filename,
    ...details,
  }
  return saveRecord(rec)
}
function notifyTabs(rec) {
  pilot.changed([], true)
  return rec
}
async function apply(input) {
  const { version, id, mail, displayName, subject, body, confirm, recipient } = input
  const prior = records.find((r) => r.id === id)
  if (assertMailReview(prior, input)) {
    // Resolving a past attempt must work after the listing expires or the CV changes.
    const { reviewId, needsReview, ...original } = prior
    return notifyTabs(
      saveRecord({ ...original, status: 'sent', note: '已核对发件记录，本次未重发。' }),
    )
  }
  requireVersion(version)
  const job = catalog.get(id)
  assertInput(valid(job), '未找到岗位或岗位已过期。')
  assertInput(job.source !== 'BOSS 直聘' || !pilot.locked, 'BOSS 任务进行中，请先结束任务。')
  if (confirm === 'submitted-on-site') {
    assertInput(!job.email, '此岗位支持邮箱直投。')
    return notifyTabs(record(job, 'manual'))
  }
  assertInput(
    confirm === 'send-with-resume' && recipient === job.email && isAddress(job.email),
    '请核对招聘邮箱后再发送。',
  )
  const mailer = createMailer(mail)
  const current = active
  notifyTabs(record(job, 'pending'))
  try {
    await deliver({ mailer, from: mail.from, displayName, job, resume: current, subject, body })
  } catch (e) {
    return notifyTabs(record(job, 'failed', describeError(e), mailFailure(e)))
  } finally {
    mailer.close()
  }
  return notifyTabs(record(job, 'sent'))
}
const pilot = new BossPilot({
  getResume: () => active,
  lookup: (id) => catalog.get(id),
  getRecord: (id) => records.find((r) => r.id === id),
  saveJobs: storeBossJobs,
  writeRecord: record,
  checkpoint: {
    read: () => load(join(priv, 'search-progress.json'), null),
    write: (data) => save('search-progress.json', data),
  },
})

async function readBody(req, max) {
  let bytes = 0
  const chunks = []
  for await (const c of req) {
    bytes += c.length
    assertInput(bytes <= max, '请求过大，简历不能超过 10 MB。')
    chunks.push(c)
  }
  return Buffer.concat(chunks)
}
async function api(req, path, params) {
  assertInput(req.headers['x-zhihang'] === '1', '请从职航网页访问。')
  if (path === '/api/state' && req.method === 'GET') return state()
  if (path === '/api/boss/status' && req.method === 'GET') {
    const status = pilot.status()
    if (!params.has('since')) return status
    const version = active?.version || ''
    if (version !== params.get('version')) return { stale: true }
    const delta = pilot.changesSince(Number(params.get('since')))
    if (!delta) return { ...status, full: true }
    // Avoid sending the entire set of matching IDs and redrawing the list
    // on every idle heartbeat. Only the visible dashboard state is compared.
    const stamp = createHash('sha256').update(JSON.stringify(status)).digest('hex')
    if (status.revision === Number(params.get('since')) && params.get('stamp') === stamp)
      return { unchanged: true }
    status.stamp = stamp
    if (delta.jobs.length)
      status.jobs = rank(
        delta.jobs.map((id) => catalog.get(id)),
        active?.profile,
      )
    if (delta.records) status.records = records
    return status
  }
  assertInput(req.method === 'POST', '不支持的请求。')
  if (path === '/api/resume') {
    const filename = decodeURIComponent(req.headers['x-filename'] || '')
    const data = await readBody(req, limit)
    const file = makeResume(await readResume(filename, data))
    assertInput(!pilot.locked, '请先结束 BOSS 任务和附件自动检查，再更换简历。')
    assertInput(!records.some((r) => r.status === 'pending'), '请等待当前投递结束。')
    pilot.clearResults()
    save('resume.json', { filename: file.filename, base64: data.toString('base64') })
    active = file
    return state()
  }
  const input = JSON.parse(
    (await readBody(req, path === '/api/boss/control' ? 2 * 1024 * 1024 : 65536)).toString(
      'utf8',
    ) || '{}',
  )
  switch (path) {
    case '/api/boss/control':
      return pilot.command(input)
    case '/api/search':
      return refresh(input)
    case '/api/boss': {
      requireVersion(input.version)
      assertInput(!pilot.locked, '请先完成或停止当前的 BOSS 任务。')
      const job = importBoss(input)
      storeBossJobs([job])
      return { id: job.id, jobs: localJobs() }
    }
    case '/api/pin': {
      const job = catalog.get(input.id)
      assertInput(job, '找不到这个岗位。')
      const index = pins.findIndex((j) => j.id === input.id)
      if (index === -1 && input.value) pins.unshift(job)
      else if (!input.value && index !== -1) pins.splice(index, 1)
      save('bookmarks.json', pins)
      return pins.map((j) => j.id)
    }
    case '/api/resume/remove':
      requireVersion(input.version)
      assertInput(!pilot.locked, '请先结束 BOSS 任务和附件自动检查，再移除简历。')
      assertInput(!records.some((r) => r.status === 'pending'), '请等待当前投递结束。')
      pilot.clearResults()
      save('resume.json', null)
      active = null
      return state()
    case '/api/verify': {
      const client = createMailer(input)
      try {
        await client.verify()
        return { ok: true }
      } catch (e) {
        throw new InputError(describeError(e, true))
      } finally {
        client.close()
      }
    }
    case '/api/apply':
      return apply(input)
    default:
      throw new InputError('接口不存在。')
  }
}
let recovered = false
for (const rec of records) {
  if (restoreMailReview(rec)) recovered = true
  else if (['opening', 'sendingResume'].includes(rec.status)) {
    rec.status = 'review'
    rec.note = '上次操作中断，请在 BOSS 直聘核对。为防重复发送，不会自动重试。'
    recovered = true
  }
}
if (recovered) save('history.json', records)
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.jpg': 'image/jpeg',
}
const launchGuard = createLaunchGuard({
  root,
  priv,
  busy: () =>
    pilot.locked ||
    pilot.window.open ||
    inFlight.size > 0 ||
    records.some((r) => r.status === 'pending'),
})
const server = createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  )
  res.setHeader('Cache-Control', 'no-store')
  if (
    req.headers.host !== host + ':' + port ||
    (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host)
  ) {
    res.writeHead(403)
    res.end()
    return
  }
  if (launchGuard(req, res, server)) return
  const url = new URL(req.url, 'http://' + host)
  try {
    if (url.pathname.startsWith('/api/')) {
      res.setHeader('Content-Type', 'application/json;charset=utf-8')
      res.end(JSON.stringify(await api(req, url.pathname, url.searchParams)))
      return
    }
    const path = resolve(
      dist,
      url.pathname === '/' ? 'index.html' : '.' + decodeURIComponent(url.pathname),
    )
    if (!path.startsWith(dist + sep) || !mime[extname(path)]) {
      res.writeHead(404)
      res.end()
      return
    }
    // Logo artwork is optional. Clean installs display the company initials.
    const content =
      url.pathname === '/companies/sources.json' && !existsSync(path) ? '{}' : await readFile(path)
    res.setHeader('Content-Type', mime[extname(path)])
    res.end(content)
  } catch (e) {
    res.writeHead(e instanceof InputError ? 400 : e.code === 'ENOENT' ? 404 : 500, {
      'Content-Type': 'application/json;charset=utf-8',
    })
    res.end(
      JSON.stringify({
        error: e instanceof InputError ? e.message : '本地服务未能完成请求，请刷新后重试。',
      }),
    )
  }
})
server.listen(port, host, () => console.log('职航已启动 http://' + host + ':' + port))

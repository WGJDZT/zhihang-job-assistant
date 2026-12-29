import { createServer } from 'node:http'
import { readFileSync, existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readResume, InputError, limit, assertInput } from './resume.mjs'
import { analyzeResume, matchJob, roleOptions } from './match.mjs'
import { educationOptions } from './education.mjs'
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
import { createPortalSearch } from './portals.mjs'
import { PortalWindow } from './portal-window.mjs'
import { pageChoices, portalAreas, portals } from '../shared/portals.mjs'
import { fetchMailJobs, mailEntries } from './mailjobs.mjs'
import { importBoss, importBossBatch } from './import-boss.mjs'
import { BossPilot } from './boss-pilot.mjs'
import { JobView } from './job-view.mjs'
import { createBossLibrary } from './boss-library.mjs'
import { expandKeywords, searchTerms } from './expand-keywords.mjs'
import {
  atomicWritePrivate,
  browserBinary,
  browserPreference,
  createLaunchGuard,
  ensurePrivateDir,
  safeEqual,
} from './launch-service.mjs'

const root = fileURLToPath(new URL('../', import.meta.url)),
  dist = join(root, 'dist')
const priv = process.env.ZH_DATA_DIR || join(root, '.private')
const host = '127.0.0.1',
  port = Number(process.env.PORT || 4318)
ensurePrivateDir(priv)
const sessionToken = randomBytes(32).toString('hex')
const csrfToken = createHash('sha256').update('csrf:' + sessionToken).digest('hex')
atomicWritePrivate(join(priv, '.session-token'), sessionToken)
// A URL fragment alone must never start a search. Issue these short-lived,
// one-use IDs only after /auth has verified the process's launch token.
const quickSearches = new Map()
function launchLocation(req, params) {
  const site = req.headers['sec-fetch-site']
  const dest = req.headers['sec-fetch-dest']
  if (
    params.get('search') !== '1' ||
    params.getAll('search').length !== 1 ||
    params.getAll('token').length !== 1 ||
    (site && site !== 'none') ||
    (dest && dest !== 'document') ||
    req.headers['sec-purpose'] ||
    req.headers.purpose
  )
    return '/'
  const now = Date.now()
  for (const [id, until] of quickSearches) {
    if (until <= now || quickSearches.size >= 16) quickSearches.delete(id)
  }
  const id = randomBytes(16).toString('hex')
  quickSearches.set(id, now + 90_000)
  return '/#search=' + id
}
function hasSession(req) {
  const cookieHeader = req.headers.cookie || ''
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=')
    if (eq === -1) continue
    const name = part.slice(0, eq).trim()
    if (name === 'zh_session') return safeEqual(part.slice(eq + 1).trim(), sessionToken)
  }
  return false
}
function load(path, ifMissing) {
  return existsSync(path)
    ? JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''))
    : ifMissing
}
function save(file, value) {
  atomicWritePrivate(join(priv, file), JSON.stringify(value))
}
const maxCatalogSize = 4000
const listUrlPattern = /^https:\/\/www\.zhipin\.com\/zhaopin\/[\w~-]+\/$/
const httpsUrlPattern = /^https:\/\/[^\s]+$/i
let active = null
const catalog = new Map()
const rawRecords = load(join(priv, 'history.json'), [])
const records = Array.isArray(rawRecords)
  ? rawRecords
      .filter((r) => r && typeof r === 'object' && typeof r.id === 'string')
      .map((r) => ({ ...r, url: typeof r.url === 'string' && httpsUrlPattern.test(r.url) ? r.url : '' }))
  : []
const rawPins = load(join(priv, 'bookmarks.json'), [])
const pins = Array.isArray(rawPins) ? rawPins.filter((j) => j && typeof j === 'object') : []
const pinnedIds = new Set()
const starterIds = new Set()
const chinaToday = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10)
function valid(j) {
  return (
    j?.id &&
    j.company &&
    j.title &&
    httpsUrlPattern.test(j.url) &&
    (!j.deadline || j.deadline >= chinaToday())
  )
}
function register(jobs) {
  const evicted = []
  for (const job of jobs) {
    if (!valid(job)) continue
    if (!catalog.has(job.id) && catalog.size >= maxCatalogSize) {
      for (const key of catalog.keys()) {
        if (!pinnedIds.has(key) && !starterIds.has(key)) {
          catalog.delete(key)
          evicted.push(key)
          break
        }
      }
    }
    const email = isAddress(job.email) ? job.email : ''
    const entry = { ...job, email }
    if (entry.listUrl !== undefined && (typeof entry.listUrl !== 'string' || !listUrlPattern.test(entry.listUrl)))
      delete entry.listUrl
    catalog.set(job.id, entry)
  }
  return evicted
}
const starter = [
  ...load(join(root, 'data', 'boss-seed.json'), []),
  ...mailEntries,
  ...load(join(root, 'data', 'livejobs.json'), []),
]
for (const job of pins) if (job?.id) pinnedIds.add(job.id)
for (const job of starter) if (job?.id) starterIds.add(job.id)
register(pins)
register(starter)
const storeBossJobs = createBossLibrary({ priv, valid, lookup: (id) => catalog.get(id), register })
register(load(join(priv, 'listings.json'), []).filter((j) => j.seenAt > Date.now() - 24 * 3600000))
function makeResume(file, selectedRole = '', selectedEducation = '') {
  const profile = {
    ...analyzeResume(file.text, file.filename, new Date(), selectedRole, selectedEducation),
    preferredCities: ['广州', '深圳'],
  }
  const warning = /@(?:163|qq|126|gmail|hotmail|outlook)com\b/i.test(file.text)
    ? '简历中有邮箱域名可能漏写了英文句点，请检查原件，确认无误后再投递。'
    : ''
  // A degree correction invalidates old scores, not the job-search plan.
  const fingerprint = createHash('sha256').update(file.data).update(selectedRole).digest('hex')
  return { ...file, profile, selectedRole, warning, version: randomUUID(), fingerprint }
}
try {
  const cd = load(join(priv, 'resume.json'), load(join(priv, 'default.json'), null))
  if (cd?.filename && typeof cd.base64 === 'string')
    active = makeResume(
      await readResume(cd.filename, Buffer.from(cd.base64, 'base64')),
      roleOptions.includes(cd.selectedRole) ? cd.selectedRole : '',
      educationOptions.includes(cd.selectedEducation) ? cd.selectedEducation : '',
    )
} catch {
  console.warn('未能载入上次使用的简历，请打开网页重新导入。')
}

function resumeInfo() {
  if (!active) return null
  const { profile, filename, version, warning } = active
  return {
    profile,
    roleOptions,
    educationOptions,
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
function localJobs(city, jobs = [...catalog.values()]) {
  const profile = active?.profile
  return rank(
    jobs,
    profile && city && city !== '广深优先' ? { ...profile, preferredCities: [city] } : profile,
  )
}
function state(city) {
  return {
    resume: resumeInfo(),
    jobs: localJobs(city),
    records,
    pins: pins.map((j) => j.id),
    portalWindow: portalWindow.status(),
    pilot: pilot.status(),
  }
}
function requireVersion(v) {
  assertInput(active && active.version === v, '简历已更换，请刷新页面后重新选择。')
}
const inFlight = new Map()
const fetchPortals = createPortalSearch()
const portalWindow = new PortalWindow()
let windowBusy = false
const knownPortal = (key) => portals.some(([id]) => id === key)

function saveListings(results) {
  const now = Date.now()
  const entries = new Map()
  for (const result of results) {
    for (const job of result.jobs) {
      if (valid(job)) entries.set(job.id, { ...job, seenAt: now })
    }
  }
  const newIds = [...entries.keys()].filter((id) => !catalog.has(id))
  const removedIds = results.flatMap((r) => r.removedIds || [])
  for (const id of removedIds) catalog.delete(id)
  const evicted = register(entries.values())
  if (entries.size || removedIds.length)
    save(
      'listings.json',
      [...catalog.values()]
        .filter((j) => j.seenAt > now - 24 * 3600000)
        .sort((a, b) => b.seenAt - a.seenAt)
        .slice(0, 1500),
    )
  return {
    sources: results.flatMap((r) => r.sources || []),
    updated: entries.size,
    newIds,
    removedIds: [...removedIds, ...evicted],
    ids: [...entries.keys()],
  }
}

async function controlPortal({ action, version, portal, keyword, city }) {
  requireVersion(version)
  assertInput(knownPortal(portal), '未知招聘渠道。')
  assertInput(!windowBusy, '专用窗口正在处理上一个操作。')
  windowBusy = true
  try {
    let info
    if (action === 'open') {
      assertInput(
        !portalWindow.open || portalWindow.status()?.portal === portal,
        '请先关闭另一平台的专用窗口。',
      )
      assertInput(typeof keyword === 'string' && !!keyword.trim(), '请输入职位词。')
      assertInput(typeof city === 'string' && /^[\p{Script=Han}]{1,10}$/u.test(city), '城市名称无效。')
      const [word] = searchTerms(active.profile, { query: keyword })
      await portalWindow.connect({ portal, version: active.fingerprint, city, keyword: word })
    } else if (action === 'close') {
      assertInput(!portalWindow.open || portalWindow.status()?.portal === portal, '专用窗口已切换。')
      await portalWindow.close()
    } else {
      assertInput(action === 'sync', '不支持的窗口操作。')
      const current = portalWindow.status()
      const { jobs } = await portalWindow.sync({ portal, version: active.fingerprint })
      requireVersion(version)
      info = saveListings([{ jobs }])
      info.jobs = localJobs(current.city === '全国' ? '' : current.city, jobs)
      info.partial = true
    }
    requireVersion(version)
    return { ...info, portalWindow: portalWindow.status() }
  } finally {
    windowBusy = false
  }
}

async function refresh({ city = '', version, query = '', retryPortal = '', page = 1, targets }) {
  requireVersion(version)
  assertInput(typeof city === 'string' && /^[\p{Script=Han}]{0,10}$/u.test(city), '城市名称无效。')
  assertInput(typeof query === 'string', '请输入简短的职位关键词。')
  const keywords = query.trim()
    ? searchTerms(active.profile, { query })
    : active.profile.keywords.filter((k) => k.length <= 24 && !/@|\d{5}/.test(k))
  assertInput(retryPortal === '' || (knownPortal(retryPortal) && page === 1), '未知招聘渠道。')
  assertInput(pageChoices.includes(page) && (page === 1 || targets), '无效的搜索页码。')
  if (targets !== undefined) {
    const validTargets = portalAreas(city).map((area) => area.target)
    assertInput(
      Array.isArray(targets) &&
        targets.length > 0 &&
        targets.length <= validTargets.length &&
        targets.every((t) => validTargets.includes(t)),
      '请重新选择平台和搜索地区。',
    )
  }
  const key = JSON.stringify([version, city, keywords, retryPortal, page, targets])
  if (!keywords.length) return { jobs: localJobs(city), sources: [], noKeywords: true }
  if (!inFlight.has(key)) {
    const signal = AbortSignal.timeout(page > 1 ? 15500 : 10500)
    const region = city === '广深优先'
    const feeds = [[fetchPortals, city]]
    if (!targets) {
      for (const c of region ? ['广州', '深圳'] : [city]) feeds.push([fetchLiveJobs, c])
      feeds.push([fetchMailJobs, region ? '' : city])
    }
    const task = Promise.all(
      feeds.map(async ([fn, place]) => {
        try {
          const out = await fn({ keywords, city: place, signal, retryPortal, page, targets })
          if (region && place && fn !== fetchPortals)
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
        // A slow response for an older CV must not rewrite the new catalog.
        requireVersion(version)
        return saveListings(results)
      })
      .finally(() => inFlight.delete(key))
    inFlight.set(key, task)
  }
  const info = await inFlight.get(key)
  requireVersion(version)
  const { ids, ...rest } = info
  const jobs = targets ? ids.map((id) => catalog.get(id)) : undefined
  return { ...rest, partial: !!targets, jobs: localJobs(city, jobs) }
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
  pilot.finishBrowser()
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
  assertInput(!job.referenceOnly, '此岗位没有详情链接，仅供查看。')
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
  createView: process.platform === 'win32' ? (plan) => new JobView(priv, plan) : null,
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
let resumeBusy = false
const verifyHits = []
async function api(req, path, params) {
  assertInput(req.headers['x-zhihang'] === '1', '请从职航网页访问。')
  if (path === '/api/state' && req.method === 'GET') return state()
  if (path === '/api/portal/window' && req.method === 'GET')
    return { portalWindow: portalWindow.status() }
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
    assertInput(!resumeBusy, '正在解析上一份简历，请稍候。')
    resumeBusy = true
    try {
      let filename
      try {
        filename = decodeURIComponent(req.headers['x-filename'] || '')
      } catch {
        throw new InputError('文件名编码无效。')
      }
      const data = await readBody(req, limit)
      const file = makeResume(await readResume(filename, data))
      assertInput(!pilot.locked, '请先结束 BOSS 任务和附件自动检查，再更换简历。')
      assertInput(!records.some((r) => r.status === 'pending'), '请等待当前投递结束。')
      pilot.clearResults()
      save('resume.json', { filename: file.filename, base64: data.toString('base64') })
      active = file
      void portalWindow.close().catch(() => {})
      return state()
    } finally {
      resumeBusy = false
    }
  }
  let input
  try {
    input = JSON.parse(
      (
        await readBody(
          req,
          ['/api/boss/control', '/api/boss/import', '/api/boss/browser'].includes(path)
            ? 2 * 1024 * 1024
            : 65536,
        )
      ).toString('utf8') || '{}',
    )
  } catch (e) {
    if (e instanceof InputError) throw e
    throw new InputError('请求格式无效。')
  }
  switch (path) {
    case '/api/quick-search': {
      const id = input?.id
      const until = quickSearches.get(id)
      return { start: quickSearches.delete(id) && until > Date.now() }
    }
    case '/api/boss/browser': {
      if (input?.action === 'location') {
        return {
          folder: join(root, 'extension'),
          browser: browserPreference(priv),
          options: process.platform === 'win32' ? ['edge', 'chrome'].filter((id) => browserBinary(id)) : [],
        }
      }
      if (input?.action === 'preference') {
        const value = input.browser
        assertInput(value === 'default' || browserBinary(value), '未找到所选浏览器。')
        save('browser.json', value)
        return { browser: value }
      }
      requireVersion(input?.version)
      assertInput(!resumeBusy && !records.some((r) => r.status === 'pending'), '请等待简历解析和投递结束。')
      const result = await pilot.browserCommand(input)
      if (result.jobs) result.jobs = localJobs('', result.jobs)
      return result
    }
    case '/api/boss/control':
      return pilot.command(input)
    case '/api/search':
      return refresh(input)
    case '/api/portal/window':
      return controlPortal(input)
    case '/api/resume/direction': {
      requireVersion(input.version)
      const {
        selectedRole = active.selectedRole,
        selectedEducation = active.profile.selectedEducation,
        city = '',
      } = input
      assertInput(selectedRole === '' || roleOptions.includes(selectedRole), '请选择列表中的职业方向。')
      assertInput(
        selectedEducation === '' || educationOptions.includes(selectedEducation),
        '请选择列表中的学历。',
      )
      assertInput(typeof city === 'string' && /^[\p{Script=Han}]{0,10}$/u.test(city), '城市名称无效。')
      assertInput(!windowBusy, '请等待专用窗口操作完成。')
      assertInput(!resumeBusy && !pilot.locked, '请先完成简历解析、搜岗和附件检查。')
      assertInput(!records.some((r) => r.status === 'pending'), '请等待当前投递结束。')
      const { filename, data, text } = active
      const roleChanged = selectedRole !== active.selectedRole
      const next = makeResume({ filename, data, text }, selectedRole, selectedEducation)
      save('resume.json', { filename, base64: data.toString('base64'), selectedRole, selectedEducation })
      pilot.finishBrowser()
      if (roleChanged) {
        pilot.clearResults()
        void portalWindow.close().catch(() => {})
      }
      active = next
      return state(roleChanged ? '' : city)
    }
    case '/api/boss/import': {
      requireVersion(input.version)
      const jobs = importBossBatch(input.items)
      pilot.importListings(jobs)
      return { jobs: localJobs(), pilot: pilot.status() }
    }
    case '/api/boss': {
      requireVersion(input.version)
      assertInput(!pilot.locked, '请先完成或停止当前的 BOSS 任务。')
      const job = importBoss(input)
      storeBossJobs([job])
      pilot.finishBrowser()
      return { id: job.id, jobs: localJobs() }
    }
    case '/api/pin': {
      const job = catalog.get(input.id)
      assertInput(job, '找不到这个岗位。')
      const index = pins.findIndex((j) => j.id === input.id)
      if (index === -1 && input.value) {
        pins.unshift(job)
        pinnedIds.add(job.id)
      } else if (!input.value && index !== -1) {
        pins.splice(index, 1)
        pinnedIds.delete(job.id)
      }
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
      void portalWindow.close().catch(() => {})
      return state()
    case '/api/verify': {
      const now = Date.now()
      while (verifyHits.length && now - verifyHits[0] > 60000) verifyHits.shift()
      assertInput(verifyHits.length < 10, '邮箱验证过于频繁，请稍后再试。')
      verifyHits.push(now)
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
    !!pilot.browserRun?.view ||
    pilot.window.open ||
    portalWindow.open ||
    windowBusy ||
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
  if (url.pathname === '/auth' && req.method === 'GET') {
    if (!safeEqual(url.searchParams.get('token'), sessionToken)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end('访问令牌无效，请通过启动职航.cmd 或终端中的启动链接打开。')
      return
    }
    res.writeHead(302, {
      Location: launchLocation(req, url.searchParams),
      'Set-Cookie':
        'zh_session=' + sessionToken + '; HttpOnly; SameSite=Strict; Path=/',
    })
    res.end()
    return
  }
  try {
    if (url.pathname.startsWith('/api/')) {
      const fetchSite = req.headers['sec-fetch-site']
      if (fetchSite && fetchSite !== 'same-origin') {
        res.writeHead(403, { 'Content-Type': 'application/json;charset=utf-8' })
        res.end(JSON.stringify({ error: '禁止跨站请求。' }))
        return
      }
      if (!hasSession(req) || !safeEqual(req.headers['x-zhihang-token'], csrfToken)) {
        res.writeHead(401, { 'Content-Type': 'application/json;charset=utf-8' })
        res.end(
          JSON.stringify({ error: '未授权访问，请通过启动脚本或终端访问链接打开职航。' }),
        )
        return
      }
      res.setHeader('Content-Type', 'application/json;charset=utf-8')
      res.end(JSON.stringify(await api(req, url.pathname, url.searchParams)))
      return
    }
    let decodedPath
    try {
      decodedPath = decodeURIComponent(url.pathname)
    } catch {
      res.writeHead(400)
      res.end()
      return
    }
    const isEntry = url.pathname === '/' || decodedPath === '/index.html'
    if (isEntry && !hasSession(req)) {
      res.writeHead(401, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(
        '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>职航 · 需要授权</title></head><body style="font-family:sans-serif;max-width:520px;margin:80px auto;padding:0 20px;line-height:1.7"><h2>请通过启动脚本打开职航</h2><p>为保护本机简历与投递记录，当前服务启用了会话验证。请双击项目目录中的 <b>启动职航.cmd</b>，或使用终端输出的完整启动链接访问。</p></body></html>',
      )
      return
    }
    const path = resolve(dist, isEntry ? 'index.html' : '.' + decodedPath)
    if (!path.startsWith(dist + sep) || !mime[extname(path)]) {
      res.writeHead(404)
      res.end()
      return
    }
    // Logo artwork is optional. Clean installs display the company initials.
    let content =
      url.pathname === '/companies/sources.json' && !existsSync(path) ? '{}' : await readFile(path)
    if (isEntry) {
      content = content
        .toString('utf8')
        .replace('</head>', '<meta name="zh-csrf" content="' + csrfToken + '" /></head>')
    }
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
server.listen(port, host, () =>
  console.log('职航已启动 http://' + host + ':' + port + '/auth?token=' + sessionToken),
)

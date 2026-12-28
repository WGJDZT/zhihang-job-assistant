import { chromium } from 'playwright-core'
import { resolveTerms } from '../shared/job-terms.mjs'
import { pageChoices } from '../shared/portals.mjs'

// Area codes and city paths from 51job's public city directory.
const cities = {
  广州: ['030200', 'guangzhou'],
  深圳: ['040000', 'shenzhen'],
  北京: ['010000', 'beijing'],
  上海: ['020000', 'shanghai'],
  杭州: ['080200', 'hangzhou'],
  成都: ['090200', 'chengdu'],
  武汉: ['180200', 'wuhan'],
  佛山: ['030600', 'foshan'],
  东莞: ['030800', 'dongguan'],
  珠海: ['030500', 'zhuhai'],
  南京: ['070200', 'nanjing'],
  苏州: ['070300', 'suzhou'],
  西安: ['200200', 'xian'],
  长沙: ['190200', 'changsha'],
  重庆: ['060000', 'chongqing'],
  天津: ['050000', 'tianjin'],
  厦门: ['110300', 'xiamen'],
  郑州: ['170200', 'zhengzhou'],
  合肥: ['150200', 'hefei'],
  青岛: ['120300', 'qingdao'],
  济南: ['120200', 'jinan'],
  大连: ['230300', 'dalian'],
  福州: ['110200', 'fuzhou'],
  南昌: ['130200', 'nanchang'],
  宁波: ['080300', 'ningbo'],
  无锡: ['070400', 'wuxi'],
  昆明: ['250200', 'kunming'],
  南宁: ['140200', 'nanning'],
}
const districts = {
  广州: {
    越秀区: 'yxq',
    荔湾区: 'lwq',
    海珠区: 'hzq',
    天河区: 'thq',
    白云区: 'byq',
    黄埔区: 'hpq',
    番禺区: 'pyq',
    花都区: 'hdq',
    南沙区: 'nsq',
    增城区: 'zcq',
    从化区: 'chq',
  },
  深圳: {
    罗湖区: 'lhq',
    福田区: 'ftq',
    南山区: 'nsq',
    盐田区: 'ytq',
    宝安区: 'baq',
    龙岗区: 'lgq',
    坪山区: 'psq',
    光明区: 'gmq',
    大鹏新区: 'dpxq',
  },
}
const base = 'https://we.51job.com/pc/search'
const unknown = '未注明'
const cache = new Map()

export function job51SearchUrl(word, city, page = 1) {
  if (!pageChoices.includes(page)) return ''
  if (!Object.hasOwn(cities, city)) return ''
  try {
    const keyword = resolveTerms([], [], [word])[0]
    // The public pager changes the rendered list, not the address bar.
    return base + '?' + new URLSearchParams({ jobArea: cities[city][0], keyword, searchType: '2' })
  } catch {
    return ''
  }
}

// Runs inside an isolated browser page. Read only rendered cards. In the
// current layout the title is a span and the only anchor is the company.
export function read51Page(turn) {
  const visible = (el) =>
    !!el?.getClientRects().length && getComputedStyle(el).visibility === 'visible'
  const text = (el) => (visible(el) ? el.innerText.trim().replace(/\s+/g, ' ') : '')
  const body = document.body?.innerText || ''
  if (
    location.origin !== 'https://we.51job.com' ||
    location.pathname !== '/pc/search' ||
    /滑动验证|访问验证|安全验证|访问过于频繁|操作过于频繁|请完成验证|验证码登录|扫码登录后|请先登录|登录后才能|请按住滑块|请登录后查看|登录后查看更多|滑块验证/.test(
      document.title + '\n' + body,
    ) ||
    [...document.querySelectorAll('iframe[src*="captcha"], [role="dialog"], .el-dialog')].some(
      (el) => visible(el) && (el.tagName === 'IFRAME' || /验证|登录/.test(text(el))),
    )
  )
    return { paused: true }
  if ([...document.querySelectorAll('.el-loading-mask')].some(visible)) return false
  const pager = [...document.querySelectorAll('.el-pagination')].find(visible)
  const current = text(pager?.querySelector('li.number.active'))
  const page = /^\d+$/.test(current) ? Number(current) : null
  const next = pager?.querySelector('button.btn-next')
  const hasMore = visible(next)
    ? !next.disabled &&
      !next.classList.contains('disabled') &&
      next.getAttribute('aria-disabled') !== 'true'
    : undefined
  const cards = [...document.querySelectorAll('.joblist-item')].filter(visible).slice(0, 20)
  if (!cards.length && /验证码|扫码登录|短信登录|登录后查看|滑块验证/.test(body))
    return { paused: true }
  if (!cards.length)
    return /暂无相关职位|没有找到相关职位|没有找到符合条件的职位|暂无匹配的职位/.test(body)
      ? { cards: [], page, hasMore: false }
      : false
  if (turn && page !== turn.target) return false
  const rows = cards.map((el) => {
    const title = el.querySelector('.jname')
    const link = title?.closest('a[href]') || title?.querySelector('a[href]')
    let id = ''
    try {
      const raw = el.querySelector('.joblist-item-job[sensorsdata]')?.getAttribute('sensorsdata')
      if (raw && raw.length <= 16384) id = String(JSON.parse(raw).jobId || '')
    } catch {}
    return {
      id,
      href: link?.href || '',
      title: text(title),
      company: text(el.querySelector('.cname')),
      area: text(el.querySelector('.area .shrink-0') || el.querySelector('.area')),
      salary: text(el.querySelector('.sal')),
      tags: [...el.querySelectorAll('.tags .tag')].slice(0, 24).map(text).filter(Boolean),
    }
  })
  // The pager can highlight the new page before the old cards are replaced.
  if (
    turn &&
    !rows.some((row) => {
      const key = row.id || row.href.split(/[?#]/)[0]
      return key && !turn.previous.includes(key)
    })
  )
    return false
  return { cards: rows, page, hasMore }
}

const clean = (value, length) =>
  typeof value === 'string' &&
  value.length <= length &&
  !/[\p{Cc}\p{Cf}]|https?:\/\/|@/iu.test(value)
    ? value.trim()
    : ''
export function parse51Card(card, city) {
  if (!card || !Object.hasOwn(cities, city)) return null
  const [place, district] = clean(card.area, 60).split(/[·\s-]/)
  const title = clean(card.title, 140),
    company = clean(card.company, 140)
  if (!title || !company || place.replace(/市$/, '') !== city) return null
  const link =
    typeof card.href === 'string' &&
    card.href.match(/^https:\/\/jobs\.51job\.com\/([a-z0-9-]{2,35})\/(\d{6,12})\.html(?:[?#].*)?$/)
  if (card.href && (!link || (card.id && link[2] !== card.id))) return null
  const id = link ? link[2] : card.id
  if (typeof id !== 'string' || !/^\d{6,12}$/.test(id)) return null
  const suffix = Object.hasOwn(districts[city] || {}, district)
    ? '-' + districts[city][district]
    : ''
  const path = link ? link[1] : cities[city][1] + suffix
  const tags = [
    ...new Set(
      (Array.isArray(card.tags) ? card.tags : [])
        .slice(0, 24)
        .map((t) => clean(t, 42))
        .filter(Boolean),
    ),
  ]
  return {
    id: '51job-' + id,
    title,
    company,
    city,
    url: 'https://jobs.51job.com/' + path + '/' + id + '.html',
    source: '前程无忧',
    email: '',
    publishedAt: '',
    salary: clean(card.salary, 36) || unknown,
    experience:
      tags.find((t) =>
        /^(?:经验不限|无需经验|应届|在校|无经验|不足\d+年|\d+(?:[-~至]\d+)?年)/.test(t),
      ) || unknown,
    education:
      tags.find((t) => /^(?:学历不限|大专|本科|博士|硕士|研究生|高中|中专|中技)/.test(t)) ||
      unknown,
    type: /实习/.test(title) ? '实习' : /兼职/.test(title) ? '兼职' : unknown,
    tags,
    description: ['职位列表信息 · ' + card.area, tags.join('、')].filter(Boolean).join('\n'),
  }
}

async function launch() {
  for (const channel of ['chrome', 'msedge']) {
    try {
      return await chromium.launch({ channel, headless: true, timeout: 4000 })
    } catch {}
  }
  return null
}
let browserTask
let users = 0

export async function fetch51Jobs({ keywords = [], city, signal, page: target = 1 } = {}) {
  const url = job51SearchUrl(keywords[0], city, target)
  const cacheKey = JSON.stringify([url, target])
  const result = (jobs, error = '', extra = {}) => ({
    jobs,
    sources: [{ name: '前程无忧', count: jobs.length, ...(error && { error }), ...extra }],
  })
  const blocked = () =>
    result([], '前程无忧需要登录或验证，已暂停获取，请前往原站查看。', {
      paused: true,
      hasMore: false,
    })
  const unconfirmed = () =>
    result([], '前程无忧未能确认第 ' + target + ' 页或列表重复，已停止翻页。', { hasMore: false })
  if (!url) return result([], '前程无忧暂不支持该城市、职位词或页码。', { hasMore: false })
  const timeout = AbortSignal.timeout(target === 1 ? 10500 : 15000)
  const guard = signal ? AbortSignal.any([signal, timeout]) : timeout
  if (guard.aborted) return result([], '前程无忧查询已取消。')
  const saved = cache.get(cacheKey)
  if (saved?.until > Date.now()) return saved.out
  if (users >= 4) return result([], '已有前程无忧查询进行中，请稍后再试。')
  // Guangzhou and Shenzhen can share one short-lived process. Each page
  // uses a separate context with no access to the user's regular browser.
  users++
  let page
  const close = () => page?.close().catch(() => {})
  try {
    const browser = await (browserTask ??= launch())
    if (!browser) return result([], '未能启动浏览器，请安装 Chrome 或 Edge。')
    guard.throwIfAborted()
    page = await browser.newPage({ acceptDownloads: false, serviceWorkers: 'block' })
    guard.addEventListener('abort', close, { once: true })
    guard.throwIfAborted()
    const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 8500 })
    if ([401, 403, 429].includes(response?.status())) return blocked()
    if (!response?.ok()) return result([], '前程无忧暂时无法连接。')
    const read = async (turn = null) => {
      const handle = await page.waitForFunction(read51Page, turn, {
        polling: 200,
        timeout: turn ? 4500 : 8500,
      })
      return handle.jsonValue()
    }
    let data = await read()
    if (data.paused) return blocked()
    guard.throwIfAborted()
    if (data.page !== null && data.page !== 1) return unconfirmed()
    if (target > 1) {
      if (!data.cards.length || data.hasMore === false) return result([], '', { hasMore: false })
      const button = page
        .locator(
          '.el-pagination:visible li.number:visible:not(.disabled):not([aria-disabled="true"])',
        )
        .filter({ hasText: new RegExp('^\\s*' + target + '\\s*$') })
      if (data.page !== 1 || (await button.count()) !== 1) return unconfirmed()
      const previous = data.cards.map((row) => row.id || row.href.split(/[?#]/)[0])
      try {
        await button.click({ timeout: 2000 })
        data = await read({ target, previous })
      } catch (error) {
        guard.throwIfAborted()
        if ((await page.evaluate(read51Page).catch(() => null))?.paused) return blocked()
        if (error.name === 'TimeoutError') return unconfirmed()
        throw error
      }
      if (data.paused) return blocked()
      guard.throwIfAborted()
    }
    const jobs = new Map()
    for (const card of data.cards) {
      const job = parse51Card(card, city)
      if (job) jobs.set(job.id, job)
    }
    if (!jobs.size && data.cards.length) return result([], '未能核对职位编号或城市，请在原站查看。')
    const list = [...jobs.values()]
    if (cache.size >= 60) cache.delete(cache.keys().next().value)
    const out = result(list, '', data.hasMore === undefined ? {} : { hasMore: data.hasMore })
    cache.set(cacheKey, { out, until: Date.now() + 180000 })
    return out
  } catch {
    return result(
      [],
      guard.aborted ? '前程无忧查询已取消或超时。' : '未能读取前程无忧公开岗位，请在原站查看。',
    )
  } finally {
    guard.removeEventListener('abort', close)
    await close()
    if (--users === 0) {
      const task = browserTask
      browserTask = null
      await task.then((b) => b?.close()).catch(() => {})
    }
  }
}

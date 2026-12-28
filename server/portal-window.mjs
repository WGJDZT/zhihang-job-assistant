import { chromium } from 'playwright-core'
import { assertInput, InputError } from './resume.mjs'
import { job51SearchUrl, parse51Card, read51Page } from './job51.mjs'
import { parseZhaopinPage, zhaopinSearchUrl } from './zhaopin.mjs'

const closed = '专用窗口已关闭，请重新打开。'
const interrupted = '专用窗口已切换，请确认当前搜索页后重新同步。'
const notList = '请在专用窗口中完成登录或验证，并返回原城市的职位搜索列表。'

async function launchChrome() {
  for (const channel of ['chrome', 'msedge']) {
    try {
      return await chromium.launch({ channel, headless: false, timeout: 16000 })
    } catch {}
  }
  throw new InputError('无法启动专用窗口，请确认已安装 Chrome 或 Edge。')
}

function searchTarget({ portal, keyword, city = '', version }) {
  assertInput(portal === '51job' || portal === 'zhaopin', '请选择前程无忧或智联招聘。')
  assertInput(typeof version === 'string' && version, '请先导入简历。')
  assertInput(typeof city === 'string' && typeof keyword === 'string', '请选择城市和职位词。')
  const build = portal === '51job' ? job51SearchUrl : zhaopinSearchUrl
  const url = build(keyword, city)
  assertInput(url, '请使用支持的城市和有效的职位词，不要填写个人信息。')
  const params = new URL(url).searchParams
  return {
    portal,
    city: portal === 'zhaopin' && !params.has('jl') ? '全国' : city.trim().replace(/市$/, ''),
    keyword: params.get(portal === '51job' ? 'keyword' : 'kw'),
    version,
    url,
  }
}

function checkList(href, target) {
  const current = new URL(href)
  const expected = new URL(target.url)
  const area = target.portal === '51job' ? 'jobArea' : 'jl'
  assertInput(
    !current.username &&
      !current.password &&
      current.origin === expected.origin &&
      current.pathname.replace(/\/$/, '') === expected.pathname.replace(/\/$/, '') &&
      (target.city === '全国' ||
        (current.searchParams.getAll(area).length === 1 &&
          current.searchParams.get(area) === expected.searchParams.get(area))),
    notList,
  )
}

// Runs on the search page only. Never return the account header, login
// fields, site scripts, or any content beyond the visible list.
function readZhaopinCards() {
  if (location.origin !== 'https://www.zhaopin.com' || !/^\/jobs\/?$/.test(location.pathname))
    return { paused: true }
  const visible = (el) => {
    if (!el.getClientRects().length) return false
    for (let node = el; node; node = node.parentElement) {
      const style = getComputedStyle(node)
      if (
        style.visibility !== 'visible' ||
        style.opacity === '0' ||
        style.filter.includes('blur') ||
        node.getAttribute('aria-hidden') === 'true'
      )
        return false
    }
    return true
  }
  if (
    /滑动验证|访问验证|安全验证|请完成验证|滑块验证|访问过于频繁|请先登录|请登录后查看/.test(
      document.title + '\n' + (document.body?.innerText || ''),
    ) ||
    [
      ...document.querySelectorAll(
        'iframe[src*="captcha"], input[type="password"], .job-list-login-gate, [role="dialog"], .login-modal',
      ),
    ].some(
      (el) => visible(el) && (!el.matches('[role="dialog"]') || /登录|验证/.test(el.innerText)),
    )
  )
    return { paused: true }
  const cards = [...document.querySelectorAll('.job-list-panel .job-card')]
    .filter(visible)
    .slice(-20)
  let html = ''
  for (const card of cards) {
    // Keep only visible card fields. Strip unrelated attributes and form
    // controls in the browser before serializing a card for the parser.
    const copy = document.createElement('div')
    copy.className = 'job-card'
    for (const field of card.querySelectorAll('[class*="job-card__"]')) {
      const name = [...field.classList].find((value) =>
        /^job-card__(name|company-name|location|skill-tag|seo-description|seo-meta|salary)$/.test(
          value,
        ),
      )
      if (!name || !visible(field)) continue
      if (
        name === 'job-card__salary' &&
        (field.matches('[class*="salary-mask"]') ||
          field.querySelector('svg, [class*="salary-mask"]'))
      )
        continue
      const node = document.createElement(name === 'job-card__name' ? 'a' : 'span')
      node.className = name
      if (node.localName === 'a' && field.localName === 'a') node.href = field.href.split(/[?#]/)[0]
      node.textContent = field.innerText
      copy.append(node)
    }
    const part = copy.outerHTML
    if (part.length > 32768 || html.length + part.length > 512 * 1024) return { tooLarge: true }
    html += part
  }
  return { html }
}

// A single temporary, visible browser. Reuse a login only for the same site
// and resume. A sync never navigates, follows a popup, or clicks anything.
export class PortalWindow {
  constructor(launch = launchChrome) {
    this.launch = launch
  }
  get open() {
    return !!this.target && !!this.browser?.isConnected() && !this.page.isClosed()
  }
  status() {
    if (!this.open) return null
    const { portal, keyword, city } = this.target
    return { portal, keyword, city }
  }
  async dispose() {
    const browser = this.browser
    this.target = this.browser = this.page = null
    if (browser) await browser.close().catch(() => {})
  }
  async close() {
    this.task = null
    await this.dispose()
  }
  async run(action, opening = false) {
    assertInput(!this.task, '专用窗口正在处理上一次操作，请稍后再试。')
    const token = (this.task = {})
    const active = () => this.task === token
    try {
      const result = await action(active)
      assertInput(active(), interrupted)
      return result
    } catch (error) {
      assertInput(active(), interrupted)
      if (opening) await this.dispose()
      if (error instanceof InputError) throw error
      throw new InputError(
        opening
          ? '未能打开搜索页，请检查网络后重试。'
          : this.open
            ? '搜索页正在变化，请等列表加载完成后再同步。'
            : closed,
      )
    } finally {
      if (active()) this.task = null
    }
  }
  async connect(input) {
    const target = searchTarget(input)
    return this.run(async (active) => {
      if (
        !this.open ||
        this.target.portal !== target.portal ||
        this.target.version !== target.version
      ) {
        await this.dispose()
        assertInput(active(), interrupted)
        const browser = await this.launch()
        // close() can cancel while the browser process is still starting.
        if (!active()) {
          await browser.close().catch(() => {})
          throw new InputError(interrupted)
        }
        this.browser = browser
        const page = await browser.newPage({
          viewport: null,
          acceptDownloads: false,
          serviceWorkers: 'block',
        })
        assertInput(active(), interrupted)
        this.page = page
        page.once('close', () => {
          if (page === this.page) void this.dispose()
        })
      }
      const page = this.page
      if (this.target?.url !== target.url) {
        await page.goto(target.url, { waitUntil: 'domcontentloaded', timeout: 20000 })
        assertInput(active() && this.page === page && !page.isClosed(), closed)
        this.target = target
      }
      await page.bringToFront()
      assertInput(this.open && this.page === page, closed)
    }, true)
  }
  async sync({ portal, version }) {
    return this.run(async (active) => {
      assertInput(this.open, closed)
      const { target, page } = this
      assertInput(target.portal === portal && target.version === version, interrupted)
      const href = page.url()
      checkList(href, target)
      const data = await page.evaluate(portal === '51job' ? read51Page : readZhaopinCards)
      assertInput(active() && this.open && this.page === page && page.url() === href, interrupted)
      assertInput(!data?.paused, notList)
      assertInput(!data?.tooLarge, '当前页内容过大，已停止同步。请在原站查看。')
      let jobs
      if (portal === '51job') {
        const unique = new Map()
        for (const card of data?.cards || []) {
          const job = parse51Card(card, target.city)
          if (job) unique.set(job.id, job)
        }
        jobs = [...unique.values()]
      } else {
        const result = parseZhaopinPage(data?.html, target.city)
        assertInput(!result.sources[0]?.paused, notList)
        jobs = result.jobs
      }
      assertInput(jobs.length, '没有可同步的职位，请核对城市并等待职位列表加载完成。')
      return { jobs }
    })
  }
}

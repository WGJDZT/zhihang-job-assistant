import { chromium } from 'playwright-core'
import { inspectPage, inspectDetail } from './boss-guard.mjs'
import { sendApprovedResume } from './boss-attachment.mjs'
import { nextVisibleJobs, readVisibleJobs, searchVisibleJobs } from './boss-search.mjs'

export class Pause extends Error {
  constructor(reason, message) {
    super(message)
    this.reason = reason
  }
}

const loginURL = 'https://www.zhipin.com/web/user/'
const delay = (ms) => new Promise((r) => setTimeout(r, ms))
const platform = (url) => /^https:\/\/(?:www|login)\.zhipin\.com\//.test(url)
const detailUrl = (job) => {
  const id = job.id.slice(5)
  if (
    job.source !== 'BOSS 直聘' ||
    !/^[\w~-]{6,100}$/.test(id) ||
    job.url !== 'https://www.zhipin.com/job_detail/' + id + '.html'
  ) {
    throw new Pause('review', '职位链接和岗位编号不符，请核对后重新添加。')
  }
  return job.url
}

async function launchChrome() {
  // Dedicated, temporary browser. No access to the user's regular profiles.
  for (const channel of ['chrome', 'msedge']) {
    try {
      return await chromium.launch({ channel, headless: false, timeout: 16000 })
    } catch {}
  }
  throw new Pause('browser', '无法启动 Chrome 或 Edge。请确认已安装浏览器，然后重新连接。')
}

export class BossWindow {
  constructor(launch = launchChrome) {
    this.launch = launch
    this.browser = null
    this.page = null
    this.interrupt = () => {}
  }
  get open() {
    return !!this.browser?.isConnected() && !!this.page && !this.page.isClosed()
  }
  async connect() {
    if (this.open) {
      await this.page.bringToFront()
      return
    }
    await this.close()
    this.browser = await this.launch()
    this.context = await this.browser.newContext({ viewport: null, acceptDownloads: false })
    this.context.setDefaultTimeout(4500)
    this.page = await this.context.newPage()
    this.page.on('dialog', async (d) => {
      await d.dismiss().catch(() => {})
    })
    await this.page.goto(loginURL, { waitUntil: 'domcontentloaded', timeout: 30000 })
  }
  async close() {
    const b = this.browser
    this.browser = null
    this.page = null
    if (b) await b.close().catch(() => {})
  }
  async focus() {
    if (this.open) await this.page.bringToFront()
  }
  async inspect(page = this.page) {
    if (!this.open || page.isClosed())
      throw new Pause('disconnected', '专用浏览器已关闭，请重新连接。')
    this.interrupt()
    let status = await inspectPage(page)
    // A new SPA document can have an empty body before the header is rendered.
    for (
      let i = 0;
      i < 8 && status.state === 'unknown' && platform(page.url()) && !page.isClosed();
      i++
    ) {
      this.interrupt()
      await delay(250)
      status = await inspectPage(page)
    }
    this.interrupt()
    return status
  }
  guard = async (page = this.page) => {
    const info = await this.inspect(page)
    if (info.state !== 'ready') throw new Pause(info.state, info.note)
    if (!platform(page.url())) throw new Pause('unknown', '当前页面不是 BOSS 直聘，已停止操作。')
    return info
  }
  async authenticated() {
    const info = await this.guard()
    if (!info.loggedIn) throw new Pause('login', '请在专用浏览器中登录求职者账号，然后继续。')
  }
  async search(item, previousIds) {
    await this.authenticated()
    const opts = { ...item, guard: this.guard, previousIds }
    const jobs = previousIds
      ? await nextVisibleJobs(this.page, { ...opts, guard: () => this.authenticated() })
      : item.sync
        ? await readVisibleJobs(this.page, opts)
        : await searchVisibleJobs(this.page, opts)
    await this.authenticated()
    return jobs
  }
  async detail(job) {
    await this.authenticated()
    await this.page.goto(detailUrl(job), { waitUntil: 'domcontentloaded', timeout: 24000 })
    let info
    for (let i = 0; i < 14; i++) {
      await this.guard()
      info = await inspectDetail(this.page, job)
      if (info.state !== 'unknown') return info
      await delay(400)
    }
    await this.authenticated()
    throw new Pause('review', info?.note || '职位或公司无法核实，请在原站检查。')
  }
  async followClick(button, job, expected, commit) {
    // Recheck after the last navigation and immediately before the only click.
    await button.click({ trial: true, timeout: 3500 })
    await this.authenticated()
    const fresh = await inspectDetail(this.page, job)
    if (fresh.state !== expected || !fresh.button)
      throw new Pause('review', '职位状态已变化，已暂停，请重新核实。')
    const previous = this.page
    const before = new Set(this.context.pages())
    this.interrupt()
    commit?.()
    await fresh.button.click({ timeout: 4000 })
    for (let i = 0; i < 19; i++) {
      await delay(350)
      const popups = this.context.pages().filter((p) => !before.has(p) && !p.isClosed())
      if (popups.length > 1) throw new Pause('review', '打开了多个窗口，无法确认当前会话。')
      if (popups.length) {
        if (popups[0].url() === 'about:blank') continue
        this.page = popups[0]
      }
      const page = this.page
      await this.guard(page)
      if (page !== previous && !previous.isClosed()) await this.guard(previous)
      if (expected === 'new') {
        const notice = page
          .getByText(
            /^(?:沟通成功|打招呼成功|已成功打招呼|已打招呼|招呼已发送|已成功发起沟通)(?:[，,！!。].*)?$/,
          )
          .first()
        if (await notice.isVisible()) return true
        const checked = await inspectDetail(page, job)
        if (checked.state === 'existing') return true
      } else {
        if (
          /\/web\/geek\/chat(?:[/?#]|$)/.test(page.url()) ||
          (await page
            .locator('.chat-conversation:visible, .chat-content:visible, .chat-wrap:visible')
            .count())
        )
          return true
      }
    }
    return false
  }
  async greet(job, beforeSend) {
    const info = await this.detail(job)
    if (info.state === 'closed')
      return { status: 'closed', note: '招聘页面显示职位已关闭，未发起沟通。' }
    if (info.state === 'existing')
      return { status: 'existing', note: '原站显示已沟通，本次未重复打招呼。' }
    if (info.state !== 'new' || !info.button)
      throw new Pause('review', '未能确定该岗位可发起沟通。')
    const confirmed = await this.followClick(info.button, job, 'new', beforeSend)
    if (!confirmed)
      throw new Pause('review', '已点击立即沟通，未能确认站内结果。请在 BOSS 核实，不会自动重发。')
    return { status: 'greeted', note: '已在 BOSS 直聘发起沟通，尚未发送附件。' }
  }
  async attach(job, filename, beforeSend, current = false) {
    if (!current) {
      const detail = await this.detail(job)
      if (detail.state === 'closed') return { status: 'closed', note: '职位已关闭，未发送附件。' }
      if (detail.state !== 'existing' || !detail.button)
        throw new Pause('review', '没有找到该职位的已有沟通，不会再次打招呼。')
      if (!(await this.followClick(detail.button, job, 'existing')))
        throw new Pause('review', '无法进入该职位的已有会话，请手动打开后核对。')
    }
    await this.guard()
    return sendApprovedResume(this.page, {
      job,
      filename,
      guard: this.guard,
      beforeSend: async () => {
        await this.guard()
        this.interrupt()
        beforeSend()
      },
    })
  }
}

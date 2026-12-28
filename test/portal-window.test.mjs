import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { PortalWindow } from '../server/portal-window.mjs'
import { InputError } from '../server/resume.mjs'

const target = { portal: 'zhaopin', city: '广州', keyword: 'C++', version: 'demo' }
const reject = (promise, regex) =>
  assert.rejects(promise, (error) => error instanceof InputError && regex.test(error.message))

test('专用窗口只接受有效的城市和职位词，不接收任意网址或个人信息', async () => {
  let started = false
  const window = new PortalWindow(() => {
    started = true
  })
  for (const change of [
    { portal: 'constructor' },
    { portal: '51job', city: '' },
    { city: '未知' },
    { keyword: 'https://example.org' },
    { keyword: 'test@example.org' },
    { version: '' },
  ])
    await reject(window.connect({ ...target, ...change }), /城市|简历|智联/)
  assert.equal(started, false)
  assert.equal(window.status(), null)
  await reject(window.sync(target), /关闭/)
})

test('切换简历或关闭窗口，作废仍在启动的浏览器并阻止并发同步', async () => {
  const pending = Promise.withResolvers()
  const launched = Promise.withResolvers()
  let closed = 0
  const window = new PortalWindow(() => {
    launched.resolve()
    return pending.promise
  })
  const task = window.connect(target)
  await launched.promise
  await reject(window.sync(target), /上一次/)
  await reject(window.connect(target), /上一次/)
  await window.close()
  pending.resolve({
    close: async () => {
      closed++
    },
  })
  await reject(task, /已切换/)
  assert.equal(closed, 1)
  assert.equal(window.open, false)
})

const zlCard = (index) =>
  '<div class="job-card"><a class="job-card__name" href="/jobdetail/CC000000000J' +
  String(index).padStart(11, '0') +
  '.htm">开发' +
  index +
  '</a><a class="job-card__company-name">示例科技</a>' +
  '<span class="job-card__location">广州</span>' +
  '<span class="job-card__salary"><svg></svg>99K</span>' +
  '<span class="job-card__skill-tag">C++</span>' +
  '<span class="job-card__skill-tag" style="opacity:0">不可见标签</span></div>'
const jlList =
  '<div class="job-list-panel">' +
  Array.from({ length: 22 }, (_, i) => zlCard(i)).join('') +
  '<div hidden>' +
  zlCard(22) +
  '</div><div style="filter:blur(4px)">' +
  zlCard(24) +
  '</div>' +
  '</div>' +
  zlCard(23)
const job51 =
  '<div class="joblist-item"><div class="joblist-item-job" sensorsdata=\'{"jobId":"123456789"}\'>' +
  '<span class="jname">嵌入式工程师</span><span class="cname">示例科技</span>' +
  '<span class="area">广州</span><button onclick="document.title=1">申请</button></div></div>'

test('专用窗口只同步当前列表，保留同平台浏览器，拒绝验证页、串城和陈旧页面', async (t) => {
  let page
  let requests = 0
  let launches = 0
  const window = new PortalWindow(async () => {
    launches++
    const browser = await chromium.launch({
      channel: 'chrome',
      headless: true,
      args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
    })
    t.after(() => browser.close())
    const newPage = browser.newPage.bind(browser)
    t.mock.method(browser, 'newPage', async (settings) => {
      assert.equal(settings.acceptDownloads, false)
      page = await newPage({ ...settings, offline: true })
      await page.route('**/*', (route) => {
        const url = new URL(route.request().url())
        if (!['https://we.51job.com', 'https://www.zhaopin.com'].includes(url.origin))
          return route.abort()
        requests++
        return route.fulfill({
          contentType: 'text/html; charset=utf-8',
          body: url.host === 'we.51job.com' ? job51 + job51 : jlList,
        })
      })
      return page
    })
    return browser
  })
  t.after(() => window.close())
  await window.connect(target)
  assert.deepEqual(window.status(), { city: '广州', keyword: 'C++', portal: 'zhaopin' })
  assert.equal(page.url(), 'https://www.zhaopin.com/jobs/?jl=763&kw=C%2B%2B')
  await window.connect(target)
  assert.equal(requests, 1)
  await reject(window.sync({ ...target, version: 'stale' }), /已切换/)
  await reject(window.sync({ ...target, portal: '51job' }), /已切换/)
  const { jobs } = await window.sync(target)
  assert.equal(jobs.length, 20)
  assert.deepEqual([jobs.at(0).title, jobs.at(-1).title], ['开发2', '开发21'])
  assert.ok(jobs.every((j) => j.email === '' && j.source === '智联招聘'))
  assert.deepEqual(jobs[0].tags, ['C++'])
  assert.equal(jobs[0].salary, '未注明')
  for (const html of [
    '<div role="dialog">扫码登录</div>',
    '访问验证',
    '<div class="job-list-login-gate">登录查看更多</div>',
  ]) {
    await page.setContent(html + jlList)
    await reject(window.sync(target), /登录或验证/)
  }
  await page.setContent('<div>未识别页面</div>')
  await reject(window.sync(target), /没有可同步/)
  for (const url of ['/jobs/?jl=765', '/jobs/', '/jobdetail/CC000000000J00000000000.htm']) {
    await page.evaluate((url) => history.replaceState(null, '', url), url)
    await reject(window.sync(target), /职位搜索列表/)
  }
  await page.goto('about:blank')
  await reject(window.sync(target), /职位搜索列表/)
  assert.equal(requests, 1)
  await window.connect({ ...target, city: '深圳' })
  assert.equal(launches, 1)
  await reject(window.sync(target), /没有可同步/)
  await window.connect({ ...target, city: '' })
  assert.equal(window.status().city, '全国')
  assert.equal((await window.sync(target)).jobs.length, 20)
  const other = { ...target, portal: '51job' }
  const previous = page
  await window.connect(other)
  assert.equal(previous.isClosed(), true)
  assert.equal(launches, 2)
  assert.equal((await window.sync(other)).jobs.length, 1)
  assert.equal(await page.title(), '')
  await page.setContent(job51 + '<div role="dialog">安全验证</div>')
  await reject(window.sync(other), /登录或验证/)
  await page.close()
  assert.equal(window.status(), null)
  await window.connect(other)
  assert.equal(launches, 3)
  const response = Promise.withResolvers()
  const begun = Promise.withResolvers()
  t.mock.method(page, 'evaluate', () => {
    begun.resolve()
    return response.promise
  })
  const pending = window.sync(other)
  await begun.promise
  await window.close()
  response.resolve({ cards: [] })
  await reject(pending, /已切换/)
  assert.equal(window.open, false)
})

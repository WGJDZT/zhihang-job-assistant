import assert from 'node:assert/strict'
import test from 'node:test'
import { chromium } from 'playwright-core'
import { build } from 'vite'
import { importBossBatch } from '../server/import-boss.mjs'
import { matchJob } from '../server/match.mjs'

test('BOSS 网页先搜岗，扫码重试保留勾选，登录成功仍需确认沟通', async (t) => {
  const origin = 'http://127.0.0.1:4319'
  const built = await build({
    configFile: false,
    envFile: false,
    publicDir: false,
    logLevel: 'silent',
    build: { write: false },
  })
  const assets = new Map(
    (Array.isArray(built) ? built[0] : built).output.map((item) => [
      '/' + item.fileName,
      item.code ?? item.source,
    ]),
  )
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
  })
  t.after(() => browser.close())
  const page = await browser.newPage({ offline: true, serviceWorkers: 'block' })
  page.setDefaultTimeout(9000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const jobs = Array.from({ length: 5 }, (_, i) => ({
    id: 'boss-guest_' + i,
    title: '嵌入式工程师 ' + i,
    company: '示例公司' + i,
    source: 'BOSS 直聘',
    city: '广州',
    salary: '12-18K',
    experience: '1-3年',
    education: '本科',
    score: 95 - i,
    matched: ['STM32'],
  }))
  const profile = { role: '嵌入式工程师', skills: ['STM32'], keywords: ['嵌入式'] }
  const resume = { filename: '样例.txt', version: 'demo', profile, bossKeywords: profile.keywords }
  const pilot = {
    phase: 'offline',
    note: '在本机搜索公开岗位',
    connected: false,
    loggedIn: false,
    revision: 0,
    ids: jobs.map((j) => j.id),
    watchIds: [],
  }
  const guest = { phase: 'idle', operation: '', reason: '', locked: false, searched: true }
  const actions = []
  const batches = []
  const windowActions = []
  const oneTime = '7'.repeat(32)
  let launched = false
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    const path = url.pathname === '/' ? '/index.html' : url.pathname
    if (assets.has(path)) {
      const type = path.endsWith('.js')
        ? 'text/javascript'
        : path.endsWith('.css')
          ? 'text/css'
          : 'text/html'
      return route.fulfill({ body: assets.get(path), contentType: type + '; charset=utf-8' })
    }
    const json = (value) => route.fulfill({ json: value })
    if (path === '/companies/sources.json') return json({})
    if (path === '/api/quick-search') {
      const start = !launched && route.request().postDataJSON().id === oneTime
      if (start) launched = true
      return json({ start })
    }
    if (path === '/api/boss/browser') {
      const data = route.request().postDataJSON()
      windowActions.push(data)
      if (data.action === 'start')
        return json({
          pilot,
          run: 'webview',
          plan: [
            {
              url: 'https://www.zhipin.com/web/geek/jobs?city=101280100&query=test',
              city: '广州',
              keyword: '嵌入式',
            },
          ],
          maxPages: 1,
        })
      if (data.op === 'open') return json({ state: 'opened' })
      if (data.op === 'read') return json({ state: 'verify' })
      if (data.action === 'finish') return json({ pilot })
      return route.abort()
    }
    if (path === '/api/state' || path === '/api/resume')
      return json({ jobs, resume, records: [], pins: [], pilot })
    if (path === '/api/search') return json({ jobs, sources: [] })
    if (path === '/api/boss/status') return json(pilot)
    if (path === '/api/boss/import') {
      const input = route.request().postDataJSON()
      batches.push(input)
      const entries = importBossBatch(input.items)
      const ranked = entries.map((job) => ({ ...job, ...matchJob(profile, job) }))
      const ids = entries.map((job) => job.id)
      Object.assign(pilot, guest, { ids, imported: true, newIds: ids, note: '已导入' })
      return json({ pilot, jobs: [...jobs, ...ranked] })
    }
    if (path !== '/api/boss/control') return route.abort()
    const request = route.request().postDataJSON()
    actions.push(request)
    const paused = { phase: 'paused', connected: true, locked: true }
    if (request.action === 'search')
      Object.assign(pilot, paused, {
        operation: 'search',
        reason: 'login',
        note: '需登录才能继续搜索',
      })
    if (request.action === 'stop') Object.assign(pilot, guest)
    if (request.action === 'login')
      Object.assign(pilot, paused, { operation: 'login', reason: 'blank', note: '页面为空' })
    if (request.action === 'resume') Object.assign(pilot, guest, { loggedIn: true, note: '已登录' })
    return json(pilot)
  })
  async function checkWidth(selector) {
    for (const width of [320, 390, 744, 1060, 1336]) {
      await page.setViewportSize({ width, height: 850 })
      const fits = await page
        .locator(selector)
        .evaluate(
          (el) =>
            el.scrollWidth <= el.clientWidth + 1 &&
            document.documentElement.scrollWidth <= innerWidth,
        )
      assert.ok(fits, selector + ' 溢出 ' + width)
    }
  }
  const button = (name) => page.getByRole('button', { name, exact: true })
  await page.goto(origin)
  await checkWidth('.pilot')
  assert.deepEqual(actions, [])
  await button('一键搜岗').click()
  await button('扫码继续搜索').waitFor()
  assert.deepEqual(actions[0].keywords, profile.keywords)
  await button('停止').click()
  await button('重新搜岗').waitFor()
  await page.locator('footer input').check()
  await page.getByRole('button', { name: '一键打招呼' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: '扫码登录' }).click()
  const retry = dialog.getByRole('button', { name: '重试打开' })
  await retry.waitFor()
  await checkWidth('dialog')
  await retry.click()
  await dialog.locator('.batch-footer label input').waitFor()
  assert.equal(await dialog.locator('.target-line').count(), jobs.length)
  assert.equal(await dialog.locator('.batch-footer label input').isChecked(), false)
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('.picked').count(), jobs.length)
  assert.deepEqual(
    actions.map((a) => a.action),
    ['search', 'stop', 'login', 'resume'],
  )
  assert.deepEqual(actions[2], { version: resume.version, action: 'login' })

  await button('粘贴整页').click()
  const paste = page.getByLabel('粘贴 BOSS 职位列表')
  await paste.evaluate((el) => {
    const data = new DataTransfer()
    data.setData(
      'text/html',
      '<header>private@example.org</header><ul>' +
        ['001', '002']
          .map(
            (id) =>
              '<li class="job-card-wrap"><a class="job-name" href="https://www.zhipin.com/job_detail/paste_' +
              id +
              '.html?track=discard">嵌入式工程师</a><span class="job-salary">12-18K</span>' +
              '<span class="company-name">示例科技' +
              id +
              '</span><span class="job-area">广州·天河区</span>' +
              '<ul class="tag-list"><li>本科</li><li>STM32</li></ul></li>',
          )
          .join('') +
        '<li class="job-card-wrap"><span class="job-name">嵌入式工程师</span><span>15-20K</span>' +
        '<span class="company-name">无链接示例科技</span><span>本科</span><span>STM32</span></li>' +
        '</ul>',
    )
    el.dispatchEvent(
      new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }),
    )
  })
  const picks = dialog.getByRole('checkbox', { name: /^导入 / })
  await picks.last().waitFor()
  assert.equal(await picks.count(), 3)
  await checkWidth('dialog')
  await picks.nth(1).uncheck()
  assert.deepEqual(batches, [])
  await button('确认导入并评分').click()
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(batches[0].items.length, 2)
  assert.doesNotMatch(JSON.stringify(batches), /private@|track=discard/)
  assert.equal(await page.locator('.grid.row').count(), 2)
  const reference = page.locator('.grid.row').filter({ hasText: '无链接示例科技' })
  assert.match(await reference.innerText(), /仅供查看/)
  assert.ok(await reference.locator('input').isDisabled())
  await page.locator('footer input').check()
  assert.equal(await page.locator('.grid.row.picked').count(), 1)
  await reference.locator('.job-title').click()
  assert.equal(await dialog.getByRole('button', { name: 'BOSS 打招呼' }).count(), 0)
  await page.keyboard.press('Escape')
  assert.equal(actions.length, 4)

  Object.assign(pilot, { connected: false, loggedIn: false, phase: 'offline' })
  await page.reload()
  await button('更换简历').click()
  const searched = page.waitForResponse(origin + '/api/boss/control')
  await page.locator('dialog input[type=file]').setInputFiles({
    name: resume.filename,
    mimeType: 'text/plain',
    buffer: Buffer.from('求职意向 嵌入式工程师'),
  })
  await searched
  assert.equal(actions.length, 5)
  assert.equal(actions.at(-1).action, 'search')
  Object.assign(pilot, guest, {
    phase: 'offline',
    builtIn: true,
    loggedIn: false,
    connected: false,
  })
  await page.goto(origin + '/?test=quick#search=' + oneTime)
  await button('继续任务').waitFor()
  assert.equal(new URL(page.url()).hash, '')
  assert.deepEqual(
    windowActions.map((r) => r.op || r.action),
    ['start', 'open', 'read'],
  )
  assert.equal(windowActions[0].builtIn, true)
  assert.deepEqual(windowActions[0].keywords, profile.keywords)
  assert.ok(await page.getByLabel('岗位学历').isVisible())
  await button('停止').first().click()
  await button('一键搜岗').waitFor()
  assert.equal(windowActions.at(-1).action, 'finish')
  assert.equal(windowActions.at(-1).stopped, true)
  await page.reload()
  await button('一键搜岗').waitFor()
  await page.goto(origin + '/?test=used#search=' + oneTime)
  await button('一键搜岗').waitFor()
  assert.equal(windowActions.length, 4)
  assert.equal(actions.length, 5)
  assert.deepEqual(errors, [])
})

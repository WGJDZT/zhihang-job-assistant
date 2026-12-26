import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { build } from 'vite'

// Exercise the actual application with all requests fulfilled in memory.
// No personal profile, running service, recruitment account or email is used.
test('网页验收：筛选、刷新、核对重复公司、选择范围、记录导出和窄屏操作', async (t) => {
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
  const page = await browser.newPage({
    offline: true,
    serviceWorkers: 'block',
    viewport: { width: 1360, height: 900 },
  })
  page.setDefaultTimeout(9000)
  const jobs = [
    ['研发岗位甲', '示例甲', '15-18K', 95],
    ['研发岗位乙', '示例甲', '18-22K', 85],
    ['测试岗位丙', '示例乙', '300元/天', 80],
    ['产品岗位丁', '示例丙', '12-20K', 68],
  ].map(([title, company, salary, score], i) => ({
    title,
    company,
    salary,
    score,
    id: 'boss-demo_00' + i,
    city: '广州',
    experience: '1-3年',
    education: '本科',
    matched: ['SQL'],
    reasons: [],
    breakdown: [],
    blockers: i === 3 ? ['需硕士学历'] : [],
    cautions: i === 1 ? ['经验年限待核实'] : [],
    source: 'BOSS 直聘',
  }))
  const profile = { role: '测试工程师', skills: ['SQL'], keywords: ['测试'] }
  const resume = { filename: '样例.txt', version: 'demo', profile }
  const mailJob = {
    ...jobs[0],
    id: 'mail-test',
    company: '邮件示例',
    source: '示例邮箱',
    email: 'jobs@example.org',
  }
  let removed = false
  let searches = 0
  const updates = []
  const records = [
    { ...jobs[2], id: 'prior', status: 'waiting', filename: resume.filename, at: Date.now() },
    { ...mailJob, status: 'failed', needsReview: true, reviewId: 'test-attempt', at: Date.now() },
  ]
  const pilot = {
    phase: 'idle',
    note: '搜索完成',
    connected: true,
    loggedIn: true,
    revision: 1,
    ids: jobs.map((j) => j.id),
    newIds: [jobs[0].id],
    watchIds: [],
    searched: true,
  }
  const errors = [],
    actions = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/*', async (r) => {
    const u = new URL(r.request().url())
    if (u.origin !== origin) return r.abort()
    const p = u.pathname === '/' ? '/index.html' : u.pathname
    if (assets.has(p))
      return r.fulfill({
        body: assets.get(p),
        contentType: p.endsWith('.html')
          ? 'text/html; charset=utf-8'
          : p.endsWith('.js')
            ? 'text/javascript; charset=utf-8'
            : 'text/css',
      })
    if (p === '/companies/sources.json') return r.fulfill({ json: {} })
    if (p === '/api/state')
      return r.fulfill({
        json: {
          resume: removed ? null : resume,
          records,
          jobs: removed ? [] : [...jobs, mailJob],
          pins: [jobs[0].id],
          pilot,
        },
      })
    if (p === '/api/search') {
      searches++
      return r.fulfill({ json: { jobs: [...jobs, mailJob], sources: [{ count: jobs.length }] } })
    }
    if (p === '/api/apply') {
      updates.push(r.request().postDataJSON())
      return r.fulfill({ json: { ...mailJob, status: 'sent' } })
    }
    if (p === '/api/boss/status') return r.fulfill({ json: pilot })
    if (p === '/api/boss/control') {
      actions.push(r.request().postDataJSON())
      return r.fulfill({ json: pilot })
    }
    return r.abort()
  })
  const click = (name) => page.getByRole('button', { name }).first().click()
  const rows = page.locator('.grid.row')
  await page.goto(origin)
  await rows.first().waitFor()
  assert.equal(await rows.count(), 4)
  await page.getByLabel('隐藏门槛不符').check()
  assert.equal(await rows.count(), 3)
  const summary = page.locator('.jl-summary')
  assert.match(await summary.innerText(), /门槛不符 1 个/)
  await page.getByLabel('BOSS 最低匹配分').selectOption('90')
  assert.match(await summary.innerText(), /已隐藏 3 个/)
  assert.match(await summary.innerText(), /低于 90 分 2 个/)
  await click('最低分改为不限')
  assert.equal(await rows.count(), 3)
  assert.equal(await page.getByLabel('隐藏门槛不符').isChecked(), true)
  await page.getByLabel('BOSS 最低匹配分').selectOption('40')
  await click('研发岗位乙')
  assert.match(await page.locator('dialog').innerText(), /经验年限待核实/)
  await page.keyboard.press('Escape')
  await page.getByLabel('隐藏门槛不符').uncheck()
  await click('产品岗位丁')
  assert.match(await page.locator('dialog').innerText(), /需硕士学历/)
  await page.keyboard.press('Escape')
  await page.getByLabel('仅看新增', { exact: false }).check()
  assert.equal(await rows.count(), 1)
  await page.getByLabel('仅看新增', { exact: false }).uncheck()
  await page.getByLabel('月薪起点').selectOption('15')
  assert.equal(await rows.count(), 2)
  await page.reload()
  await rows.first().waitFor()
  assert.equal(await rows.count(), 2)
  await click('重置')
  await page.getByLabel('排序', { exact: true }).selectOption('salary')
  assert.match(await rows.first().innerText(), /研发岗位乙/)
  await page.getByLabel('按当前排序批量勾选').selectOption('3')
  assert.deepEqual(await page.locator('.picked .job-title').allTextContents(), [
    '研发岗位乙',
    '研发岗位甲',
    '产品岗位丁',
  ])
  await click('更多筛选')
  await page.getByRole('dialog').getByRole('textbox').fill('示例丙')
  await click('应用筛选')
  assert.equal(await rows.count(), 3)
  await click('重置')
  await page.locator('footer input').check()
  await click('一键打招呼')
  await click('移除门槛不符')
  assert.equal(await page.locator('dialog .target-line').count(), 3)
  await click('撤销上一步')
  await click('每家公司保留最高分')
  await click('排除有记录的公司')
  const count = () => page.locator('dialog .target-line').count()
  assert.equal(await count(), 2)
  await click('撤销上一步')
  assert.equal(await count(), 3)
  await click('排除有记录的公司')
  assert.deepEqual(actions, [])
  await page.locator('dialog .checkline input').first().uncheck()
  await click('确认打招呼')
  await page.locator('dialog').waitFor({ state: 'hidden' })
  assert.deepEqual(
    actions.map((a) => [a.action, a.ids, a.watch]),
    [['greet', [jobs[0].id, jobs[3].id], false]],
  )
  await click('投递记录')
  await page.getByLabel('搜索投递记录').fill('示例乙 广州')
  await click('沟通中')
  const download = page.waitForEvent('download')
  await click('导出 CSV')
  const csv = await readFile(await (await download).path(), 'utf8')
  assert.match(csv, /测试岗位丙/)
  assert.doesNotMatch(csv, /样例\.txt/)
  await click('我的收藏')
  const before = searches
  await page.getByLabel('搜索岗位或公司').fill('研发')
  await page.getByLabel('搜索岗位或公司').press('Enter')
  assert.equal(await rows.count(), 1)
  assert.equal(searches, before)
  assert.equal(actions.length, 1)
  await click('岗位推荐')
  await click('搜索设置')
  await page.getByLabel('自定义职位词').fill('性能测试、自动化测试，性能测试')
  await click('保存设置')
  await page.reload()
  const submitted = page.waitForResponse(origin + '/api/boss/control')
  await click('重新搜岗')
  await submitted
  assert.deepEqual(actions.at(-1).customKeywords, ['性能测试', '自动化测试'])
  assert.deepEqual(actions.at(-1).keywords, ['测试'])
  await page.locator('footer input').check()
  for (const width of [320, 390, 768, 1050, 1280]) {
    await page.setViewportSize({ width, height: 820 })
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      'overflow ' + width,
    )
  }
  await page.setViewportSize({ width: 1200, height: 870 })
  await click('邮箱直投')
  assert.ok(await rows.first().getByRole('checkbox').isDisabled())
  await click('投递记录')
  await click('核对发件')
  await page.getByLabel('已核实未发出，允许重试').check()
  assert.ok(await page.getByRole('button', { name: '已发出，仅更新记录' }).isDisabled())
  assert.equal(updates.length, 0)
  removed = true
  await page.reload()
  await click('投递记录')
  await click('核对发件')
  assert.equal(await page.getByLabel('已核实未发出，允许重试').count(), 0)
  await click('已发出，仅更新记录')
  await page.locator('dialog .done').waitFor()
  assert.deepEqual(updates, [
    {
      id: mailJob.id,
      recipient: mailJob.email,
      reviewId: 'test-attempt',
      confirm: 'mail-already-sent',
    },
  ])
  assert.deepEqual(errors, [])
})

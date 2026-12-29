import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { build } from 'vite'

// Exercise the actual application with all requests fulfilled in memory.
// No personal profile, running service, recruitment account or email is used.
test('网页验收：换简历、方向筛选、核对重复公司、原站申请、选择范围、记录导出和窄屏操作', async (t) => {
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
    directionMatch: true,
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
  const portalJobs = [
    {
      ...jobs[0],
      id: '51job-123456789',
      source: '前程无忧',
      title: '自动化测试工程师',
      company: '示例丁',
      url: 'https://jobs.51job.com/guangzhou/123456789.html',
    },
    {
      ...jobs[0],
      id: 'zl-CC000000001J00000000001',
      source: '智联招聘',
      title: '软件测试工程师',
      company: '示例戊',
      url: 'https://www.zhaopin.com/jobdetail/CC000000001J00000000001.htm',
    },
  ]
  let searches = 0
  const portalQueries = []
  const windowActions = []
  let simulatePages = false
  let finishSecondPage
  const holdPage = new Promise((resolve) => {
    finishSecondPage = resolve
  })
  const followingJob = {
    ...portalJobs[0],
    title: '第二页测试职位',
    id: '51job-222222222',
    score: 88,
  }
  const syncedJob = { ...followingJob, title: '同步测试职位', id: '51job-333333333', score: 84 }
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
  const state = {
    resume,
    records,
    jobs: [...jobs, mailJob, ...portalJobs],
    pins: [jobs[0].id],
    pilot,
  }
  const embedded = {
    filename: '嵌入式示例.txt',
    roleOptions: ['嵌入式工程师', '数据分析师'],
    educationOptions: ['高中', '大专', '本科', '硕士', '博士'],
    version: 'embedded-demo',
    profile: {
      role: '嵌入式工程师',
      skills: ['STM32', 'RTOS'],
      keywords: ['嵌入式', '单片机'],
      detectedEducation: '硕士',
      education: '硕士',
      educationSource: '教育经历',
      graduated: false,
    },
    bossKeywords: ['嵌入式', '单片机', '固件开发'],
  }
  const firmware = {
    ...jobs[1],
    id: 'boss-firmware',
    title: '嵌入式固件工程师',
    matched: ['STM32'],
    score: 83,
    directionMatch: true,
  }
  const web = { ...firmware, id: 'web-mcu', title: '单片机开发', source: '示例官网', score: 72 }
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
    if (p === '/api/state') return r.fulfill({ json: state })
    if (p === '/api/resume/direction') {
      const { version, selectedRole, selectedEducation } = r.request().postDataJSON()
      assert.equal(version, state.resume.version)
      assert.equal(selectedEducation, '本科')
      if (!selectedRole) {
        state.resume = {
          ...embedded,
          version: 'degree-demo',
          profile: {
            ...embedded.profile,
            selectedEducation,
            education: selectedEducation,
            educationSource: '手动指定',
            graduated: null,
          },
        }
        return r.fulfill({ json: state })
      }
      assert.equal(version, 'degree-demo')
      assert.equal(selectedRole, '数据分析师')
      state.resume = {
        ...embedded,
        version: 'manual-demo',
        profile: {
          ...state.resume.profile,
          role: selectedRole,
          roleSource: '手动指定',
          keywords: ['数据分析'],
        },
        bossKeywords: ['数据分析', '经营分析'],
      }
      return r.fulfill({ json: state })
    }
    if (p === '/api/resume') {
      // Keep a higher-scoring old job in both the saved library and the new BOSS page.
      state.resume = embedded
      state.jobs = [{ ...jobs[0], directionMatch: false }, firmware, web]
      state.pilot = { ...pilot, ids: [jobs[0].id, firmware.id], newIds: [firmware.id] }
      return r.fulfill({ json: state })
    }
    if (p === '/api/search') {
      searches++
      const request = r.request().postDataJSON()
      portalQueries.push(request)
      if (simulatePages) {
        const second = request.page === 2
        if (second) await holdPage
        const job = second ? followingJob : portalJobs[0]
        const source = {
          portal: '51job',
          target: '51job@广州',
          name: '前程无忧（广州）',
          city: '广州',
          keyword: '测试',
          count: 1,
          ids: [job.id],
          hasMore: true,
          searchUrl: 'https://example.org/51job',
        }
        return r.fulfill({
          json: {
            jobs: second ? [job] : state.jobs,
            partial: second,
            newIds: second ? [job.id] : [],
            updated: 1,
            sources: [source],
          },
        })
      }
      const sources = ['51job', 'zhaopin'].map((portal, i) => ({
        portal,
        name: portalJobs[i].source,
        count: 1,
        city: '广州',
        keyword: request.query || state.resume.profile.keywords[0],
        searchUrl: 'https://example.org/' + portal,
        ...(i && request.retryPortal !== portal && { error: '需验证', paused: true }),
      }))
      return r.fulfill({ json: { jobs: state.jobs, sources } })
    }
    if (p === '/api/portal/window') {
      const action = r.request().postDataJSON()
      windowActions.push(action)
      const portalWindow =
        action.action === 'close' ? null : { portal: '51job', city: '广州', keyword: '测试' }
      return r.fulfill({
        json: {
          portalWindow,
          ...(action.action === 'sync' && {
            jobs: [syncedJob],
            partial: true,
            newIds: [syncedJob.id],
          }),
        },
      })
    }
    if (p === '/api/apply') {
      updates.push(r.request().postDataJSON())
      return r.fulfill({ json: { ...mailJob, status: 'sent' } })
    }
    if (p === '/api/boss/status') return r.fulfill({ json: state.pilot })
    if (p === '/api/boss/control') {
      actions.push(r.request().postDataJSON())
      return r.fulfill({ json: state.pilot })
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
  await page.setViewportSize({ width: 320, height: 820 })
  const actionCount = actions.length
  for (const job of portalJobs) {
    await page.locator('.channels').getByRole('button', { name: job.source }).click()
    const info = page.locator('.portal-status')
    assert.ok(await info.getByRole('link').isVisible())
    if (job.source === '智联招聘') {
      const next = page.waitForResponse(origin + '/api/search')
      await info.getByRole('button', { name: '重新尝试' }).click()
      await next
      assert.equal(portalQueries.at(-1).retryPortal, 'zhaopin')
    }
    await info.getByText(/广州 · 读取 1 个/).waitFor()
    assert.deepEqual(await rows.locator('.job-title').allTextContents(), [job.title])
    assert.equal(await page.locator('footer .num b').textContent(), '0')
    assert.equal(await rows.getByRole('checkbox').isChecked(), false)
    await rows.getByRole('checkbox').check()
    assert.ok(await page.locator('footer input').isChecked())
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      job.source + ' 窄屏溢出',
    )
    await page.locator('footer').getByRole('button', { name: '查看申请清单' }).click()
    const target = page.locator('dialog .target-line')
    assert.equal(await target.locator('strong').textContent(), job.title)
    assert.equal(await target.getByRole('link').getAttribute('href'), job.url)
    await page.keyboard.press('Escape')
    assert.equal(updates.length, 0)
    assert.equal(actions.length, actionCount)
  }
  await page.setViewportSize({ width: 1200, height: 870 })
  await page.locator('.channels').getByRole('button', { name: '前程无忧' }).click()
  const portalPanel = page.locator('.portal-status')
  await page.getByLabel('前程无忧每词每城页数').selectOption('4')
  simulatePages = true
  const requestsBefore = searches
  const second = page.waitForRequest(
    (r) => r.url() === origin + '/api/search' && r.postDataJSON().page === 2,
  )
  await page.getByTitle('刷新岗位').click()
  assert.deepEqual((await second).postDataJSON().targets, ['51job@广州'])
  await page.locator('footer input').check()
  await portalPanel.getByRole('button', { name: '停止搜索' }).click()
  finishSecondPage()
  await portalPanel.getByText(/已停止/).waitFor()
  assert.equal(searches, requestsBefore + 2)
  assert.equal(await rows.count(), 2)
  assert.equal(await page.locator('.picked').count(), 1)
  assert.ok(!(await page.locator('footer input').isChecked()))
  assert.match(await portalPanel.innerText(), /去重后 2 个 · 新增 1 个/)
  await page.getByRole('checkbox', { name: /仅看新增/ }).check()
  assert.deepEqual(await rows.locator('.job-title').allTextContents(), [followingJob.title])
  await page.getByRole('checkbox', { name: /仅看新增/ }).uncheck()
  await portalPanel.getByRole('button', { name: '打开专用窗口' }).click()
  await portalPanel.getByRole('button', { name: '同步当前页' }).click()
  await rows.getByText(syncedJob.title).waitFor()
  await portalPanel.getByRole('button', { name: '关闭窗口' }).click()
  await portalPanel.locator('.portal-session').waitFor({ state: 'hidden' })
  assert.deepEqual(
    windowActions.map((a) => a.action),
    ['open', 'sync', 'close'],
  )
  assert.equal(windowActions[0].keyword, '测试')
  assert.equal(windowActions[0].city, '广州')
  assert.equal(updates.length, 0)
  assert.equal(actions.length, actionCount)
  simulatePages = false
  await click('邮箱直投')
  assert.ok(await rows.first().getByRole('checkbox').isDisabled())
  await click('投递记录')
  await click('核对发件')
  await page.getByLabel('已核实未发出，允许重试').check()
  assert.ok(await page.getByRole('button', { name: '已发出，仅更新记录' }).isDisabled())
  assert.equal(updates.length, 0)
  await page.keyboard.press('Escape')
  await click('岗位推荐')
  const direction = page.getByRole('checkbox', { name: '只看简历方向' })
  assert.ok(await direction.isChecked())
  await direction.uncheck()
  await page.getByLabel('搜索岗位或公司').fill('研发')
  await page.getByLabel('排序', { exact: true }).selectOption('salary')
  await page.locator('footer input').check()
  await click('更换简历')
  const newSearch = page.waitForResponse(origin + '/api/boss/control')
  await page.locator('dialog input[type=file]').setInputFiles({
    name: embedded.filename,
    mimeType: 'text/plain',
    buffer: Buffer.from('求职意向 嵌入式工程师\nSTM32 RTOS'),
  })
  await newSearch
  await page.getByText(embedded.filename, { exact: true }).waitFor()
  assert.equal(actions.at(-1).action, 'search')
  assert.equal(actions.at(-1).version, embedded.version)
  assert.deepEqual(actions.at(-1).keywords, embedded.bossKeywords)
  assert.deepEqual(actions.at(-1).customKeywords, [])
  assert.ok(!actions.at(-1).query)
  assert.ok(await direction.isChecked())
  assert.equal(await page.getByLabel('搜索岗位或公司').inputValue(), '')
  assert.equal(await page.getByLabel('排序', { exact: true }).inputValue(), 'match')
  assert.equal(await page.locator('.picked').count(), 0)
  await page.locator('.channels').getByRole('button', { name: '前程无忧' }).click()
  const extended = page.waitForResponse(origin + '/api/search')
  await page.locator('.portal-terms').getByRole('button', { name: '单片机' }).click()
  await extended
  assert.equal(portalQueries.at(-1).query, '单片机')
  assert.equal(portalQueries.at(-1).version, embedded.version)
  assert.equal(await page.getByLabel('搜索岗位或公司').inputValue(), '')
  await click(/^全部(岗位|渠道)/)
  const titles = page.locator('.grid.row .job-title')
  assert.deepEqual(await titles.allTextContents(), [firmware.title, web.title])
  await page.locator('footer input').check()
  await click('一键投递')
  const batch = await page.getByRole('dialog').innerText()
  assert.ok(batch.includes(firmware.title) && batch.includes(web.title))
  assert.ok(!batch.includes(jobs[0].title))
  await page.keyboard.press('Escape')
  await direction.uncheck()
  assert.equal(await page.locator('.picked').count(), 0)
  assert.ok((await titles.allTextContents()).includes(jobs[0].title))
  await direction.check()
  await click('我的收藏')
  assert.deepEqual(await titles.allTextContents(), [jobs[0].title])
  await click('岗位推荐')
  const beforeEducation = [searches, actions.length]
  await page.locator('footer input').check()
  const degree = page.getByLabel('学历', { exact: true })
  const degreeButton = page.getByRole('button', { name: '核对学历' })
  assert.match(await degreeButton.innerText(), /硕士在读/)
  await degreeButton.click()
  assert.equal(await degree.inputValue(), '')
  assert.ok(await page.getByRole('button', { name: '更新推荐' }).isDisabled())
  await degree.selectOption('本科')
  for (const width of [320, 390, 768, 1200]) {
    await page.setViewportSize({ width, height: 830 })
    assert.ok(
      await page.locator('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      '学历弹窗溢出 ' + width,
    )
  }
  await click('更新推荐')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  assert.match(await degreeButton.innerText(), /本科/)
  assert.equal(await page.locator('.picked').count(), 0)
  assert.deepEqual([searches, actions.length], beforeEducation)
  await click(embedded.filename)
  assert.equal(await degree.inputValue(), '本科')
  assert.ok((await degree.locator('option').first().innerText()).includes('硕士'))
  await page.getByLabel('推荐方向', { exact: true }).selectOption('数据分析师')
  const updated = page.waitForResponse(origin + '/api/boss/control')
  await click('更新推荐')
  await updated
  assert.equal(actions.at(-1).version, 'manual-demo')
  assert.deepEqual(actions.at(-1).keywords, ['数据分析', '经营分析'])
  assert.equal(updates.length, 0)
  state.resume = null
  state.jobs = []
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

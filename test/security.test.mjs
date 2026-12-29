import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { deflateRawSync } from 'node:zlib'
import { createServer } from 'node:http'
import { once } from 'node:events'
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { chromium } from 'playwright-core'
import { readResume, InputError } from '../server/resume.mjs'
import { fetchLiveJobs } from '../server/live.mjs'
import { fetchMailJobs } from '../server/mailjobs.mjs'
import { sendApprovedResume } from '../server/boss-attachment.mjs'
import {
  atomicWritePrivate,
  isSafeRemoteHttpsUrl,
  safeEqual,
} from '../server/launch-service.mjs'
import { isAddress } from '../server/delivery.mjs'

function makeSpoofedZip(name, rawContent, spoofedOriginalSize) {
  const nameBuf = Buffer.from(name, 'utf8')
  const compressed = deflateRawSync(rawContent)
  const local = Buffer.alloc(30 + nameBuf.length)
  local.writeUInt32LE(0x04034b50, 0)
  local.writeUInt16LE(20, 4)
  local.writeUInt16LE(8, 8)
  local.writeUInt32LE(compressed.length, 18)
  local.writeUInt32LE(spoofedOriginalSize, 22)
  local.writeUInt16LE(nameBuf.length, 26)
  nameBuf.copy(local, 30)

  const cd = Buffer.alloc(46 + nameBuf.length)
  cd.writeUInt32LE(0x02014b50, 0)
  cd.writeUInt16LE(20, 4)
  cd.writeUInt16LE(20, 6)
  cd.writeUInt16LE(8, 10)
  cd.writeUInt32LE(compressed.length, 20)
  cd.writeUInt32LE(spoofedOriginalSize, 24)
  cd.writeUInt16LE(nameBuf.length, 28)
  cd.writeUInt32LE(0, 42)
  nameBuf.copy(cd, 46)

  const cdOffset = local.length + compressed.length
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(1, 8)
  eocd.writeUInt16LE(1, 10)
  eocd.writeUInt32LE(cd.length, 12)
  eocd.writeUInt32LE(cdOffset, 16)

  return Buffer.concat([local, compressed, cd, eocd])
}

function makeTempDir(t) {
  const base = realpathSync(tmpdir())
  const dir = mkdtempSync(join(base, 'zhihang-sec-'))
  t.after(async () => {
    const target = realpathSync(dir)
    if (dirname(target) === base && basename(target).startsWith('zhihang-sec-')) {
      await rm(target, { recursive: true, force: true, maxRetries: 7 })
    }
  })
  return dir
}

test('safeEqual 和 atomicWritePrivate 保护密钥比较与原子写入', (t) => {
  assert.equal(safeEqual('abc', 'abc'), true)
  assert.equal(safeEqual('abc', 'abd'), false)
  assert.equal(safeEqual('abc', 'abcd'), false)
  assert.equal(safeEqual('', ''), false)
  assert.equal(safeEqual(null, 'abc'), false)

  const dir = makeTempDir(t)
  const target = join(dir, 'secret.json')
  atomicWritePrivate(target, '{"ok":1}')
  assert.equal(readFileSync(target, 'utf8'), '{"ok":1}')
  atomicWritePrivate(target, '{"ok":2}')
  assert.equal(readFileSync(target, 'utf8'), '{"ok":2}')
  assert.deepEqual(readdirSync(dir), ['secret.json'])
})

test('DOCX 拒绝伪造 originalSize 的 ZIP 炸弹并剥离 BiDi 控制字符文件名', async () => {
  const bomb = Buffer.alloc(17 * 1024 * 1024, 0x41)
  const docx = makeSpoofedZip('word/document.xml', bomb, 100)
  assert.ok(docx.length < 100 * 1024)
  const start = Date.now()
  await assert.rejects(
    () => readResume('bomb.docx', docx),
    (e) => e instanceof InputError && e.message.includes('过大'),
  )
  assert.ok(Date.now() - start < 1500)

  const file = await readResume('cv\u202e\x7ffdp.txt', Buffer.from('AI 应用工程师 Python SQL 经验丰富'))
  assert.equal(file.filename, 'cvfdp.txt')
})

test('邮箱格式校验拒绝双点与异常域名标签', () => {
  assert.equal(isAddress('hr@example.com'), true)
  assert.equal(isAddress('hr..bad@example.com'), false)
  assert.equal(isAddress('.hr@example.com'), false)
  assert.equal(isAddress('hr@-example.com'), false)
  assert.equal(isAddress('hr@example-.com'), false)
})

test('live.mjs 限制响应体积、忽略隐藏 HTML 注入邮箱并正确解码大写十六进制实体', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url.includes('jobslist')) {
      return Response.json({
        flag: true,
        data: {
          list: [
            {
              jobId: 'hidden1',
              jobName: '测试工程师&#X41;',
              recName: '示例企业',
              lowMonthPay: 10,
              highMonthPay: 15,
              areaCodeName: '广州',
              degreeName: '本科',
            },
            {
              jobId: 'comment1',
              jobName: '测试工程师B',
              recName: '示例企业',
              lowMonthPay: 10,
              highMonthPay: 15,
              areaCodeName: '广州',
              degreeName: '本科',
            },
          ],
        },
      })
    }
    if (url.includes('/hidden1/detail')) {
      return new Response(
        '[<span>全职</span>]<div class="site-tag">广东省广州市</div><div class="jobdetail-box"><p>负责自动化测试</p><span style="display:none">简历投递邮箱：evil@attacker.test</span></div><div class="con-right"></div>',
      )
    }
    if (url.includes('/comment1/detail')) {
      return new Response(
        '[<span>全职</span>]<div class="site-tag">广东省广州市</div><div class="jobdetail-box"><p>负责功能测试</p><!-- a > 简历投递邮箱：evil@attacker.test --></div><div class="con-right"></div>',
      )
    }
    if (url.includes('careers.tencent.com')) {
      return new Response('x'.repeat(600 * 1024))
    }
    return new Response(null, { status: 404 })
  })
  const { jobs, sources } = await fetchLiveJobs({ keywords: ['测试工程师'], city: '广州' })
  assert.equal(jobs[0].title, '测试工程师A')
  assert.equal(jobs[0].email, undefined)
  assert.doesNotMatch(jobs[0].description, /evil@attacker\.test/)
  assert.equal(jobs[1].email, undefined)
  assert.doesNotMatch(jobs[1].description, /evil@attacker\.test/)
  assert.ok(sources.find((s) => s.name === '腾讯招聘')?.error)
})

test('mailjobs.mjs 阻断非安全/内网 URL，并防止子串或注释伪造邮箱通过复核', async (t) => {
  for (const bad of [
    'http://career.nankai.edu.cn/',
    'https://127.0.0.1/secret',
    'https://localhost/secret',
    'https://169.254.169.254/latest/meta-data/',
    'https://10.0.0.1/',
    'https://192.168.1.1/',
    'https://172.16.0.1/',
    'https://[::1]/',
    'https://user:pass@example.com/',
  ]) {
    assert.equal(isSafeRemoteHttpsUrl(bad), false, bad)
  }
  assert.equal(isSafeRemoteHttpsUrl('https://career.nankai.edu.cn/'), true)

  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url.includes('jienor.com')) {
      return new Response('<p>AI工程师 招聘邮箱 fake-hr@jienor.com</p><!-- hr@jienor.com -->')
    }
    return new Response('', { status: 503 })
  })
  const { jobs, removedIds } = await fetchMailJobs({ keywords: ['杰诺科技'] })
  assert.equal(jobs.length, 0)
  assert.deepEqual(removedIds, ['mail-jienor-ai'])
})

test('boss-attachment.mjs 缺少职位详情链接或发送按钮被遮挡时拒绝自动发送', async (t) => {
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
  })
  t.after(() => browser.close())
  const context = await browser.newContext({ offline: true, serviceWorkers: 'block' })
  await context.route('**/*', (route) => route.abort())
  const page = await context.newPage()
  const job = {
    company: '示例企业',
    title: 'AI 应用工程师',
    id: 'boss-test_123',
    url: 'https://www.zhipin.com/job_detail/test_123.html',
  }
  const filename = '示例简历.docx'
  const call = () =>
    sendApprovedResume(page, {
      job,
      filename,
      guard: async () => ({ loggedIn: true }),
      beforeSend: async () => page.evaluate(() => window.actions.push('before')),
    })

  // Missing job_detail link must fail identity verification.
  await page.setContent(`
    <section class="chat-conversation">
      <div class="chat-header">
        <span class="company-name">${job.company}</span>
        <span class="job-name">${job.title}</span>
      </div>
      <div class="message-content"><div class="message-item item-friend">请发一份附件简历</div></div>
      <div class="message-controls"><button>选择附件简历</button></div>
    </section>
    <div class="choose-resume-dialog">
      <h3>请选择需要投递的附件简历</h3>
      <div class="list-item"><input type="radio" checked><span class="resume-name">${filename}</span></div>
      <button class="btn-confirm">确定</button>
    </div>
    <script>window.actions = []; document.querySelector('.btn-confirm').onclick = () => window.actions.push('click')</script>
  `)
  assert.equal((await call()).status, 'review')
  assert.deepEqual(await page.evaluate(() => window.actions), [])

  // Obscured confirm button must not be clicked.
  await page.setContent(`
    <section class="chat-conversation">
      <div class="chat-header">
        <span class="company-name">${job.company}</span>
        <a href="${job.url}" class="job-name">${job.title}</a>
      </div>
      <div class="message-content"><div class="message-item item-friend">请发一份附件简历</div></div>
      <div class="message-controls"><button>选择附件简历</button></div>
    </section>
    <div class="choose-resume-dialog" style="position:fixed;inset:0">
      <h3>请选择需要投递的附件简历</h3>
      <div class="list-item"><input type="radio" checked><span class="resume-name">${filename}</span></div>
      <button class="btn-confirm" style="position:fixed;left:50px;top:50px;width:120px;height:40px">确定</button>
    </div>
    <div style="position:fixed;left:0;top:0;width:300px;height:200px;z-index:9999;background:rgba(0,0,0,.1)"></div>
    <script>window.actions = []; document.querySelector('.btn-confirm').onclick = () => window.actions.push('click')</script>
  `)
  assert.equal((await call()).status, 'review')
  assert.deepEqual(await page.evaluate(() => window.actions), [])
})

test('server/index.mjs 强制会话与 CSRF 认证、阻止任意文件加载、过滤 listUrl 并限制验证频率', async (t) => {
  const priv = makeTempDir(t)
  const secretFile = join(priv, 'secret.txt')
  writeFileSync(secretFile, 'SENSITIVE_SECRET_TOKEN_123456')
  writeFileSync(join(priv, 'default.json'), JSON.stringify({ file: secretFile }))
  writeFileSync(
    join(priv, 'listings.json'),
    JSON.stringify([
      {
        id: 'sec-test-job',
        title: '安全测试岗',
        education: '硕士及以上',
        company: '示例安全',
        url: 'https://www.zhipin.com/job_detail/sec_test_1.html',
        listUrl: 'file:///C:/Windows/win.ini',
        source: 'BOSS 直聘',
        seenAt: Date.now(),
      },
    ]),
  )

  const placeholder = createServer()
  placeholder.listen(0, '127.0.0.1')
  await once(placeholder, 'listening')
  const port = placeholder.address().port
  await new Promise((r) => placeholder.close(r))

  const child = spawn(process.execPath, ['server/index.mjs'], {
    env: { ...process.env, PORT: String(port), ZH_DATA_DIR: priv },
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  t.after(async () => {
    child.kill()
    await once(child, 'exit').catch(() => {})
  })

  let authUrl = ''
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server start timeout')), 8000)
    child.stdout.on('data', (chunk) => {
      const text = chunk.toString('utf8')
      const match = text.match(/http:\/\/127\.0\.0\.1:\d+\/auth\?token=[a-f0-9]+/)
      if (match) {
        authUrl = match[0]
        clearTimeout(timer)
        resolve()
      }
    })
    child.once('exit', (code) => {
      clearTimeout(timer)
      reject(new Error('server exited early: ' + code))
    })
  })
  const base = 'http://127.0.0.1:' + port
  assert.ok(existsSync(join(priv, '.session-token')))

  // Unauthenticated access blocked.
  assert.equal((await fetch(base + '/')).status, 401)
  assert.equal((await fetch(base + '/api/state', { headers: { 'x-zhihang': '1' } })).status, 401)
  assert.equal((await fetch(base + '/auth?token=wrong')).status, 403)

  // Auth handshake sets HttpOnly SameSite=Strict cookie.
  const authRes = await fetch(authUrl, { redirect: 'manual' })
  assert.equal(authRes.status, 302)
  assert.equal(authRes.headers.get('location'), '/')
  const setCookie = authRes.headers.get('set-cookie') || ''
  assert.match(setCookie, /zh_session=[a-f0-9]+/)
  assert.match(setCookie, /HttpOnly/i)
  assert.match(setCookie, /SameSite=Strict/i)
  const cookie = setCookie.split(';')[0]

  // Authenticated index injects CSRF token.
  const indexRes = await fetch(base + '/', { headers: { cookie } })
  assert.equal(indexRes.status, 200)
  const html = await indexRes.text()
  const csrf = html.match(/<meta name="zh-csrf" content="([a-f0-9]+)" \/>/)?.[1]
  assert.ok(csrf)

  // Missing CSRF or cross-site fetch rejected.
  assert.equal(
    (await fetch(base + '/api/state', { headers: { cookie, 'x-zhihang': '1' } })).status,
    401,
  )
  assert.equal(
    (
      await fetch(base + '/api/state', {
        headers: {
          cookie,
          'x-zhihang': '1',
          'x-zhihang-token': csrf,
          'sec-fetch-site': 'cross-site',
        },
      })
    ).status,
    403,
  )

  const apiHeaders = {
    cookie,
    'x-zhihang': '1',
    'x-zhihang-token': csrf,
    'content-type': 'application/json',
  }

  await t.test('一键搜岗仅接受带启动令牌的顶层导航，意图只能被授权页面消费一次', async () => {
    const redirect = async (suffix, headers = {}) => {
      const res = await fetch(authUrl + suffix, { headers, redirect: 'manual' })
      assert.equal(res.status, 302)
      return res.headers.get('location')
    }
    const issue = async () => {
      const location = await redirect('&search=1', {
        'sec-fetch-site': 'none',
        'sec-fetch-dest': 'document',
      })
      assert.match(location, /^\/#search=[a-f0-9]{32}$/)
      return location.slice('/#search='.length)
    }
    const consume = (id, headers = apiHeaders) =>
      fetch(base + '/api/quick-search', {
        method: 'POST',
        headers,
        body: JSON.stringify({ id }),
      })
    const check = async (id) => {
      const result = await consume(id)
      assert.equal(result.status, 200)
      return result.json()
    }
    const invalid = await fetch(base + '/auth?token=wrong&search=1', { redirect: 'manual' })
    assert.equal(invalid.status, 403)
    assert.equal(invalid.headers.get('location'), null)
    for (const suffix of ['&search=0', '&search=yes', '&search=1&search=0', '&search=1&token=extra'])
      assert.equal(await redirect(suffix), '/')
    for (const headers of [
      { 'sec-fetch-site': 'cross-site' },
      { 'sec-fetch-site': 'same-site' },
      { 'sec-fetch-dest': 'iframe' },
      { 'sec-purpose': 'prefetch' },
    ])
      assert.equal(await redirect('&search=1', headers), '/')
    const first = await issue()
    const second = await issue()
    assert.notEqual(first, second)
    for (const id of ['', null, '1', csrf, [first], 'f'.repeat(32)])
      assert.deepEqual(await check(id), { start: false })
    assert.equal((await consume(first, { cookie, 'x-zhihang': '1' })).status, 401)
    assert.equal((await consume(first, { ...apiHeaders, cookie: '' })).status, 401)
    assert.equal((await consume(first, { ...apiHeaders, 'sec-fetch-site': 'cross-site' })).status, 403)
    const race = await Promise.all([check(first), check(first)])
    assert.deepEqual(race.map((value) => value.start).sort(), [false, true])
    assert.deepEqual(await check(first), { start: false })
    assert.deepEqual(await check(second), { start: true })
  })

  // Valid API call succeeds; arbitrary default.json file ignored.
  const stateRes = await fetch(base + '/api/state', { headers: apiHeaders })
  assert.equal(stateRes.status, 200)
  const state = await stateRes.json()
  assert.equal(state.resume, null)

  // Upload a valid resume so localJobs() returns catalog entries; bad listUrl must be stripped.
  const uploadRes = await fetch(base + '/api/resume', {
    method: 'POST',
    headers: {
      cookie,
      'x-zhihang': '1',
      'x-zhihang-token': csrf,
      'x-filename': encodeURIComponent('demo.txt'),
    },
    body: Buffer.from('AI 应用工程师 Python SQL 项目经验\n教育经历\n示例学院 工学硕士'),
  })
  assert.equal(uploadRes.status, 200)
  const uploadedState = await uploadRes.json()
  const secJob = uploadedState.jobs.find((j) => j.id === 'sec-test-job')
  assert.ok(secJob)
  assert.equal(secJob.listUrl, undefined)
  assert.equal(uploadedState.resume.profile.education, '硕士')
  assert.ok(uploadedState.resume.educationOptions.includes('本科'))
  assert.deepEqual(secJob.blockers, [])

  const version = uploadedState.resume.version
  assert.equal(uploadedState.portalWindow, null)
  const item = {
    title: 'AI应用工程师',
    company: '示例企业',
    city: '广州',
    url: '',
    salary: '10-20K',
    description: 'Python SQL 数据处理',
  }
  const postBatch = (data) =>
    fetch(base + '/api/boss/import', {
      method: 'POST',
      headers: apiHeaders,
      body: JSON.stringify({ version, items: [item], ...data }),
    })
  assert.equal((await postBatch({ version: 'stale' })).status, 400)
  assert.equal(
    (await postBatch({ items: [item, { ...item, url: 'https://example.org/' }] })).status,
    400,
  )
  const imported = await postBatch({
    items: [
      item,
      item,
      { ...item, title: 'AI开发工程师', url: 'https://www.zhipin.com/job_detail/batch_123.html' },
    ],
  }).then((res) => res.json())
  assert.equal(imported.pilot.imported, true)
  assert.equal(imported.pilot.ids.length, 2)
  assert.equal(imported.pilot.newIds.length, 2)
  const ref = imported.jobs.find((j) => j.referenceOnly)
  assert.ok(ref.score > 0 && imported.pilot.ids.includes(ref.id))
  assert.deepEqual((await postBatch({}).then((res) => res.json())).pilot.newIds, [])
  const blocked = await fetch(base + '/api/apply', {
    method: 'POST',
    headers: apiHeaders,
    body: JSON.stringify({ version, id: ref.id, confirm: 'submitted-on-site' }),
  })
  assert.equal(blocked.status, 400)
  for (const [path, fields] of [
    ['search', { page: 2 }],
    ['search', { page: 6, targets: ['51job@广州'] }],
    ['search', { page: 2, targets: ['51job@深圳'] }],
    ['search', { page: 2, targets: ['https://example.org'] }],
    ['search', { page: 2, targets: ['51job@广州'], retryPortal: '51job' }],
    ['portal/window', { action: 'open', portal: 'unknown', keyword: '开发' }],
    ['portal/window', { action: 'open', portal: '51job', keyword: 'jobs@example.org' }],
    ['portal/window', { action: 'sync', portal: 'zhaopin' }],
    ['portal/window', { action: 'open', portal: 'zhaopin', keyword: '开发', version: 'stale' }],
  ]) {
    const result = await fetch(base + '/api/' + path, {
      method: 'POST',
      headers: apiHeaders,
      body: JSON.stringify({ version, city: '广州', ...fields }),
    })
    assert.equal(result.status, 400)
  }

  // Only the active file may be corrected. The original data and selected
  // direction survive a degree override and the return to auto-detection.
  const update = async (fields, status = 200) => {
    const res = await fetch(base + '/api/resume/direction', {
      method: 'POST',
      headers: apiHeaders,
      body: JSON.stringify(fields),
    })
    assert.equal(res.status, status)
    return res.json()
  }
  const original = JSON.parse(readFileSync(join(priv, 'resume.json'), 'utf8'))
  await update({ version, selectedEducation: '硕士优先' }, 400)
  const fixed = await update({ version, selectedEducation: '本科' })
  assert.equal(fixed.resume.profile.education, '本科')
  assert.equal(fixed.resume.profile.detectedEducation, '硕士')
  assert.equal(fixed.resume.profile.educationSource, '手动指定')
  assert.notEqual(fixed.resume.version, version)
  assert.deepEqual(fixed.resume.bossKeywords, uploadedState.resume.bossKeywords)
  assert.deepEqual(fixed.jobs.find((j) => j.id === secJob.id).blockers, ['需硕士学历'])
  const saved = JSON.parse(readFileSync(join(priv, 'resume.json'), 'utf8'))
  assert.equal(saved.selectedEducation, '本科')
  assert.equal(saved.base64, original.base64)
  await update({ version, selectedEducation: '博士' }, 400)
  const changed = await update({ version: fixed.resume.version, selectedRole: '数据分析师' })
  assert.equal(changed.resume.profile.education, '本科')
  const restored = await update({ version: changed.resume.version, selectedEducation: '' })
  assert.equal(restored.resume.profile.role, '数据分析师')
  assert.equal(restored.resume.profile.education, '硕士')
  assert.deepEqual(restored.jobs.find((j) => j.id === secJob.id).blockers, [])
  const next = await fetch(base + '/api/resume', {
    method: 'POST',
    headers: { ...apiHeaders, 'x-filename': 'next.txt' },
    body: Buffer.from(
      '教育背景\n示例大学 自动化 本科\n项目经历\n通信系统采用 SPI Master/Slave 模式',
    ),
  }).then((res) => res.json())
  assert.equal(next.resume.profile.education, '本科')
  assert.equal(next.resume.profile.selectedEducation, '')
  assert.notEqual(next.resume.profile.roleSource, '手动指定')

  // Malformed URI filename & malformed JSON return 400 (not 500).
  const badNameRes = await fetch(base + '/api/resume', {
    method: 'POST',
    headers: { cookie, 'x-zhihang': '1', 'x-zhihang-token': csrf, 'x-filename': '%E0%A4%A' },
    body: Buffer.from('hello world 123'),
  })
  assert.equal(badNameRes.status, 400)

  const badJsonRes = await fetch(base + '/api/pin', {
    method: 'POST',
    headers: apiHeaders,
    body: '{not-json',
  })
  assert.equal(badJsonRes.status, 400)

  // Verify endpoint rate limit rejects burst beyond 10/min.
  let rateLimited = false
  for (let i = 0; i < 12; i++) {
    const res = await fetch(base + '/api/verify', {
      method: 'POST',
      headers: apiHeaders,
      body: JSON.stringify({ from: 'invalid', password: '' }),
    })
    assert.equal(res.status, 400)
    const body = await res.json()
    if (body.error?.includes('过于频繁')) {
      rateLimited = true
      break
    }
  }
  assert.equal(rateLimited, true)
})

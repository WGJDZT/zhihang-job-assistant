import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { BossPilot } from '../server/boss-pilot.mjs'

const item = (id) => ({
  title: '嵌入式工程师',
  company: '示例公司' + id,
  salary: '15-20K',
  city: '广州',
  description: '开发 STM32 固件',
  url: 'https://www.zhipin.com/job_detail/guest_' + id + '.html?tracking=private',
})

function fixture(t) {
  const resume = { version: 'local', profile: { name: '示例姓名', keywords: ['嵌入式', '固件'] } }
  const catalog = new Map()
  const pilot = new BossPilot({
    window: { open: false },
    getResume: () => resume,
    lookup: (id) => catalog.get(id),
    saveJobs: (jobs) => jobs.forEach((j) => catalog.set(j.id, j)),
  })
  t.after(() => clearInterval(pilot.timer))
  const send = (action, body) => pilot.browserCommand({ action, version: resume.version, ...body })
  const start = (fields) => send('start', { extraCities: [], maxPages: 2, ...fields })
  const page = (run, fields) =>
    send('page', { run, page: 1, index: 0, items: [item(1)], ...fields })
  return { pilot, catalog, resume, send, start, page }
}

test('日常浏览器按广深优先只打开后端计划，逐页累计计数，不改变登录和确认状态', async (t) => {
  const { pilot, start, page, send, catalog } = fixture(t)
  const { run, plan, maxPages } = start()
  assert.deepEqual(
    plan.map((p) => [p.city, p.keyword]),
    [
      ['广州', '嵌入式'],
      ['深圳', '嵌入式'],
      ['广州', '固件'],
      ['深圳', '固件'],
    ],
  )
  assert.equal(maxPages, 2)
  assert.equal(
    plan[0].url,
    'https://www.zhipin.com/web/geek/jobs?city=101280100&query=' + encodeURIComponent('嵌入式'),
  )
  assert.doesNotMatch(JSON.stringify(plan), /示例姓名|local/)
  const first = page(run, { items: [item(1), item(1), item(2)] })
  assert.equal(first.pilot.newIds.length, 2)
  assert.equal(first.pilot.browserSearch, true)
  assert.equal(first.pilot.searched, true)
  assert.equal(first.pilot.loggedIn, false)
  assert.equal(first.pilot.locked, false)
  assert.equal(first.jobs.length, 2)
  assert.ok(first.jobs.every((j) => j.fromSearch && !j.url.includes('?')))
  const second = page(run, { page: 2, items: [item(2), item(3)] })
  assert.equal(second.pilot.ids.length, 3)
  assert.deepEqual(second.pilot.searchStats, {
    city: '广州',
    keyword: '嵌入式',
    groups: 4,
    maxPages: 2,
    completed: 1,
    page: 2,
    pages: 2,
    added: 3,
    duplicates: 2,
  })
  const empty = page(run, { index: 1, items: [] })
  assert.deepEqual(empty.jobs, [])
  assert.equal(empty.pilot.searchStats.completed, 2)
  const finished = send('finish', { run, stopped: true })
  assert.deepEqual(finished.pilot.ids, second.pilot.ids)
  assert.equal(finished.pilot.running, false)
  assert.equal(finished.pilot.operation, '')
  assert.throws(() => page(run), /结束/)
  await assert.rejects(
    pilot.command({
      action: 'greet',
      version: 'local',
      ids: first.pilot.ids,
      confirm: 'greet-only',
    }),
    /登录/,
  )
  const again = start({ query: 'C++', city: '深圳' })
  assert.equal(again.plan.length, 1)
  assert.match(again.plan[0].url, /city=101280600&query=C%2B%2B$/)
  assert.deepEqual(page(again.run).pilot.newIds, [])
  assert.equal(catalog.size, 3)
  assert.equal(send('finish', { run: again.run }).pilot.searchStats.completed, 1)
})

test('仅在原站明确限定单城时补全缺失的城市，无链接职位保留仅供查看标记', (t) => {
  const { start, page } = fixture(t)
  const items = [{ ...item(1), city: '未注明', url: '' }, item(2)]
  const city = page(start({ city: '深圳' }).run, { items })
  assert.equal(city.jobs[0].city, '深圳')
  assert.equal(city.jobs[0].referenceOnly, true)
  assert.equal(city.jobs[1].city, '广州')
  const nationwide = page(start({ city: '全国' }).run, { items })
  assert.equal(nationwide.jobs[0].city, '未注明')
})

test('浏览器同步拒绝无效计划、乱序、过期和越权数据，重试同一页不重复写入', async (t) => {
  const { pilot, catalog, start, send, page, resume } = fixture(t)
  for (const fields of [
    { query: '示例姓名' },
    { query: 'test@example.org' },
    { maxPages: 11 },
    { extraCities: ['错误'] },
    { keywords: ['其他'] },
    { city: 'invalid' },
  ])
    assert.throws(() => start(fields))
  const { run } = start()
  for (const fields of [
    { index: 1 },
    { index: 0, page: 2 },
    { index: -1 },
    { index: 1.1 },
    { items: null },
    { items: Array(51).fill(item(2)) },
    { items: [item(1), { ...item(2), url: 'https://example.org/' }] },
  ])
    assert.throws(() => page(run, fields))
  assert.equal(catalog.size, 0)
  const a = page(run)
  assert.deepEqual(page(run).pilot, a.pilot)
  assert.throws(() => page(run, { items: [item(2)] }))
  assert.throws(() => page(run, { page: 3 }))
  const newer = start()
  assert.throws(() => send('finish', { run }))
  assert.throws(() => page(run, { page: 2 }))
  resume.version = 'replaced'
  assert.throws(() => page(newer.run))
  const third = start()
  await pilot.command({ action: 'stop' })
  assert.throws(() => page(third.run))
  const fourth = start()
  pilot.importListings([...catalog.values()])
  assert.throws(() => page(fourth.run))
  assert.equal(pilot.status().browserSearch, false)
})

test('旧窗口空白允许切换，验证、待发任务和附件授权不能被新搜索覆盖，写入失败可重试', (t) => {
  const { pilot, start, page } = fixture(t)
  pilot.task = { operation: 'search' }
  pilot.setPhase('paused', '请先完成验证', 'verify')
  assert.throws(() => start(), /BOSS/)
  pilot.setPhase('paused', '空白页', 'blank')
  pilot.task = { operation: 'greet' }
  assert.throws(() => start(), /BOSS/)
  pilot.task = { operation: 'search' }
  pilot.watch.set('active', {})
  assert.throws(() => start(), /BOSS/)
  pilot.resetWatch()
  const { run } = start()
  const save = pilot.saveJobs
  pilot.saveJobs = () => {
    throw Error('disk')
  }
  assert.throws(() => page(run), /disk/)
  assert.equal(pilot.status().searchStats.pages, 0)
  pilot.saveJobs = save
  assert.equal(page(run).pilot.searchStats.pages, 1)
})

test('本机扩展地址与同步接口要求会话，服务端只保存确认的岗位字段并返回简历评分', async (t) => {
  const base = realpathSync(tmpdir())
  const dir = mkdtempSync(join(base, 'zhihang-sync-'))
  const listener = createServer()
  listener.listen(0, '127.0.0.1')
  await once(listener, 'listening')
  const port = listener.address().port
  await new Promise((r) => listener.close(r))
  const host = 'http://127.0.0.1:' + port
  const base64 = Buffer.from('求职意向：嵌入式工程师\n学历：本科\n技能：STM32 固件开发').toString(
    'base64',
  )
  writeFileSync(join(dir, 'resume.json'), JSON.stringify({ filename: 'sample.txt', base64 }))
  const child = spawn(process.execPath, ['server/index.mjs'], {
    env: { ...process.env, PORT: String(port), ZH_DATA_DIR: dir },
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'ignore'],
  })
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit')
      child.kill()
      await exited
    }
    if (dirname(realpathSync(dir)) === base)
      await rm(dir, { recursive: true, force: true, maxRetries: 4 })
  })
  const [message] = await once(child.stdout, 'data', { signal: AbortSignal.timeout(10000) })
  const auth = message.toString().match(/http:\/\/127\.0\.0\.1:\d+\/auth\?token=[a-f0-9]+/)[0]
  const entry = await fetch(auth, { redirect: 'manual' })
  const cookie = entry.headers.get('set-cookie').split(';')[0]
  const html = await fetch(host, { headers: { cookie } }).then((res) => res.text())
  const csrf = html.match(/name="zh-csrf" content="([a-f0-9]+)"/)[1]
  const headers = { cookie, 'x-zhihang': '1', 'x-zhihang-token': csrf }
  const call = (body, head = headers) =>
    fetch(host + '/api/boss/browser', { method: 'POST', headers: head, body: JSON.stringify(body) })
  assert.equal((await call({ action: 'location' }, {})).status, 401)
  assert.equal(
    (await call({ action: 'location' }).then((r) => r.json())).folder,
    resolve('extension'),
  )
  const { version } = await fetch(host + '/api/state', { headers })
    .then((r) => r.json())
    .then((s) => s.resume)
  const { run } = await call({ action: 'start', version, query: '嵌入式', city: '广州' }).then(
    (r) => r.json(),
  )
  const req = {
    action: 'page',
    version,
    run,
    index: 0,
    page: 1,
    items: [{ ...item(1), email: 'ignored@example.org', score: -1 }],
  }
  assert.equal((await call({ ...req, version: 'other' })).status, 400)
  const { jobs, pilot } = await call(req).then((r) => r.json())
  assert.equal(jobs.length, 1)
  assert.ok(jobs[0].score > 0)
  assert.deepEqual(pilot.ids, [jobs[0].id])
  assert.equal(pilot.loggedIn, false)
  assert.doesNotMatch(readFileSync(join(dir, 'boss.json'), 'utf8'), /ignored@|tracking|sample\.txt/)
})

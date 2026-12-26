import assert from 'node:assert/strict'
import test from 'node:test'
import { chromium } from 'playwright-core'
import { job51SearchUrl, parse51Card, fetch51Jobs } from '../server/job51.mjs'
import { createPortalSearch } from '../server/portals.mjs'
import { analyzeResume, matchJob } from '../server/match.mjs'
import { historyCsv } from '../src/history-utils.js'

const card = {
  id: '123456789',
  title: '嵌入式软件工程师',
  company: '示例科技',
  area: '广州·花都区',
  tags: ['本科', '3年及以上', 'STM32', 'C++', 'STM32'],
  salary: '1.2-2万·13薪',
}
test('前程无忧只使用公开城市码和职位词，保留职位编号，不使用公司链接或跟踪参数', () => {
  assert.equal(
    job51SearchUrl(' C++ ', '广州'),
    'https://we.51job.com/pc/search?jobArea=030200&keyword=C%2B%2B&searchType=2',
  )
  assert.ok(job51SearchUrl('测试', '深圳').includes('jobArea=040000'))
  for (const word of ['', 'jobs@example.org', '1234567', 'https://example.org', '软件\n测试'])
    assert.equal(job51SearchUrl(word, '广州'), '')
  for (const city of ['不限', '未知', '__proto__', ''])
    assert.equal(job51SearchUrl('工程师', city), '')
  const job = parse51Card(card, '广州')
  assert.equal(job.url, 'https://jobs.51job.com/guangzhou-hdq/123456789.html')
  assert.equal(job.id, '51job-123456789')
  assert.equal(job.email, '')
  assert.equal(job.education, '本科')
  assert.equal(job.experience, '3年及以上')
  assert.deepEqual(job.tags, ['本科', '3年及以上', 'STM32', 'C++'])
  assert.equal(parse51Card({ ...card, href: job.url + '?tag=example#abc' }, '广州').url, job.url)
  assert.equal(parse51Card(card, '深圳'), null)
  for (const href of [
    'https://example.org/guangzhou/123456789.html',
    job.url.replace('123', '456'),
    job.url.replace('123', 'co123'),
    'javascript:void(0)',
  ])
    assert.equal(parse51Card({ ...card, href }, '广州'), null)
  for (const id of ['123/../../', 'NaN', '', '34', '123456?submit=true'])
    assert.equal(parse51Card({ ...card, id }, '广州'), null)
})

test('前程无忧浏览器读取可见卡片，识别空页、验证和登录，并复用同一搜索结果', async (t) => {
  // Fulfill the real search URL entirely offline and deny every external connection.
  const start = chromium.launch.bind(chromium)
  let launches = 0
  let requests = 0
  const item =
    '<div class="joblist-item"><div class="joblist-item-job" sensorsdata=\'{"jobId":"123456789"}\'><span class="jname">嵌入式开发</span><div class="sal">15-20K</div><div class="area"><span class="shrink-0">深圳</span></div><div class="tags"><span class="tag">本科</span><span class="tag" hidden>不显示</span><span class="tag">STM32</span></div><a class="comp" href="https://example.org/"><span class="cname">示例科技</span></a></div></div>'
  const pages = {
    开发:
      '登录/注册' +
      item +
      item +
      '<section hidden>' +
      item.replace('123456789', '999999999') +
      '</section>',
    测试: '<div role="dialog">扫码登录</div>' + item,
    设计: '访问验证' + item,
    销售: '暂无相关职位',
  }
  t.mock.method(chromium, 'launch', async (options) => {
    launches++
    const b = await start({
      ...options,
      timeout: 12000,
      args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
    })
    t.after(() => b.close())
    const open = b.newPage.bind(b)
    t.mock.method(b, 'newPage', async (settings) => {
      const page = await open({ ...settings, offline: true })
      await page.route('**/*', (route) => {
        const url = new URL(route.request().url())
        if (url.origin !== 'https://we.51job.com' || url.pathname !== '/pc/search')
          return route.abort()
        requests++
        return route.fulfill({
          contentType: 'text/html; charset=utf-8',
          body: pages[url.searchParams.get('keyword')],
        })
      })
      return page
    })
    return b
  })
  const find = (word) => fetch51Jobs({ city: '深圳', keywords: [word] })
  const [one, login, verification, empty] = await Promise.all(Object.keys(pages).map(find))
  assert.equal(launches, 1)
  assert.equal(requests, 4)
  assert.equal(one.jobs.length, 1, JSON.stringify(one.sources))
  assert.equal(one.jobs[0].url, 'https://jobs.51job.com/shenzhen/123456789.html')
  assert.deepEqual(one.jobs[0].tags, ['本科', 'STM32'])
  assert.deepEqual(await find('开发'), one)
  assert.equal(requests, 4)
  assert.equal(empty.sources[0].count, 0)
  assert.equal(empty.sources[0].error, undefined)
  for (const result of [login, verification]) {
    assert.deepEqual(result.jobs, [])
    assert.ok(result.sources[0].paused)
  }
  assert.equal(
    (await fetch51Jobs({ city: '深圳', keywords: ['开发'], signal: AbortSignal.abort() })).jobs
      .length,
    0,
  )
})

test('公开渠道按广深或单城分配主职位词，验证后暂停单个平台直到主动重试', async () => {
  let blocked = true
  const calls = []
  const mock = (key) => ({
    search: (word, city) => key + '-' + word + '-' + city,
    read: async ({ city, keywords }) => {
      calls.push([key, city, ...keywords])
      if (blocked && key === '51job')
        return { jobs: [], sources: [{ error: '安全验证', paused: true }] }
      return { jobs: [{ id: key + city }], sources: [{}] }
    },
  })
  const search = createPortalSearch({ '51job': mock('51job'), zhaopin: mock('zl') })
  const params = { city: '广深优先', keywords: ['单片机', '嵌入式'] }
  const first = await search(params)
  assert.deepEqual(calls, [
    ['51job', '广州', '单片机'],
    ['51job', '深圳', '单片机'],
    ['zl', '广州', '单片机'],
    ['zl', '深圳', '单片机'],
  ])
  assert.equal(first.jobs.length, 2)
  assert.equal(first.sources[0].searchUrl, '51job-单片机-广州')
  blocked = false
  calls.length = 0
  const next = await search({ ...params, city: '杭州' })
  assert.ok(next.sources[0].paused)
  assert.deepEqual(calls, [['zl', '杭州', '单片机']])
  assert.equal((await search({ ...params, city: '广州', retryPortal: '51job' })).jobs.length, 2)
  calls.length = 0
  await search({ ...params, city: '' })
  assert.deepEqual(calls, [
    ['51job', '广州', '单片机'],
    ['51job', '深圳', '单片机'],
    ['zl', '', '单片机'],
  ])
})

test('原站职位沿用当前简历方向判定，投递记录保留平台名', () => {
  const embedded = analyzeResume('求职意向：嵌入式工程师\n熟悉 STM32 单片机 开发 C++', '样例.txt')
  const sales = analyzeResume('求职意向：销售代表\n客户开发 渠道销售', '样例.txt')
  const job = parse51Card(card, '广州')
  const changed = { ...job, source: '智联招聘' }
  for (const item of [job, changed]) {
    assert.equal(matchJob(embedded, item).directionMatch, true)
    assert.equal(matchJob(sales, item).directionMatch, false)
    assert.equal(matchJob(embedded, { ...item, title: '芯片销售经理' }).directionMatch, false)
    assert.ok(historyCsv([item]).includes(item.source))
  }
})

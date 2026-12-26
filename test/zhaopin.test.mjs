import test from 'node:test'
import assert from 'node:assert/strict'
import { fetchZhaopin, zhaopinDetailUrl, zhaopinSearchUrl } from '../server/zhaopin.mjs'
import { moreCities, priority } from '../shared/search-plan.mjs'

const code = 'CC000000000J00000000000'
const link = '/jobdetail/' + code + '.htm'
const origin = 'https://www.zhaopin.com'
// Synthetic fragments only. No network requests, stored responses or real job data.
function fragment(url = link, city = '广州', extra = '') {
  return [
    '<div class="active job-card">',
    '<a class="job-card__name" href="' + url + '">硬件&amp;固件实习生</a>',
    '<a class="job-card__company-name">示例企业</a>',
    '<div class="job-card__location"><span>' + city + ' 测试区</span></div>',
    extra,
    '</div>',
  ].join('')
}

test('智联只接受支持的城市和职位词，未知城市和个人信息不会外发', async (t) => {
  const stub = t.mock.method(globalThis, 'fetch', async () => new Response(''))
  const additionalCities =
    '西安 重庆 天津 郑州 合肥 青岛 济南 大连 福州 南昌 宁波 无锡 昆明 南宁'.split(' ')
  const codes = new Set()
  for (const city of [...priority, ...moreCities, ...additionalCities]) {
    const url = new URL(zhaopinSearchUrl('C++', city))
    assert.equal(url.origin + url.pathname, origin + '/jobs/')
    assert.equal(url.searchParams.get('kw'), 'C++')
    assert.equal(url.searchParams.has('jl'), city !== '全国')
    assert.ok(!codes.has(url.searchParams.get('jl')))
    codes.add(url.searchParams.get('jl'))
  }
  assert.equal(
    zhaopinSearchUrl('固件', '深圳市'),
    origin + '/jobs/?jl=765&kw=' + encodeURIComponent('固件'),
  )
  for (const [word, city] of [
    ['邮箱', '广州'],
    ['tel123456', '全国'],
    ['example.org', '深圳'],
    ['C', '未知'],
    ['C', 'constructor'],
  ]) {
    assert.equal(zhaopinSearchUrl(word, city), '')
    const out = await fetchZhaopin({ keywords: [word], city })
    assert.equal(out.jobs.length, 0)
    assert.ok(out.sources[0].error)
  }
  assert.deepEqual(await fetchZhaopin({ keywords: [' ', null] }), { jobs: [], sources: [] })
  assert.equal(stub.mock.callCount(), 0)
})

test('智联仅允许官方详情页，去掉查询参数和锚点', () => {
  for (const value of [link, origin + link + '?utm_source=test#x'])
    assert.equal(zhaopinDetailUrl(value), origin + link)
  for (const value of [
    null,
    '//www.zhaopin.com' + link,
    'http://www.zhaopin.com' + link,
    origin + '.invalid' + link,
    origin + '@example.org' + link,
    'javascript:void(0)',
    link + '/abc',
    link.replace(code, 'other'),
    link.replace(code, '..%2Fabc'),
  ]) {
    assert.equal(zhaopinDetailUrl(value), '')
  }
})

test('智联每城只查询首个有效词，限定城市、去重、忽略非公开元素并复用短期缓存', async (t) => {
  const html = [
    '<script>验证码</script><header>登录/注册</header>',
    '<div hidden>' + fragment(link.replace('J', '1J')) + '</div>',
    fragment('https://example.org' + link),
    fragment(link.replace('J', '2J'), '深圳'),
    fragment(),
    fragment(
      origin + link + '?a=test',
      '广州市',
      [
        '<p class="job-card__seo-description">示例描述<span hidden>隐藏</span></p>',
        '<span class="job-card__skill-tag">C++</span>',
        '<span class="job-card__skill-tag">C++</span>',
        '<span class="job-card__skill-tag" hidden>隐藏</span>',
        '<span class="job-card__salary"><span class="job-card__salary-mask">000</span></span>',
        "<div class='job-card__seo-meta'>1-3年 · 本科</div>",
      ].join(''),
    ),
    '<a class="job-card__name" href="' + link + '">其他推荐</a>',
  ].join('')
  const stub = t.mock.method(globalThis, 'fetch', async () => new Response(html))
  const params = { keywords: ['  ', 'C++', '测试'], city: '广州' }
  const out = await fetchZhaopin(params)
  assert.deepEqual(out.sources, [{ name: '智联招聘', count: 1 }])
  assert.deepEqual(out.jobs, [
    {
      id: 'zl-' + code,
      source: '智联招聘',
      email: '',
      publishedAt: '',
      city: '广州',
      title: '硬件&固件实习生',
      company: '示例企业',
      tags: ['C++'],
      description: 'C++\n示例描述',
      url: origin + link,
      experience: '1-3年',
      education: '本科',
      salary: '未注明',
      type: '实习',
    },
  ])
  assert.deepEqual(await fetchZhaopin(params), out)
  assert.equal(stub.mock.callCount(), 1)
  const [url, options] = stub.mock.calls[0].arguments
  assert.equal(url, origin + '/jobs/?jl=763&kw=C%2B%2B')
  assert.equal(options.credentials, 'omit')
  assert.equal(options.redirect, 'manual')
  assert.equal(options.headers, undefined)
  assert.equal(options.method, undefined)
  assert.ok(options.signal instanceof AbortSignal)
  const cancelled = await fetchZhaopin({ ...params, signal: AbortSignal.abort() })
  assert.equal(cancelled.jobs.length, 0)
  assert.equal(stub.mock.callCount(), 1)
  const other = await fetchZhaopin({ ...params, city: '深圳' })
  assert.deepEqual(
    other.jobs.map((job) => job.city),
    ['深圳'],
  )
  assert.equal(stub.mock.callCount(), 2)
})

test('智联遇到验证、重定向、异常或过大响应即停止，不重试、不缓存错误', async (t) => {
  const responses = [
    [new Response('请完成安全验证' + fragment()), /验证/, true],
    [new Response('扫码登录'), /登录/, true],
    [Response.redirect('https://example.org/login'), /暂停/, true],
    [new Response('', { status: 429 }), /暂停/, true],
    [new Response('', { status: 500 }), /无法获取/],
    [new Response('unknown'), /未能识别/],
    [new Response('X'.repeat(512 * 1024 + 1)), /过大/],
  ]
  let current
  const stub = t.mock.method(globalThis, 'fetch', async () => current)
  for (const [response, expected, paused] of responses) {
    current = response
    const { jobs, sources } = await fetchZhaopin({ keywords: ['软件', '硬件'] })
    assert.deepEqual(jobs, [])
    assert.match(sources[0].error, expected)
    assert.equal(sources[0].paused, paused)
  }
  assert.equal(stub.mock.callCount(), responses.length)
})

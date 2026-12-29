import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { importBossBatch } from '../server/import-boss.mjs'

let browser, page
const requests = []
before(async () => {
  browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
  })
  page = await browser.newPage({ offline: true, serviceWorkers: 'block' })
  await page.route('**/*', (r) => {
    requests.push(r.request().url())
    return r.abort()
  })
  const source = readFileSync(new URL('../src/parse-boss-paste.js', import.meta.url), 'utf8')
  await page.evaluate(async (code) => {
    const module = await import(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })))
    window.parse = module.parseBossPaste
  }, source)
})
after(async () => browser?.close())
const parse = (data) => page.evaluate((args) => window.parse(args), data)
const current =
  '<li class="job-card-wrap"><a class="job-name" href="/job_detail/test_a1.html?securityId=private">嵌入式软件工程师</a><span class="job-salary">15-25K·13薪</span><ul class="tag-list"><li>3-5年</li><li>本科</li><li>STM32</li><li hidden>隐藏</li></ul><div class="job-card-footer"><div class="boss-name">星桥科技</div><span class="company-location">广州·天河区</span></div></li>'
const older =
  '<li class="job-card-wrapper"><a href="https://m.zhipin.com/job_detail/test_b2.html#track"><div class="job-title"><span class="job-name">固件实习生</span><span class="job-area">深圳市南山区</span></div><span class="salary">200-300元/天</span><span>在校/应届</span><span>大专及以上</span></a><h3 class="company-name"><a href="/gongsi/example">云谷电子</a></h3></li>'
const unlinked =
  '<li class="job-card-wrap"><span class="job-name">驱动开发</span><span>15-30K</span><span class="company-name">星海科技</span></li>'

test('BOSS 粘贴解析新旧卡片，去重、去追踪，混排无链接岗位仅供评分', async () => {
  const rows = await parse({
    html: '<ul>' + current + older + unlinked + current + unlinked + '</ul>',
    city: '珠海',
  })
  assert.equal(rows.length, 3)
  assert.deepEqual(rows[0], {
    title: '嵌入式软件工程师',
    company: '星桥科技',
    city: '广州',
    salary: '15-25K·13薪',
    experience: '3-5年',
    education: '本科',
    description: 'STM32',
    url: 'https://www.zhipin.com/job_detail/test_a1.html',
  })
  assert.equal(rows[1].salary, '200-300元/天')
  assert.equal(rows[1].education, '大专及以上')
  assert.equal(rows[1].experience, '在校/应届')
  assert.equal(rows[1].city, '深圳')
  assert.equal(rows[1].url, 'https://www.zhipin.com/job_detail/test_b2.html')
  assert.equal(rows[2].city, '珠海')
  assert.equal(rows[2].url, '')
  const saved = importBossBatch(rows)
  assert.equal(saved.length, 3)
  assert.equal(saved[2].referenceOnly, true)
  assert.doesNotMatch(JSON.stringify(rows), /track|private|securityId|隐藏/)
})

test('保留去掉 class 的剪贴板卡片、仅导航带链接的纯文字、无链接 HTML 卡片', async () => {
  const html =
    '<nav><a href="/web/geek/chat">消息</a></nav><div><a href="https://www.zhipin.com/job_detail/test_01.html">硬件工程师</a><span>12-20K</span><span>本科</span><a href="/gongsi/test">山海电子</a><div>佛山·禅城区</div></div>'
  const [row] = await parse({ html })
  assert.equal(row.title, '硬件工程师')
  assert.equal(row.company, '山海电子')
  assert.equal(row.city, '佛山')
  assert.match(row.url, /test_01.html$/)
  const [reference] = await parse({
    html: '<a href="/">首页</a><div>电子工程师<br>12-20K<br>本科<br>测试公司<br>深圳·福田区</div>',
  })
  assert.equal(reference.url, '')
  assert.equal(reference.company, '测试公司')
  assert.equal(reference.city, '深圳')
  assert.equal((await parse({ html: unlinked }))[0].title, '驱动开发')
})

test('按薪资拆分多条纯文本，支持同行薪资、地址跨行、仅部分职位带链接', async () => {
  const sample =
    '嵌入式开发工程师\n广州·海珠区\n15-25K·13薪\n3-5年 本科\nSTM32\n星桥科技\n王先生·人事经理'
  const text = [
    '首页',
    '我的简历',
    sample,
    sample,
    '单片机工程师 10-18K',
    '经验不限',
    '大专',
    '云谷电子',
    '深圳·南山区',
    'https://www.zhipin.com/job_detail/valid_123.html?x=discard',
  ].join('\r\n')
  const rows = await parse({ text })
  assert.equal(rows.length, 2)
  assert.equal(rows[0].url, '')
  assert.equal(rows[0].city, '广州')
  assert.equal(rows[0].company, '星桥科技')
  assert.equal(rows[0].experience, '3-5年')
  assert.match(rows[0].description, /STM32/)
  assert.equal(rows[1].title, '单片机工程师')
  assert.equal(rows[1].url, 'https://www.zhipin.com/job_detail/valid_123.html')
  assert.doesNotMatch(JSON.stringify(rows), /先生|discard|简历/)
})

test('隐藏、外链、联系方式和歧义卡片不会通过纯文本回退重新导入', async () => {
  const text = '测试工程师\n10-15K\n本科\n星桥科技\n深圳'
  for (const html of [
    '<nav>' + current + '</nav>',
    '<div hidden>' + current + '</div>',
    '<section aria-hidden="true">' + older + '</section>',
    ...['display:none', 'visibility:hidden', 'filter:blur(3px)', 'opacity:0'].map(
      (style) => '<div style="' + style + '">' + current + '</div>',
    ),
    older.replace('m.zhipin.com', 'www.zhipin.com.invalid'),
    current.replace('/job_detail/', 'https://www.zhipin.com@outside.invalid/job_detail/'),
    current.replace('test_a1', 'short'),
    '<a href="/job_detail/short.html">研发专员</a><span>10-20K</span><span>本科</span><span>示例科技</span>',
    current.replace('星桥科技', 'person@example.org'),
    current.replace('STM32', '电话 138 0000 0000'),
    current.replace('STM32', '<a href="/job_detail/other_123.html">另一个</a>'),
  ])
    assert.deepEqual(await parse({ html, text }), [], html)
  assert.deepEqual(
    await parse({ text: text + '\nhttps://outside.invalid/job_detail/other_123.html' }),
    [],
  )
  assert.deepEqual(await parse({ text: '登录\n职位推荐\n10-20K\n学历不限\n本科\n消息' }), [])
})

test('只读粘贴内容保存在惰性文档中，不插入元素、不执行脚本、不请求资源', async () => {
  const html =
    '<script>window.injected=1</script><img src="https://invalid.example/a" onerror="window.injected=1"><iframe src="https://invalid.example/frame"></iframe><style>@import "https://invalid.example/styles"</style>' +
    current
  assert.equal((await parse({ html })).length, 1)
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  )
  assert.equal(await page.evaluate(() => window.injected || document.body.childElementCount), 0)
  assert.deepEqual(requests, [])
})

test('批量导入最多返回 50 个唯一职位', async () => {
  const html = Array.from({ length: 62 }, (_, i) => current.replace('test_a1', 'demo_0' + i)).join(
    '',
  )
  assert.equal((await parse({ html })).length, 50)
})

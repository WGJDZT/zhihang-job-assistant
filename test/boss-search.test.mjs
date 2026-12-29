import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { readVisibleJobs, searchVisibleJobs } from '../server/boss-search.mjs'

let browser
before(async () => {
  browser = await chromium.launch({ channel: 'chrome', headless: true })
})
after(async () => browser?.close())

// Every navigation is fulfilled from memory, including requests named after
// the production origin. No network requests, credentials, or real login.
async function fixture(t, html) {
  const context = await browser.newContext({ serviceWorkers: 'block' })
  t.after(() => context.close())
  const urls = []
  await context.route('**/*', async (route) => {
    if (route.request().resourceType() !== 'document') return route.abort()
    urls.push(new URL(route.request().url()))
    await route.fulfill({ contentType: 'text/html; charset=utf-8', body: html })
  })
  const page = await context.newPage()
  return { page, urls }
}

const current = `
  <li class="job-card-wrap">
    <div class="job-card-box">
      <div class="job-title">
        <a class="job-name" href="/job_detail/ab12_CD-34~.html?securityId=test#tracking">AI 应用工程师</a>
        <span class="job-salary">14-22K·13薪</span>
      </div>
      <ul class="tag-list"><li>1年以内</li><li>本科</li><li>Python</li><li>智能体</li>
        <li style="display:none">隐藏标签</li>
      </ul>
      <div class="job-card-footer">
        <div class="boss-name">示例科技</div><span class="company-location">广州·海珠区·琶洲</span>
      </div>
    </div>
  </li>`
const older = `
  <li class="job-card-wrapper">
    <div class="job-card-body">
      <a class="job-card-left" href="https://www.zhipin.com/job_detail/jk_456789.html?ref=ignored">
        <div class="job-title">
          <span class="job-name">数据分析实习生</span><span class="job-area">深圳市南山区</span>
        </div>
        <div class="job-info"><span class="salary">200-300元/天</span>
          <ul class="tag-list"><li>在校/应届</li><li>大专及以上</li></ul>
        </div>
      </a>
      <h3 class="company-name"><a href="/gongsi/123.html">测试公司</a></h3>
    </div>
    <div class="job-card-footer"><ul class="tag-list"><li>SQL</li><li>数据分析</li></ul></div>
  </li>`
const panel = `
  <section class="job-detail-box">
    <a class="job-name" href="/job_detail/ab12_CD-34~.html">AI 应用工程师</a>
    <div class="job-sec-text">开发和优化面向企业的智能体。<span hidden>隐藏详情</span></div>
  </section>`

test('普通搜索页等待可见列表，提取新旧卡片，排除隐藏和非官网链接，详情只用于对应岗位', async (t) => {
  const { page, urls } = await fixture(
    t,
    `
    <main hidden>
      <ul class="rec-job-list">${current}${older}${current}
        <div hidden>${older.replace('jk_456789', 'hidden123')}</div>
        <div style="filter:blur(5px)">${older.replace('jk_456789', 'blurred123')}</div>
        ${older.replace('www.zhipin.com', 'www.zhipin.com.example.org').replace('jk_456789', 'outside123')}
      </ul>
      ${panel}
    </main>
    <script>setTimeout(() => document.querySelector('main').hidden = false, 350)</script>
  `,
  )
  let checks = 0
  const guard = async (p) => {
    assert.equal(p, page)
    checks++
  }
  const jobs = await searchVisibleJobs(page, { keyword: 'C++ & AI', city: '广州', guard })
  assert.equal(urls.length, 1)
  assert.equal(urls[0].origin + urls[0].pathname, 'https://www.zhipin.com/web/geek/jobs')
  assert.equal(urls[0].searchParams.get('city'), '101280100')
  assert.equal(urls[0].searchParams.get('query'), 'C++ & AI')
  assert.ok(checks >= 4)
  assert.equal(jobs.length, 2)
  const [a, b] = jobs
  assert.equal(a.id, 'boss-ab12_CD-34~')
  assert.equal(a.source, 'BOSS 直聘')
  assert.equal(a.url, 'https://www.zhipin.com/job_detail/ab12_CD-34~.html')
  assert.equal(a.description, '开发和优化面向企业的智能体。')
  assert.equal(a.title, 'AI 应用工程师')
  assert.equal(a.company, '示例科技')
  assert.equal(a.salary, '14-22K·13薪')
  assert.equal(a.education, '本科')
  assert.equal(a.experience, '1年以内')
  assert.equal(a.city, '广州')
  assert.equal(a.district, '海珠区·琶洲')
  assert.deepEqual(a.tags, ['Python', '智能体'])
  assert.equal(b.company, '测试公司')
  assert.equal(b.city, '深圳')
  assert.equal(b.district, '南山区')
  assert.equal(b.salary, '200-300元/天')
  assert.equal(b.experience, '在校/应届')
  assert.equal(b.education, '大专及以上')
  assert.equal(b.type, '实习')
  assert.match(b.description, /SQL/)
  assert.doesNotMatch(JSON.stringify(jobs), /securityId|tracking|隐藏|email/)
})

test('页面明确无匹配时返回空数组，布局不明时给出错误', async (t) => {
  const { page } = await fixture(t, '<main><div class="no-data">没有找到相关职位</div></main>')
  await page.goto('https://www.zhipin.com/web/geek/jobs')
  assert.deepEqual(await readVisibleJobs(page), [])
  await page.setContent('<main><div hidden class="no-data">没有找到相关职位</div>无法识别</main>')
  await assert.rejects(readVisibleJobs(page, { timeoutMs: 100 }), /未能识别/)
})

test('跳转后、等待中和提取前的验证信号均直接向上传递', async (t) => {
  const { page } = await fixture(t, current)
  for (const stop of [1, 2, 3, 4]) {
    const interrupted = new Error('模拟验证')
    let checks = 0
    const guard = async () => {
      if (++checks === stop) throw interrupted
    }
    await assert.rejects(
      searchVisibleJobs(page, { keyword: '开发', city: '深圳', guard }),
      (e) => e === interrupted,
    )
    assert.equal(checks, stop)
  }
})

test('拒绝联系方式和缺失 guard 的搜索，不打开任何页面', async (t) => {
  const { page, urls } = await fixture(t, current)
  await assert.rejects(
    searchVisibleJobs(page, { keyword: 'me@example.org', guard: async () => {} }),
    /联系方式/,
  )
  await assert.rejects(searchVisibleJobs(page, { keyword: '开发' }), /验证/)
  assert.equal(urls.length, 0)
})

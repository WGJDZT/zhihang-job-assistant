import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fetchMailJobs, mailEntries as data } from '../server/mailjobs.mjs'
import { parsePosting, searchUniversity } from '../server/mailjobs-nankai.mjs'

const today = '2026-12-24'
const fixture = [
  '<div class="title1"><a>业务分析工程师</a><p class="salary">10000-15000元</p></div>',
  '<div class="company"><a>示例企业</a></div>',
  '<div><span>职位投递邮箱：</span>careers@example.com</div>',
  '<div><span>工作地域：</span>广东省</div><div><span>学历要求：</span>本科 / 硕士研究生</div>',
  '<div>发布时间：2026-12-22</div>',
  '<div class="zpnr"><p>* 职位描述：</p><p>工作地点：广州</p>',
  '<p>参与业务分析与团队协作，使用 SQL 处理运营数据，为产品经理提供数据支持，负责日常分析工作。</p>',
  '<p>截止日期：2027-01-01</p></div>',
  '<div class="footer">咨询邮箱 support@example.com</div>',
].join('')

test('精选岗位的链接、投递地址和主题完整，岗位编号不重复', () => {
  assert.equal(new Set(data.map((job) => job.id)).size, data.length)
  assert.ok(data.length)
  for (const job of data) {
    assert.match(job.id, /^[a-z0-9-]+$/)
    assert.equal(new URL(job.url).protocol, 'https:')
    assert.match(job.email, /^[\w.+-]+@[\w.-]+\.[A-Za-z]+$/)
    assert.match(job.verifiedAt, /^\d{4}-\d{2}-\d{2}$/)
    assert.ok(job.company && job.title && job.city && job.description && job.source)
    if (job.subjectTemplate) {
      assert.match(job.subjectTemplate, /\{title\}/)
      assert.doesNotMatch(job.subjectTemplate.replace(/\{(title|name|city|company)\}/g, ''), /[{}\r\n]/)
    }
  }
})

test('仅采集显式投递邮箱，保留招聘原文和截止日期', () => {
  const job = parsePosting(fixture, '12345', today)
  assert.equal(job.email, 'careers@example.com')
  assert.equal(job.salary, '10-15K')
  assert.equal(job.city, '广州')
  assert.equal(job.education, '本科 / 硕士')
  assert.equal(job.deadline, '2027-01-01')
  assert.doesNotMatch(job.description, /咨询邮箱|<[^>]+>/)
  assert.equal(job.url, 'https://career.nankai.edu.cn/correcruit/content/id/12345.html')
})

test('排除过期、多收件人、有额外材料或只接受网申的公告', () => {
  for (const bad of [
    fixture.replace('职位投递邮箱', '职位咨询邮箱'),
    fixture.replace('careers@example.com', 'a@example.org,b@example.org'),
    fixture.replace('2027-01-01', '2026-12-02'),
    fixture.replace('2027-01-01', '2027-02-31'),
    fixture.replace('2027-01-01', '本月月底'),
    fixture.replace('工作地点', '邮件标题'),
    fixture.replace('工作地点', '附上成绩单'),
    fixture.replace('工作地点', '只接受网申'),
    fixture.replace('工作地点', '另发一份到 contact@example.com '),
  ])
    assert.equal(parsePosting(bad, '12345', today), null)
  assert.equal(parsePosting(fixture, 'https://another.example/', today), null)
})

test('查询关键词和省份筛选，多个检索词共享的岗位仅请求一次', async () => {
  const requests = []
  const read = async (url) => {
    requests.push(new URL(url))
    if (!url.includes('index.html')) return fixture
    return [
      '招聘信息<input name="keywords">',
      '<li><div class="date"><span class="day">22</span><span class="year">2026.12</span></div>',
      '<a href="/correcruit/content/id/12345.html">业务分析工程师</a></li>',
      '<li><div class="date"><span class="day">22</span><span class="year">2025.01</span></div>',
      '<a href="/correcruit/content/id/12346.html">业务分析工程师</a></li>',
    ].join('')
  }
  const result = await searchUniversity({
    keywords: ['业务分析', '分析'],
    city: '广州',
    read,
    today,
    existing: new Set(),
  })
  assert.equal(result.jobs.length, 1)
  assert.equal(result.failures, 0)
  assert.equal(requests.length, 3)
  assert.equal(requests[0].searchParams.get('keywords'), '业务分析')
  assert.equal(requests[0].searchParams.get('sel_area'), '19')
  assert.ok(requests.every((url) => url.hostname === 'career.nankai.edu.cn'))
})

test('网络失败时保留上次核对日期，不把无法连接报告为下架', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('offline')
  })
  const { jobs, sources, removedIds } = await fetchMailJobs({ keywords: ['AI应用'], city: '广州' })
  assert.ok(jobs.length > 1)
  assert.ok(
    jobs.every(
      (j) => j.city.includes('广州') && j.verifiedAt === data.find((e) => e.id === j.id).verifiedAt,
    ),
  )
  assert.ok(sources.every((s) => s.error))
  assert.deepEqual(removedIds, [])
})

test('不转发邮箱或电话形式的关键词，招聘地址变更时停用旧记录', async (t) => {
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url) => {
    requests.push(url)
    if (url.includes('jienor.com')) return new Response('AI工程师 投递邮箱 jobs@example.com')
    return new Response('', { status: 503 })
  })
  const { jobs, removedIds } = await fetchMailJobs({
    keywords: ['name@example.org', '13000000000', '杰诺科技'],
  })
  assert.equal(jobs.length, 0)
  assert.deepEqual(removedIds, ['mail-jienor-ai'])
  assert.equal(requests.length, 2)
  assert.ok(requests.every((url) => !/example.org|13000000000/.test(url)))
})

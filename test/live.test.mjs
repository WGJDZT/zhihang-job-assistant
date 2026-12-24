import test from 'node:test'
import assert from 'node:assert/strict'
import { fetchLiveJobs } from '../server/live.mjs'

function platform(jobId, jobName, changes = {}) {
  return {
    jobId,
    jobName,
    recName: '测试企业',
    lowMonthPay: 12,
    highMonthPay: 18,
    areaCodeName: '广东',
    degreeName: '本科及以上',
    major: '计算机类',
    publishDate: Date.UTC(2026, 11, 22, 16, 30),
    ...changes,
  }
}

const detail = (content, city = '广州') => `
  [<span>全职</span>]
  <div class="site-tag">广东省${city}市</div>
  <div class="jobdetail-box"><div class="mainContent">${content}</div></div>
  <div class="con-right fr">招聘邮箱：other@example.com</div>
`

test('只请求公开关键字和城市，合并高校转发，保留准确链接、薪资、经验和职位详情', async (t) => {
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push(new URL(url))
    assert.equal(options.redirect, 'error')
    if (url.includes('jobslist'))
      return Response.json({
        flag: true,
        data: {
          list: [
            platform('a', '智能助手开发'),
            platform('b', '智能助手开发'),
            platform('c', '智能助手算法（工作地点：苏州）'),
            platform('d', '数据治理'),
          ],
        },
      })
    if (url.includes('/a/detail'))
      return new Response(
        detail('<p>知识库&nbsp;检索</p><script>不要保留</script><p>简历请投至：hr@example.com</p>'),
      )
    if (url.includes('/d/detail')) return new Response(detail('客户支持邮箱：contact@example.com'))
    return Response.json({
      Code: 200,
      Data: {
        Posts: [
          {
            PostId: '12345',
            RecruitPostName: '智能助手',
            LocationName: '广州',
            Responsibility: '模型调优',
            LastUpdateTime: '2026年5月2日',
            RequireWorkYearsName: '两年以上工作经验',
          },
          { PostId: '12346', RecruitPostName: '开发', LocationName: '深圳' },
          { PostId: '12347', RecruitPostName: '下架职位', LocationName: '广州', IsValid: false },
        ],
      },
    })
  })
  const query = { keywords: ['智能助手', ' 智能助手 ', 'hr@example.com', '12345678901'], city: '广州市' }
  const { jobs, sources } = await fetchLiveJobs(query)
  assert.deepEqual(
    sources.map((s) => s.count),
    [2, 1],
  )
  assert.equal(requests.length, 4)
  assert.equal(
    requests.find((u) => u.pathname.includes('jobslist')).searchParams.get('areaCode'),
    '440100',
  )
  assert.equal(
    requests.find((u) => u.hostname === 'careers.tencent.com').searchParams.get('cityId'),
    '5',
  )
  assert.deepEqual(
    jobs.map((j) => j.id),
    ['ncss-a', 'ncss-d', 'tencent-12345'],
  )
  assert.equal(jobs[0].url, 'https://www.ncss.cn/student/jobs/a/detail.html')
  assert.equal(jobs[0].salary, '12-18K')
  assert.equal(jobs[0].description, '知识库 检索\n简历请投至：hr@example.com')
  assert.equal(jobs[0].email, 'hr@example.com')
  assert.equal(jobs[0].publishedAt, '2026-12-23')
  assert.equal(jobs[1].email, undefined)
  assert.equal(jobs[2].experience, '2年以上')
  assert.equal(jobs[2].publishedAt, '2026-05-02')
  assert.equal(jobs[2].url, 'https://careers.tencent.com/jobdesc.html?postId=12345')
  assert.deepEqual((await fetchLiveJobs(query)).jobs, jobs)
  assert.equal(requests.length, 4)
})

test('单一来源故障仍有另一渠道，详情缺失时保留可查证的列表信息', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url.includes('jobslist'))
      return Response.json({
        flag: true,
        data: { list: [platform('fallback', '运营专员', { lowMonthPay: 0, highMonthPay: 0 })] },
      })
    return new Response(null, { status: 503 })
  })
  const { jobs, sources } = await fetchLiveJobs({ keywords: ['运营专员'], city: '广州' })
  assert.equal(jobs.length, 1)
  assert.equal(jobs[0].salary, '面议')
  assert.equal(jobs[0].description, '专业要求：计算机类')
  assert.equal(jobs[0].email, undefined)
  assert.ok(sources[1].error)
})

test('主动取消、空输入或包含个人联系方式时不发请求', async (t) => {
  const spy = t.mock.method(globalThis, 'fetch', async () => new Response())
  const result = await fetchLiveJobs({ keywords: ['模型开发'], signal: AbortSignal.abort() })
  assert.deepEqual(result.jobs, [])
  assert.ok(result.sources.every((s) => s.error))
  assert.deepEqual((await fetchLiveJobs({ keywords: ['', 'user@example.com', '12345678900'] })).jobs, [])
  assert.equal(spy.mock.callCount(), 0)
})

test('全国检索保留详情中的城市，精准城市筛选去除错误标注', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url.includes('jobslist'))
      return Response.json({ flag: true, data: { list: [platform('region', '技术助理')] } })
    if (url.includes('detail')) return new Response(detail('熟悉 Python', '深圳'))
    return Response.json({ Code: 200, Data: { Posts: [] } })
  })
  const all = await fetchLiveJobs({ keywords: ['技术助理'], city: '全国' })
  assert.equal(all.jobs[0].city, '深圳')
  const city = await fetchLiveJobs({ keywords: ['技术助理'], city: '广州' })
  assert.deepEqual(city.jobs, [])
})

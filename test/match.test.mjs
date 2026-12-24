import assert from 'node:assert/strict'
import test from 'node:test'
import { analyzeResume, matchJob } from '../server/match.mjs'

const now = new Date(2025, 10, 15)
const sample = [
  '浙江省杭州市',
  '林   子   夏',
  '教育背景',
  '2020.09~2024.07        星桥示例大学     信息工程       本科学位',
  '工作经历',
  '2024.02~至今         示例科技有限公司       Ai应用工程师',
  '2024.08.01-至今    智能问答项目    项目负责人',
  '项目经历',
  '2018.03~2024.01    校园实践',
  '使用 Python、SQL 开发智能体、工作流、RAG、提示词、知识库、LLM；英语四级。',
].join('\n')
const profile = analyzeResume(sample, '个人简历.docx', now)
const ideal = {
  title: 'AI 应用开发工程师',
  city: '杭州',
  experience: '1-3年',
  education: '本科及以上',
  type: '全职',
  description: 'Python、Agent、RAG、Prompt、大模型与知识库。',
}

test('extracts names, education, direction, skills and dates across Word paragraphs', () => {
  assert.deepEqual(
    [profile.name, profile.city, profile.education, profile.school, profile.major, profile.role],
    ['林子夏', '杭州', '本科', '星桥示例大学', '信息工程', 'AI应用工程师'],
  )
  assert.equal(profile.graduationYear, 2024)
  assert.equal(profile.graduated, true)
  assert.equal(profile.years, 1.7)
  assert.deepEqual(profile.keywords, ['AI应用', '智能体', '大模型', 'AI产品'])
  for (const skill of ['Agent', 'RAG', '大模型', 'Prompt', '工作流', 'Python', 'SQL', 'CET-4']) {
    assert.ok(profile.skills.includes(skill), skill)
  }
})

test('never forwards names, employers, email, or free text as search keywords', () => {
  const result = analyzeResume(
    '姓名：徐云\n求职意向：联系 hiring@example.org\n星桥示例有限公司\n联系方式 13800000000\n非职业信息',
  )
  assert.deepEqual(result.keywords, [])
  assert.equal(result.years, null)
  const query = analyzeResume(
    '姓名：徐云\n求职意向：Java后端开发工程师 hiring@example.org\n现居深圳\n期望城市：武汉\n熟悉 Java、Spring Boot。',
  )
  assert.equal(query.role, '后端开发工程师')
  assert.equal(query.city, '武汉')
  assert.equal(query.name, '徐云')
  assert.equal(query.keywords[0], 'Java开发')
  assert.doesNotMatch(query.keywords.join(''), /徐云|example|@|武汉/)
})

test('deduplicates overlapping employment and excludes internships, degrees and projects', () => {
  const result = analyzeResume(
    [
      '实习经历',
      '2018.02~2018.09 样例公司实习',
      '工作经历',
      '2020年05月 至 2022年05月 甲公司',
      '2020年05月 至 2022年05月 甲公司',
      '2021-05 - 2023-05 乙公司',
      '2024/01~2024/07 丙公司',
      '项目经历',
      '2019.10-至今 实验项目',
    ].join('\n'),
    '简历-林子夏.pdf',
    now,
  )
  assert.equal(result.years, 3.5)
  assert.equal(result.name, '林子夏')
  assert.equal(analyzeResume('尚无工作经验，应届毕业生').years, 0)
  assert.equal(analyzeResume('具备 3.5 年工作经验').years, 3.5)
})

test('a direct fit ranks ahead of unrelated positions, sparse titles and weak skill overlap', () => {
  const result = matchJob(profile, ideal)
  assert.equal(result.score, 100)
  assert.deepEqual(result.missing, [])
  const other = matchJob(profile, {
    ...ideal,
    title: '财务会计',
    description: '熟练使用金蝶和 Excel，负责审计和出纳。',
  })
  assert.ok(other.score < 35)
  assert.ok(other.missing.includes('金蝶'))
  assert.ok(result.score > matchJob(profile, { ...ideal, description: 'Python' }).score)
  assert.ok(result.score > matchJob(profile, { ...ideal, description: 'Python，Rust 和 Java' }).score)
})

test('explicit minimums, student status and graduation cohorts affect ranking and explanations', () => {
  for (const [job, warning] of [
    [{ education: '博士及以上' }, /博士/],
    [{ experience: '五年以上' }, /5年/],
    [{ description: ideal.description + '仅限在读本科生。' }, /在读/],
    [{ title: ideal.title + '（2025届）' }, /2025届/],
    [{ experience: '未注明', description: ideal.description + '要求3-5年相关工作经验。' }, /3年/],
  ]) {
    const result = matchJob(profile, { ...ideal, ...job })
    assert.match(result.reasons.join(''), warning)
    assert.ok(result.score <= 80, JSON.stringify(result))
  }
  const both = matchJob(profile, {
    ...ideal,
    title: ideal.title + '（2024/2025届）',
    type: '全职 / 实习',
  })
  assert.equal(both.score, 100)
  const certificate = matchJob(profile, { ...ideal, description: ideal.description + '需通过 CET-6。' })
  assert.ok(certificate.missing.includes('CET-6'))
  assert.ok(certificate.score < 90)
})

test('degree and programming language alternatives only need to be satisfied once', () => {
  for (const alternatives of ['Python、JavaScript、Java 或 Go', 'Java、Python 等至少一种语言']) {
    const result = matchJob(profile, {
      ...ideal,
      education: '硕士 / 本科',
      description: ideal.description + '需掌握 ' + alternatives + '。',
    })
    assert.deepEqual(result.missing, [])
    assert.equal(result.score, 100)
  }
})

test('preferred cities have equal weight, overriding the resume city without excluding other places', () => {
  const preferred = { ...profile, preferredCities: ['广州市', '深圳'] }
  const guangzhou = matchJob(preferred, { ...ideal, city: '广州' })
  const shenzhen = matchJob(preferred, { ...ideal, city: '广东省深圳市' })
  const elsewhere = matchJob(preferred, ideal)
  assert.equal(guangzhou.score, shenzhen.score)
  assert.equal(guangzhou.score, elsewhere.score + 5)
  assert.equal(elsewhere.breakdown.find((b) => b.label === '工作地点').value, 0)
  assert.match(guangzhou.reasons.join(''), /广州.*优先/)
  assert.match(shenzhen.reasons.join(''), /深圳.*优先/)
  assert.match(elsewhere.reasons.join(''), /不在优先城市/)
  assert.equal(
    matchJob({ ...profile, preferredCities: ['深圳'] }, { ...ideal, city: '广州' }).score,
    elsewhere.score,
  )
  assert.equal(matchJob({ ...profile, preferredCities: [] }, ideal).score, 100)
  assert.equal(matchJob(preferred, { ...ideal, city: '全国远程' }).score, 100)
})

test('skill badges follow the title, description and remaining tags, including aliases', () => {
  const result = matchJob(profile, {
    ...ideal,
    title: '智能体工作流开发',
    description: 'SQL 和提示词优化，Python、RAG 与 Agent。',
    tags: ['LLM', '知识库', '智能体'],
  })
  assert.deepEqual(result.matched, [
    'Agent',
    '工作流',
    'SQL',
    'Prompt',
    'Python',
    'RAG',
    '大模型',
    '知识库',
  ])
})

test('supports non-AI career paths, gives bounded integer scores and traceable breakdowns', () => {
  const product = analyzeResume(
    '意向岗位：前端开发工程师\nJavaScript TypeScript React.js HTML5 CSS3\n3年工作经验',
  )
  assert.equal(product.role, '前端开发工程师')
  assert.ok(!product.skills.includes('Java'))
  const technical = { ...ideal, title: '前端工程师', description: 'React、TypeScript、HTML、JS、CSS' }
  assert.ok(matchJob(product, technical).score > matchJob(product, ideal).score)
  for (const person of [{}, product, profile])
    for (const job of [{}, ideal, technical]) {
      const result = matchJob(person, job)
      assert.ok(result.reasons.length >= 2 && result.reasons.length <= 4)
      assert.ok(
        result.breakdown.every(
          ({ value, max }) => Number.isInteger(value) && value >= 0 && value <= max,
        ),
      )
      assert.equal(
        result.breakdown.reduce((sum, s) => sum + s.max, 0),
        100,
      )
      assert.equal(
        result.breakdown.reduce((sum, s) => sum + s.value, 0),
        result.score,
      )
    }
})

import assert from 'node:assert/strict'
import test from 'node:test'
import { matchJob } from '../server/match.mjs'

const person = {
  role: '数据分析师',
  education: '本科',
  years: 1.5,
  graduationYear: 2024,
  graduated: true,
  preferredCities: ['广州', '深圳'],
  skills: ['SQL', 'Python'],
}

function check(job, profile = person) {
  const result = matchJob(profile, { title: '数据分析师', ...job })
  assert.equal(
    result.score,
    result.breakdown.reduce((sum, item) => sum + item.value, 0),
  )
  assert.ok(
    result.breakdown.every(
      ({ value, max }) => Number.isInteger(value) && value >= 0 && value <= max,
    ),
  )
  const flags = [...result.blockers, ...result.cautions]
  assert.equal(new Set(flags).size, flags.length)
  return result
}

test('明确不符的最低学历、年限、届别和在读条件分别标记，缺少资料只提示核实', () => {
  const job = {
    education: '硕士及以上',
    experience: '3-5年',
    description: '仅限2026/2027届，必须为在校生。',
  }
  const result = check(job)
  assert.deepEqual(result.blockers, ['需硕士学历', '需 3 年经验', '限 2026、2027 届', '限在校生'])
  assert.deepEqual(result.cautions, [])
  const unknown = check(job, { role: person.role })
  assert.deepEqual(unknown.blockers, [])
  assert.deepEqual(unknown.cautions, [
    '学历待核实',
    '经验年限待核实',
    '毕业届别待核实',
    '在读状态待核实',
  ])
  assert.deepEqual(check({}).cautions, [])
  assert.deepEqual(
    check(job, { ...person, education: '博士', years: 3, graduated: false, graduationYear: 2026 })
      .blockers,
    [],
  )
})

test('工作经验按最低年限比较，可选区间、只写上限和允许应届都保留', () => {
  for (const experience of [
    '3-5年或1-3年',
    '一年至三年',
    '1年以内',
    '两年以下',
    '应届生或3年',
    '经验不限',
    '2026年毕业',
  ]) {
    assert.deepEqual(check({ experience }).blockers, [], experience)
  }
  for (const [job, years] of [
    [{ experience: '两年以上' }, 2],
    [{ experience: '３ ～ ５年，五年以上优先' }, 3],
    [{ experience: '未注明', description: '须具备3年以上工作经验，其中1年SQL开发经验。' }, 3],
    [{ description: '工作经验：2.5年以上' }, 2.5],
    [{ description: '要求3年工作经验，不接受应届生' }, 3],
  ]) {
    assert.deepEqual(check(job).blockers, ['需 ' + years + ' 年经验'], JSON.stringify(job))
  }
  assert.deepEqual(check({ experience: '1年' }, { ...person, years: 0 }).blockers, ['需 1 年经验'])
  assert.deepEqual(
    check({ experience: '3年', description: '3年工作经验或1年相关开发经验' }).blockers,
    [],
  )
  assert.deepEqual(check({ description: '1年或3年以上工作经验' }).blockers, [])
})

test('优先或加分不形成门槛，原文可以纠正卡片截断的偏好标签', () => {
  const base = check({ description: '熟悉SQL。' })
  for (const job of [
    { education: '硕士优先', experience: '3年以上为佳' },
    { education: '硕士', experience: '3年', description: '硕士学历优先，3年工作经验加分。' },
    { description: '2026届优先，在读学生优先，通过 CET-6 更佳。' },
    { description: '无需硕士学历，不要求5年经验，熟悉Java优先。' },
  ]) {
    const result = check({ ...job, description: '熟悉SQL。' + (job.description || '') })
    assert.deepEqual(result.blockers, [])
    assert.deepEqual(result.cautions, [])
    assert.deepEqual(result.breakdown, base.breakdown)
    assert.deepEqual(result.missing, base.missing)
  }
  assert.deepEqual(
    check({ education: '本科及以上（硕士优先）' }, { ...person, education: '大专' }).blockers,
    ['需本科学历'],
  )
  assert.deepEqual(check({ description: '学历要求：硕士及以上，博士优先。' }).blockers, [
    '需硕士学历',
  ])
})

test('不把不限、专业名称、普通技能差距或非优先城市当作硬性条件', () => {
  const job = { education: '学历不限', experience: '经验不限', city: '杭州' }
  const result = check({ ...job, description: '硕士学历优先，3年以上经验优先，需精通Java。' })
  assert.ok(result.missing.includes('Java'))
  assert.deepEqual(result.blockers, [])
  assert.deepEqual(result.cautions, [])
  const neutral = { title: '管培生' }
  assert.deepEqual(
    check({ ...neutral, description: '专业要求：数据分析、机器学习' }),
    check(neutral),
  )
  assert.deepEqual(check({ education: '本科 / 硕士均可' }).blockers, [])
  assert.deepEqual(check({ education: '硕士及以下' }).blockers, [])
  assert.deepEqual(
    check({ education: '本科 / 硕士均可' }, { ...person, education: '大专' }).blockers,
    ['需本科学历'],
  )
})

test('多届范围包含中间年份，普通提及、意向与不限届别不误排', () => {
  for (const job of [
    { title: '数据分析师（2023-2025届）' },
    { description: '仅招23、24、25届毕业生' },
    { description: '团队中有2025届校招生。' },
    { title: '数据分析师（2025届优先）' },
    { description: '面向2026届及以前毕业生' },
    { description: '不限于2026届毕业生。' },
  ]) {
    assert.deepEqual(check(job).blockers, [], JSON.stringify(job))
  }
  assert.deepEqual(check({ title: '数据分析师（26届）' }).blockers, ['限 2026 届'])
  assert.deepEqual(check({ description: '招聘对象：2025届、2027届毕业生' }).blockers, [
    '限 2025、2027 届',
  ])
})

test('普通实习不扣岗位方向分，写明仅限在读才标记，接受毕业生时无需提示', () => {
  const internship = { type: '实习' }
  const result = check(internship)
  assert.deepEqual(result.blockers, [])
  assert.deepEqual(result.cautions, ['实习资格待确认'])
  assert.deepEqual(result.breakdown, check({ type: '全职' }).breakdown)
  for (const description of ['限在校生', '只招在读本科生', '必须为在校大学生']) {
    assert.deepEqual(check({ ...internship, description }).blockers, ['限在校生'], description)
  }
  for (const job of [
    { experience: '在校/应届' },
    { description: '在校生或应届生均可' },
    { description: '接受已毕业人员' },
    { description: '不限在校生，往届生也可' },
  ]) {
    const assessed = check({ ...internship, ...job })
    assert.deepEqual(assessed.blockers, [])
    assert.deepEqual(assessed.cautions, [])
  }
})

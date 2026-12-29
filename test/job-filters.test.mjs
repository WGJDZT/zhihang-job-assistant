import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  monthlySalary,
  minExperience,
  preferenceTest,
  standard,
  cleanPrefs,
} from '../src/job-filters.js'

test('以月薪下限比较不同单位，区分年薪、日薪、时薪和额外薪资月数', () => {
  for (const [text, expect] of [
    ['18-25K·13薪', 18],
    ['12k-1.8万/月', 12],
    ['1.5-2.5万/月', 15],
    ['8千-1.5万', 8],
    ['24-36万/年', 20],
    ['年薪 18万元', 15],
    ['8000-12,000元/月', 8],
    ['10000元以上', 10],
    ['300元/天', 0],
    ['1500元/次', 0],
    ['50元/小时', 0],
    ['面议', 0],
    ['20K以下', 0],
    ['', 0],
  ])
    assert.equal(monthlySalary(text), expect, text)
})
test('用经验区间下限判断，应届和未注明分开', () => {
  for (const [text, n] of [
    ['1-3年', 1],
    ['3年及以上', 3],
    ['10年以上', 10],
    ['在校/应届', 0],
    ['1年以内', 0],
    ['经验不限', 0],
    ['未注明', null],
  ])
    assert.equal(minExperience(text), n, text)
})
test('筛选条件叠加，未确认的投递、年限、实习、公司及职位排除', () => {
  const j = { title: 'AI 工程师', company: '晨光示例', experience: '1-3年', salary: '15-20K' }
  const match = preferenceTest({
    ...standard,
    years: 1,
    salary: 15,
    kind: '排除实习和兼职',
    block: '测试，ＢＰＯ、Sales\n夜班',
    pending: true,
  })
  assert.ok(match(j, false))
  assert.equal(match(j, true), false)
  for (const change of [
    { title: 'AI实习' },
    { company: 'BPO 示例公司' },
    { title: 'sales' },
    { title: '测试岗' },
    { title: '工程师(夜班)' },
    { salary: '12-30K' },
    { experience: '未注明' },
    { experience: '3-5年' },
  ])
    assert.equal(match({ ...j, ...change }, false), false)
  assert.ok(preferenceTest(standard)({ ...j, experience: '未注明', salary: '面议' }, true))
})
test('异常偏好自动还原，避免打开后所有岗位消失', () => {
  assert.deepEqual(
    cleanPrefs({ kind: 'xxx', salary: -1, years: '0', minimum: 500, block: ['user'], pending: 1 }),
    standard,
  )
  assert.deepEqual(cleanPrefs(null), standard)
})

test('游客筛选岗位学历，区分不限制学历、未注明和最低接受学历', () => {
  const testDegree = (degree, education) => preferenceTest(cleanPrefs({ degree }))({ education })
  assert.ok(testDegree('本科', '本科及以上，硕士优先'))
  assert.ok(!testDegree('本科', '硕士'))
  assert.ok(testDegree('未注明', ''))
  assert.ok(testDegree('学历不限', '不限'))
  assert.ok(!testDegree('学历不限', '未注明'))
  assert.ok(testDegree('大专', '专科及以上'))
  assert.ok(testDegree('博士', '博士研究生'))
  assert.ok(testDegree('', '硕士'))
})

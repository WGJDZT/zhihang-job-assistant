import assert from 'node:assert/strict'
import test from 'node:test'
import { assertNoName, resolveTerms, splitTerms } from '../shared/job-terms.mjs'

test('推荐词按原顺序优先，自定义词保留短语并按全半角、大小写和空格去重', () => {
  const suggested = ['AI应用', '智能体', '数据分析']
  const picked = ['数据分析', 'AI应用']
  const custom = splitTerms(
    'ＡＩ 应用，  Product   Manager、product manager, 数据分析\r\nC++ 开发；.NET Core; \n',
  )
  assert.deepEqual(resolveTerms(suggested, picked, custom), [
    'AI应用',
    '数据分析',
    'Product Manager',
    'C++ 开发',
    '.NET Core',
  ])
  assert.deepEqual(picked, ['数据分析', 'AI应用'])
  assert.deepEqual(resolveTerms(suggested), suggested)
  assert.deepEqual(resolveTerms(suggested, [], ['测试开发']), ['测试开发'])
  assert.deepEqual(resolveTerms([], undefined, ['产品经理']), ['产品经理'])
  assert.deepEqual(resolveTerms([], [], []), [])
})

test('支持常用开发语言、框架、版本号和带符号的职位词', () => {
  const jobs = [
    'C++/.NET',
    'C#工程师',
    'ASP.NET Core',
    'Node.js 开发',
    'Vue.js',
    'UI/UX',
    '3D模型师',
    'R&D',
    '电话销售',
    '微信小程序开发',
  ]
  assert.deepEqual(resolveTerms([], [], jobs), jobs)
})

test('姓名不随职位词发送，短姓和常见技术词不误伤', () => {
  assert.throws(() => assertNoName(['李 明 数据分析'], '李明'), /个人信息/)
  assert.throws(() => assertNoName(['小明测试'], '小明'), /个人信息/)
  assert.throws(() => assertNoName(['ALICE WU Product Manager'], 'Alice Wu'), /个人信息/)
  assert.throws(() => assertNoName(['AliceWu 运营'], 'Alice Wu'), /个人信息/)
  const jobs = ['AI开发', 'Java', 'Linux', '数据分析', '王者游戏运营']
  for (const name of ['王', 'AI', 'Java', 'Li', '数据', '']) {
    assert.deepEqual(assertNoName(jobs, name), jobs)
  }
})

test('先去重再限制 10 个，超限、陈旧推荐词与非法输入全部明确拒绝', () => {
  const ten = Array.from({ length: 10 }, (_, i) => '产品岗' + i)
  assert.deepEqual(resolveTerms(ten, undefined, ten), ten)
  assert.throws(() => resolveTerms(ten, undefined, ['算法']), /11 个职位词，最多 10 个/)
  assert.throws(() => resolveTerms(ten, ['算法']), /职位词/)
  assert.throws(() => resolveTerms(ten, null), /职位词/)
  assert.throws(() => resolveTerms([], [], '产品经理'), /职位词/)
  assert.throws(() => resolveTerms([], [], ['测'.repeat(41)]), /40 个字符/)
})

test('拦截联系方式、分隔或全角号码、网址和多行粘贴，提示不回显输入', () => {
  const rejected = [
    null,
    '',
    '  ',
    'test@example.org',
    '邮箱 test＠example',
    '手机号 １３８００００００００',
    '+86 138-0000-0000',
    '测试 (020) 1234 5678',
    '一三八零零零零零零零零',
    '微信号 test_user',
    'VX abc123',
    'QQ 12345',
    '身份证 123456',
    'https://example.com',
    'example.com',
    'ｅｘａｍｐｌｅ．ｎｅｔ',
    '例子.中国',
    'node.js.example',
    'file:///demo',
    '张某\n目标职位',
    '开发\u200b工程师',
    '1234',
  ]
  for (const value of rejected) {
    assert.throws(() => resolveTerms(['开发'], undefined, ['产品', value]), /个人信息/)
    assert.throws(() => resolveTerms([value]), /个人信息/)
  }
  assert.throws(
    () => resolveTerms([], [], ['abc@example.org']),
    (e) => !e.message.includes('abc'),
  )
})

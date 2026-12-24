import assert from 'node:assert/strict'
import test from 'node:test'
import { analyzeResume } from '../server/match.mjs'
import { expandKeywords } from '../server/expand-keywords.mjs'

test('AI 应用保留原词顺序并追加六个相关岗位，不改变原评分资料', () => {
  const profile = analyzeResume('求职意向：AI应用工程师\n熟悉 RAG、提示词、智能体和知识库')
  const before = structuredClone(profile)
  const expected = [
    'AI应用',
    '智能体',
    '大模型',
    'AI产品',
    'AIGC',
    'AI运营',
    'AI产品助理',
    '提示词工程师',
    'AI训练师',
    '智能体开发',
  ]
  assert.deepEqual(expandKeywords(profile), expected)
  assert.deepEqual(expandKeywords({ keywords: before.keywords }), expected)
  assert.deepEqual(profile, before)
})

test('职业方向优先，提到 AI 工具也不会给其他求职方向追加 AI 岗位', () => {
  for (const [role, term] of [
    ['前端开发工程师', 'Web前端'],
    ['Java后端开发工程师', '服务端开发'],
    ['数据分析师', '经营分析'],
    ['财务会计', '财务专员'],
    ['嵌入式工程师', '固件工程师'],
  ]) {
    const p = analyzeResume('求职意向：' + role + '\n曾使用智能体、提示词和大模型')
    const words = expandKeywords(p)
    assert.deepEqual(words.slice(0, p.keywords.length), p.keywords)
    assert.ok(words.includes(term), role)
    assert.doesNotMatch(words.join(' '), /AI|智能体|大模型|提示词/i)
  }
})

test('按大小写、全半角与首尾空白去重，每次最多十个词', () => {
  const expanded = expandKeywords({
    role: 'AI应用工程师',
    keywords: ['ＡＩ应用', 'ai应用 ', '智能体', '大模型', 'AI产品', 'aigc', 'AIGC', ' RAG '],
  })
  assert.deepEqual(expanded.slice(0, 6), ['AI应用', '智能体', '大模型', 'AI产品', 'aigc', 'RAG'])
  assert.equal(expanded.length, 10)
  assert.equal(new Set(expanded.map((s) => s.toLowerCase())).size, 10)
})

test('不将个人信息、自由文本或技能原文拼入查询，未知方向不猜测', () => {
  const p = analyzeResume('姓名：李明\n求职意向：数据分析师\n电话 13800000000\nabc@example.org')
  const expected = expandKeywords(p)
  assert.doesNotMatch(expected.join(' '), /李明|电话|138|@|example/)
  const extras = ['李明', '13800000000', '电话 13800000000', 'abc＠example.org', 'C:/a.docx', null]
  assert.deepEqual(expandKeywords({ ...p, keywords: [...p.keywords, ...extras] }), expected)
  assert.deepEqual(expandKeywords({ keywords: ['智能体'], skills: ['李明'] }), ['智能体'])
  assert.deepEqual(expandKeywords({ role: 'AI应用工程师', keywords: [] }), [])
  assert.deepEqual(expandKeywords({ keywords: 'abc@example.org' }), [])
  assert.deepEqual(expandKeywords(), [])
})

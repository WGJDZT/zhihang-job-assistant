import assert from 'node:assert/strict'
import { test } from 'node:test'
import { remainingJobs, reviewBatch } from '../src/batch-review.js'

const job = (id, company, score) => ({ id, company, score })
const ids = (items) => items.map((item) => item.id)

test('同名公司只在用户选择后保留最高分，同分取当前顺序最靠前的岗位', () => {
  const jobs = [
    job('a', '示例Ａ（广州）', 62),
    job('b', '青谷', 93),
    job('c', '  示例a(广州) ', 87),
    job('d', '示例A(广州)', 87),
    job('e', '青谷', 55),
    job('f', '青谷科技', 88),
    job('g', '示例A(深圳)', 60),
  ]
  const original = structuredClone(jobs)
  const r = reviewBatch(jobs)
  assert.equal(r.companies, 4)
  assert.equal(r.repeatedCompanies, 2)
  assert.deepEqual(r.repeated, new Set(['a', 'b', 'c', 'd', 'e']))
  assert.deepEqual(remainingJobs(jobs, []), original)
  assert.deepEqual(ids(remainingJobs(jobs, [r.lower])), ['b', 'c', 'f', 'g'])
  assert.deepEqual(jobs, original)
})

test('匿名、遮挡、缺失的公司名不会跨岗位合并，也不命中过往记录', () => {
  const jobs = [
    '',
    null,
    '公司未注明',
    '未知',
    '保密公司',
    '匿名',
    '某公司',
    '示例**',
    '青谷…',
    '-',
  ].flatMap((name, n) => [job(n * 2, name, 1), job(n * 2 + 1, name, 78)])
  const r = reviewBatch(
    jobs,
    jobs.map((j) => ({ company: j.company, status: 'sent' })),
  )
  assert.equal(r.unknown, jobs.length)
  assert.equal(r.repeatedCompanies, 0)
  assert.equal(r.recordedCompanies, 0)
  assert.equal(r.recorded.size, 0)
  assert.deepEqual(r.lower, [])
})

test('跨渠道按公司计算历史，多个同名记录只算一家公司，失败和下线不算', () => {
  const jobs = ['甲', '甲', '乙', '丙', '丁', '戊', '己'].map((company, n) => job(n, company, 80))
  const records = [
    { company: '甲', status: 'greeted' },
    { company: '甲', status: 'resumeSent' },
    { company: '乙', status: 'sent' },
    { company: '丙', status: 'manual' },
    { company: '丁', status: 'closed' },
    { company: '戊', status: 'failed' },
    { company: '庚', status: 'existing' },
  ]
  const r = reviewBatch(jobs, records)
  assert.equal(r.recordedCompanies, 3)
  assert.deepEqual(r.recorded, new Set([0, 1, 2, 3]))
  assert.deepEqual(ids(remainingJobs(jobs, [[...r.recorded]])), [4, 5, 6])
})

test('回执未明的同名公司计入需复核的投递记录', () => {
  const result = reviewBatch(
    [job('a', '甲', 81), job('b', '乙', 79)],
    [
      { company: '甲', status: 'failed', needsReview: true },
      { company: '乙', status: 'failed', needsReview: false },
    ],
  )
  assert.deepEqual([...result.recorded], ['a'])
})

test('缩减和撤销仅作用于当前选择，全部排除不会自动回补其他岗位', () => {
  const jobs = [job(1, '甲', 80), job(2, '乙', 45), job(3, '甲', 90), job(4, '乙', 68)]
  const records = [
    { company: '甲', status: 'waiting' },
    { company: '乙', status: 'sent' },
  ]
  const edits = [[3]]
  const current = () => remainingJobs(jobs, edits)
  edits.push(reviewBatch(current()).lower)
  assert.deepEqual(ids(current()), [1, 4])
  edits.push([...reviewBatch(current(), records).recorded])
  assert.deepEqual(current(), [])
  edits.pop()
  assert.deepEqual(ids(current()), [1, 4])
  edits.pop()
  assert.deepEqual(ids(current()), [1, 2, 4])
  edits.pop()
  assert.deepEqual(current(), jobs)
})

test('大批次稳定去重，缺少分数的岗位不会挤掉有分岗位', () => {
  const jobs = Array.from({ length: 5000 }, (_, i) =>
    job(i, '示例' + (i % 1000), i < 1000 ? undefined : Math.floor(i / 1000) - 1),
  )
  const r = reviewBatch(jobs)
  assert.equal(r.repeatedCompanies, 1000)
  assert.equal(r.repeated.size, 5000)
  assert.deepEqual(ids(remainingJobs(jobs, [r.lower])), ids(jobs.slice(4000)))
})

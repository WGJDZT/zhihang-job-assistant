import assert from 'node:assert/strict'
import test from 'node:test'
import { progressNames } from '../src/boss-status.js'
import { groups, historyCsv, historyTime, historyView, statusLabel } from '../src/history-utils.js'

const fixture = [
  {
    title: 'AI 应用工程师',
    company: '云朵示例科技',
    city: '深圳',
    source: 'BOSS 直聘',
    status: 'greeted',
    at: new Date(2026, 0, 8, 9, 5).getTime(),
  },
  {
    title: 'ＡＩ产品',
    company: '云朵示例科技',
    city: '广州',
    source: 'BOSS 直聘',
    status: 'waiting',
  },
  { title: 'AI应用工程师', company: '示例制造', city: '广州', source: '官网', status: 'manual' },
  {
    title: 'AI应用工程师',
    company: '云朵示例科技',
    city: '深圳',
    email: 'jobs@example.com',
    status: 'failed',
  },
]

test('每个投递状态仅属于一组，未知状态需核对，不能被当成已投递或可发附件', () => {
  const known = [...Object.keys(progressNames), 'sent', 'manual', 'pending', 'failed']
  assert.deepEqual(groups.flatMap((g) => g.states || []).sort(), [...known].sort())
  const rows = [...known, 'unknown'].map((status) => ({ status }))
  const all = historyView(rows)
  assert.deepEqual(all.counts, { all: 14, follow: 3, review: 4, sent: 3, busy: 3, closed: 1 })
  assert.deepEqual(
    historyView(rows, '', 'sent').rows.map((r) => r.status),
    ['resumeSent', 'sent', 'manual'],
  )
  assert.deepEqual(
    historyView(rows, '', 'review').pending.map((r) => r.status),
    ['resumeReview'],
  )
  assert.equal(statusLabel('unknown'), '状态待核对')
  assert.equal(statusLabel('toString'), '状态待核对')
  assert.equal(statusLabel('failed'), '发送未确认')
  assert.equal(statusLabel('manual'), '手动确认')
})

test('按公司、职位、城市组合搜索，忽略空格、大小写和全半角，保留原始顺序', () => {
  const search = historyView(fixture, ' 云朵   aI ')
  assert.deepEqual(search.rows, [fixture[0], fixture[1], fixture[3]])
  assert.deepEqual(search.pending, [fixture[0], fixture[1]])
  const filtered = historyView(fixture, '深圳 AI应用', 'follow')
  assert.deepEqual(filtered.counts, { all: 2, follow: 1, review: 1, sent: 0, busy: 0, closed: 0 })
  assert.deepEqual(filtered.rows, [fixture[0]])
  assert.deepEqual(filtered.pending, [fixture[0]])
  assert.equal(historyView(fixture, '不存在的岗位').rows.length, 0)
  assert.deepEqual(historyView(fixture, '  ').rows, fixture)
  assert.equal(historyView(fixture, 'example.com').rows.length, 0)
  assert.equal(historyView([], '', 'closed').rows.length, 0)
})

test('CSV 仅导出当前筛选的六列可读字段，排除邮箱、简历文件名、网址、备注和账号', () => {
  const data = [
    {
      ...fixture[0],
      id: 'sensitive-id',
      filename: 'sensitive-name.docx',
      note: 'sensitive-note',
      url: 'https://example.org/private?token=sensitive-token',
      account: 'sensitive-account',
    },
    ...fixture.slice(1),
  ]
  const rows = historyView(data, '深圳').rows
  const csv = historyCsv(rows)
  assert.ok(csv.startsWith('\ufeff"更新时间","岗位","公司","城市","投递渠道","状态"\r\n'))
  assert.match(
    csv,
    /"2026-01-08 09:05","AI 应用工程师","云朵示例科技","深圳","BOSS 直聘","已打招呼"/,
  )
  assert.match(csv, /"邮箱直投","发送未确认"/)
  assert.doesNotMatch(csv, /广州|示例制造|sensitive|@|https:|\.docx|failed|greeted/)
  assert.equal(csv.split('\r\n').length, 4)
  assert.match(historyCsv([fixture[2]]), /"官网申请","手动确认"/)
  assert.equal(historyTime('invalid'), '')
  assert.equal(historyTime(null), '')
})

test('CSV 处理引号、逗号、换行与公式前缀并遮盖异常字段中的联系方式', () => {
  const csv = historyCsv([
    {
      title: '  \uFEFF\t=SUM(1,2)',
      company: '示例"企业",\r\n分部',
      city: '测试\tjobs@example.org',
      status: 'review',
    },
    { title: '１３\n 试验 13800000000', company: 'https://example.org/abc', city: '@x' },
  ])
  assert.ok(csv.includes('"\u0027=SUM(1,2)","示例""企业"", 分部"'))
  assert.doesNotMatch(csv, /example\.org|13800000000/)
  assert.equal(csv.split('\r\n').length, 4)
  for (const prefix of ['=', '+', '-', '@', '＝', '＋', '－', '＠']) {
    const row = historyCsv([{ title: '\u200b \n\t' + prefix + 'cmd' }]).split('\r\n')[1]
    assert.ok(row.includes('"\u0027' + prefix + 'cmd"'))
  }
})

test('超过首屏时，批量核对和导出覆盖全部筛选项且不会波及其他状态', () => {
  const records = Array.from({ length: 125 }, (_, i) => ({ ...fixture[i % 4], id: i }))
  const { rows, pending } = historyView(records, '云朵', 'follow')
  assert.equal(rows.length, 63)
  assert.deepEqual(pending, rows)
  assert.equal(historyCsv(rows).trimEnd().split('\r\n').length, rows.length + 1)
})

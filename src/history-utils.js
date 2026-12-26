import { canCheck, progressNames } from './boss-status.js'
import { channelLabel } from '../shared/portals.mjs'

const labels = {
  ...progressNames,
  manual: '手动确认',
  pending: '发送中',
  sent: '邮件已发送',
  failed: '发送未确认',
}

export function statusLabel(status) {
  return Object.hasOwn(labels, status) ? labels[status] : '状态待核对'
}

export const groups = [
  { id: 'all', name: '全部' },
  { id: 'follow', name: '沟通中', states: ['greeted', 'waiting', 'existing'] },
  { id: 'review', name: '需核对', states: ['review', 'resumeReview', 'failed'] },
  { id: 'sent', name: '已投递', states: ['resumeSent', 'sent', 'manual'] },
  { id: 'busy', name: '处理中', states: ['opening', 'sendingResume', 'pending'] },
  { id: 'closed', name: '已下线', states: ['closed'] },
]
const groupByStatus = new Map(groups.flatMap((g) => (g.states || []).map((s) => [s, g.id])))
const normalize = (text) => text.normalize('NFKC').toLowerCase().replace(/\s+/gu, '')

// Counts follow the search text so a status filter never advertises hidden matches.
export function historyView(records, query = '', group = 'all') {
  const terms = query.trim().split(/\s+/u).filter(Boolean).map(normalize)
  const counts = Object.fromEntries(groups.map((g) => [g.id, 0]))
  const rows = []
  for (const record of records) {
    if (terms.length) {
      const haystack = normalize([record.title, record.company, record.city].join('\n'))
      if (!terms.every((term) => haystack.includes(term))) continue
    }
    const id = groupByStatus.get(record.status) || 'review'
    counts.all++
    counts[id]++
    if (group === 'all' || group === id) rows.push(record)
  }
  return { rows, counts, pending: rows.filter(canCheck) }
}

const pad = (n) => String(n).padStart(2, '0')
export function historyTime(at) {
  if (!at && at !== 0) return ''
  const date = new Date(at)
  if (!Number.isFinite(date.getTime())) return ''
  return [
    [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-'),
    [pad(date.getHours()), pad(date.getMinutes())].join(':'),
  ].join(' ')
}

function csvCell(value) {
  let text = String(value ?? '')
    .replace(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu, ' ')
    .replace(/https?:\/\/\S+|[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, '[已隐藏]')
    .replace(/(?:\+?86[- ]?)?1[3-9]\d(?:[- ]?\d){8}\b/g, '[已隐藏]')
    .trim()
  // Quoting alone does not prevent a spreadsheet from interpreting a formula.
  if (/^[=+@-]/u.test(text.normalize('NFKC').trimStart())) text = "'" + text
  return '"' + text.replaceAll('"', '""') + '"'
}

export function historyCsv(rows) {
  // No filename, account, email address, URL, message text or free-form notes.
  const output = [['更新时间', '岗位', '公司', '城市', '投递渠道', '状态']]
  for (const record of rows) {
    output.push([
      historyTime(record.at),
      record.title,
      record.company,
      record.city,
      channelLabel(record),
      statusLabel(record.status),
    ])
  }
  return '\ufeff' + output.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n'
}

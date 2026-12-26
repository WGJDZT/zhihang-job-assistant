import React, { useMemo, useState } from 'react'
import { ChevronDown, Download, ExternalLink, Search, Send } from 'lucide-react'
import { Company, Empty } from './ui'
import { canCheck } from './boss-status'
import { groups, historyCsv, historyTime, historyView, statusLabel } from './history-utils'
import './history.css'

function download(rows) {
  const csv = new Blob([historyCsv(rows)], { type: 'text/csv;charset=utf-8' })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(csv)
  link.download = '职航-投递记录-' + historyTime(Date.now()).slice(0, 10) + '.csv'
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(link.href), 10000)
}

const pageSize = 40
export function History({ records, retry, back, checkResumes }) {
  const [query, setQuery] = useState('')
  const [group, setGroup] = useState('all')
  const [limit, setLimit] = useState(pageSize)
  const { rows, counts, pending } = useMemo(
    () => historyView(records, query, group),
    [records, query, group],
  )
  const filtered = group !== 'all' || !!query.trim()
  function filter(text, id) {
    setQuery(text)
    setGroup(id)
    setLimit(pageSize)
  }
  return (
    <section className="delivery-history" aria-label="投递记录">
      <div className="sectionbar">
        <div className="titlegroup">
          <h2>投递记录</h2>
          <span className="count" aria-live="polite">
            {filtered ? rows.length + ' / ' + records.length : records.length}
          </span>
        </div>
        {records.length > 0 && (
          <div className="history-actions">
            <label className="search">
              <Search />
              <input
                type="search"
                aria-label="搜索投递记录"
                placeholder="搜索公司、岗位或城市"
                value={query}
                onChange={(e) => filter(e.target.value, group)}
              />
            </label>
            <button
              className="secondary"
              disabled={!rows.length}
              onClick={() => download(rows)}
              title={'导出筛选出的 ' + rows.length + ' 条记录，不含简历、邮箱和备注'}
            >
              <Download /> 导出 CSV
            </button>
            {!!pending.length && (
              <button
                className="secondary check-matches"
                title="仅核对当前筛选结果中可检查的会话，点击后需再次确认"
                onClick={() => checkResumes(pending)}
              >
                检查同意并发附件（{pending.length}）
              </button>
            )}
          </div>
        )}
      </div>
      <div className="panel">
        {records.length > 0 && (
          <div className="history-groups" role="group" aria-label="按投递状态筛选">
            {groups.map(({ id, name, states }) => (
              <button
                key={id}
                aria-pressed={group === id}
                onClick={() => filter(query, id)}
                title={states?.map(statusLabel).join('、')}
              >
                {name}
                <span>{counts[id]}</span>
              </button>
            ))}
          </div>
        )}
        {!records.length ? (
          <Empty
            title="还没有投递记录"
            detail="发起沟通、发送邮件或确认官网申请后，可以在这里查看进度。"
            action={back}
            button="查看推荐岗位"
            icon={Send}
          />
        ) : !rows.length ? (
          <Empty
            title="没有符合条件的投递记录"
            detail="请尝试其他关键词或切换投递状态。"
            action={() => filter('', 'all')}
            button="清空筛选"
          />
        ) : (
          rows.slice(0, limit).map((r) => (
            <div key={r.id} className="history-line">
              <Company name={r.company} />
              <div>
                <a href={r.url} rel="noreferrer" target="_blank">
                  {r.title}
                  <ExternalLink />
                </a>
                <p>{[r.company, r.city, r.filename].filter(Boolean).join(' · ')}</p>
                {r.note && (
                  <small className={/failed|review/i.test(r.status) ? 'error' : ''}>{r.note}</small>
                )}
              </div>
              <div className="history-time">
                <span>{r.email || r.source || '官网申请'}</span>
                <p>{historyTime(r.at)}</p>
              </div>
              <span className={'status ' + r.status}>{statusLabel(r.status)}</span>
              {canCheck(r) && (
                <button className="text" onClick={() => checkResumes([r])}>
                  核对附件
                </button>
              )}
              {r.status === 'failed' && (
                <button className="text" onClick={() => retry(r)}>
                  {r.needsReview ? '核对发件' : '重试'}
                </button>
              )}
            </div>
          ))
        )}
        {rows.length > limit && (
          <button className="loadmore" onClick={() => setLimit((n) => n + pageSize)}>
            查看更多记录（剩余 {rows.length - limit} 条）
            <ChevronDown />
          </button>
        )}
      </div>
      {records.length > 0 && (
        <p className="fine">
          导出和批量核对覆盖当前筛选结果，含未展开的记录。
          {rows.some((r) => r.status === 'sent') &&
            '邮件已发送表示发件服务器已接收邮件，是否收到或阅读请以实际回复为准。'}
        </p>
      )}
    </section>
  )
}

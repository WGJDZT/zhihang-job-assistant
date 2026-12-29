import React, { useLayoutEffect, useRef, useState } from 'react'
import { ClipboardPaste, ExternalLink, Plus, Info } from 'lucide-react'
import { Modal, api } from './ui'
import { bossSearchUrl } from '../server/boss.mjs'
import { assertNoName, resolveTerms } from '../shared/job-terms.mjs'
import { parseBossPaste } from './parse-boss-paste.js'
import './boss-paste.css'

export const isBoss = (j) => j.source === 'BOSS 直聘'
export function BossSearch({
  resume,
  city,
  query,
  words,
  close,
  added,
  bulk = false,
  initialKeyword,
  initialCity,
  pausedSearch,
}) {
  const [batch, setBatch] = useState(bulk)
  const [rows, setRows] = useState([])
  const [excluded, setExcluded] = useState([])
  const items = rows.filter((_, i) => !excluded.includes(i))
  const preview = batch && rows.length > 0
  const body = useRef(null)
  useLayoutEffect(() => {
    // A long list replaces the paste box at the bottom of the dialog.
    if (preview) body.current.scrollTop = 0
  }, [preview])
  const [term, setTerm] = useState(
    initialKeyword || query || words[0] || resume.profile.keywords[0] || '',
  )
  const area = initialCity || city
  const [fallback, setFallback] = useState(!area || area === '广深优先' ? '广州' : area)
  let keyword = ''
  let warning = ''
  try {
    if (term.trim()) keyword = assertNoName(resolveTerms([], [], [term]), resume.profile.name)[0]
  } catch (e) {
    warning = e.message
  }
  const [info, setInfo] = useState({
    url: '',
    title: '',
    company: '',
    city: fallback,
    description: '',
  })
  const [saving, setSaving] = useState(false),
    [error, setError] = useState('')
  const field = (k) => ({
    value: info[k],
    onChange: (e) => setInfo({ ...info, [k]: e.target.value }),
  })
  const cities = [
    ...new Set([...(area && area !== '广深优先' ? [area] : []), '广州', '深圳', '全国']),
  ]
  function paste(event) {
    event.preventDefault()
    if (saving) return
    let list = []
    try {
      const html = event.clipboardData.getData('text/html')
      const text = event.clipboardData.getData('text/plain')
      list = parseBossPaste({ html, text, city: fallback })
    } catch {
      // Never echo the raw clipboard contents or parser errors.
    }
    setRows(list)
    setExcluded([])
    setError(
      list.length ? '' : '未识别到岗位。请复制含职位名、公司和薪资的搜索结果，或改用单个添加。',
    )
  }
  async function add() {
    if (saving || (batch && !items.length)) return
    setSaving(true)
    try {
      const version = resume.version
      added(
        batch
          ? await api('boss/import', { version, items })
          : await api('boss', { ...info, version }),
      )
    } catch (e) {
      setError(e.message)
      setSaving(false)
    }
  }
  return (
    <Modal title="BOSS 直聘岗位" wide close={close} locked={saving}>
      <div className="modal-body form boss-search" ref={body}>
        <div className="boss-entry" role="group" aria-label="添加方式">
          {['批量粘贴', '单个添加'].map((name, index) => (
            <button
              key={name}
              aria-pressed={batch === (index === 0)}
              disabled={saving}
              onClick={() => {
                setBatch(index === 0)
                setError('')
              }}
            >
              {index === 0 ? <ClipboardPaste /> : <Plus />}
              {name}
            </button>
          ))}
        </div>
        {!preview && (
          <>
            {!batch && (
              <div className="notice">
                <Info />
                列表包含已整理的公开职位。BOSS
                直聘可能要求登录或验证，最新岗位和招聘状态请在原站查看。
              </div>
            )}
            <label>
              搜索关键词
              <input
                value={term}
                onChange={(e) => setTerm(e.target.value)}
                maxLength={40}
                placeholder="输入岗位名称"
              />
            </label>
            <div className="words">
              {words.map((k) => (
                <button key={k} onClick={() => setTerm(k)}>
                  {k}
                </button>
              ))}
            </div>
            {warning ? (
              <p className="error" role="alert">
                {warning}
              </p>
            ) : (
              <div className="searchlinks">
                {cities.map((c) => (
                  <a
                    className="secondary"
                    key={c}
                    href={bossSearchUrl(keyword, c)}
                    onClick={() => setFallback(c)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {c}职位
                    <ExternalLink />
                  </a>
                ))}
              </div>
            )}
          </>
        )}
        {batch ? (
          preview ? (
            <>
              <div className="boss-preview-count">
                <strong role="status">
                  识别到 {rows.length} 个岗位，已选 {items.length} 个
                </strong>
                <button
                  className="text"
                  disabled={saving}
                  onClick={() => {
                    setRows([])
                    setError('')
                  }}
                >
                  重新粘贴
                </button>
              </div>
              {rows.some((j) => !j.url) && (
                <div className="notice">
                  <Info />
                  没有职位链接的岗位可评分、收藏，无法勾选打招呼。
                </div>
              )}
              <div className="boss-preview" role="group" aria-label="导入预览">
                {rows.map((j, i) => (
                  <label key={i}>
                    <input
                      type="checkbox"
                      aria-label={'导入 ' + j.title + ' ' + j.company}
                      checked={!excluded.includes(i)}
                      disabled={saving}
                      onChange={(event) => {
                        setExcluded(
                          event.target.checked ? excluded.filter((v) => v !== i) : [...excluded, i],
                        )
                        setError('')
                      }}
                    />
                    <span>
                      <strong>{j.title}</strong>
                      <span>
                        {[j.company, j.city, j.experience, j.education].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    <span className="boss-preview-pay">
                      {j.salary}
                      {!j.url && <em>仅供查看</em>}
                    </span>
                  </label>
                ))}
              </div>
            </>
          ) : (
            <div className="boss-paste">
              <strong>复制原站搜索结果</strong>
              <p>
                打开上方城市职位页，点击列表空白处，按 Ctrl+A 全选，再按 Ctrl+C
                复制。回到这里粘贴，每次最多识别 50 个岗位。
              </p>
              <label>
                缺少城市时使用
                <select value={fallback} onChange={(e) => setFallback(e.target.value)}>
                  {cities.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
              <textarea
                aria-label="粘贴 BOSS 职位列表"
                placeholder="点这里，按 Ctrl+V 粘贴 BOSS 职位列表"
                rows={2}
                value=""
                onChange={() => {}}
                onPaste={paste}
                onDrop={(e) => e.preventDefault()}
              />
              <p>粘贴内容在本机识别。确认后只保存勾选的岗位，不保存整页内容。</p>
            </div>
          )
        ) : (
          <>
            <h3>添加职位并评分</h3>
            <label>
              职位详情链接
              <input {...field('url')} placeholder="https://www.zhipin.com/job_detail/…html" />
            </label>
            <div className="trio">
              <label>
                岗位名称
                <input {...field('title')} placeholder="岗位名称" />
              </label>
              <label>
                公司名称
                <input {...field('company')} placeholder="公司简称" />
              </label>
              <label>
                城市
                <input {...field('city')} placeholder="城市" />
              </label>
            </div>
            <label>
              岗位描述
              <textarea
                {...field('description')}
                rows={4}
                maxLength={6000}
                placeholder="粘贴薪资、学历、经验、岗位职责和任职要求，在本机解析评分。"
              />
            </label>
          </>
        )}
      </div>
      {preview && pausedSearch && (
        <div className="boss-import-note">确认导入将结束已暂停的搜索，已保存的岗位会保留。</div>
      )}
      {error && (
        <div className="boss-import-note error" role="alert">
          {error}
        </div>
      )}
      <div className="modal-footer">
        <button className="secondary" onClick={close}>
          关闭
        </button>
        <button className="primary" disabled={saving || (batch && !items.length)} onClick={add}>
          <Plus />
          {saving ? '保存中…' : batch ? '确认导入并评分' : '添加并评分'}
        </button>
      </div>
    </Modal>
  )
}

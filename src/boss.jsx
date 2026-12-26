import React, { useState } from 'react'
import { ExternalLink, Plus, Info } from 'lucide-react'
import { Modal, api } from './ui'
import { bossSearchUrl } from '../server/boss.mjs'
import { assertNoName, resolveTerms } from '../shared/job-terms.mjs'

export const isBoss = (j) => j.source === 'BOSS 直聘'
export function BossSearch({ resume, city, query, words, close, added }) {
  const [term, setTerm] = useState(query || words[0] || resume.profile.keywords[0] || '')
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
    city: ['', '广深优先'].includes(city) ? '广州' : city,
    description: '',
  })
  const [saving, setSaving] = useState(false),
    [error, setError] = useState('')
  const field = (k) => ({
    value: info[k],
    onChange: (e) => setInfo({ ...info, [k]: e.target.value }),
  })
  const cities = [
    ...new Set([...(city && city !== '广深优先' ? [city] : []), '广州', '深圳', '全国']),
  ]
  async function add() {
    setSaving(true)
    try {
      added(await api('boss', { ...info, version: resume.version }))
    } catch (e) {
      setError(e.message)
      setSaving(false)
    }
  }
  return (
    <Modal title="BOSS 直聘岗位" wide close={close} locked={saving}>
      <div className="modal-body form boss-search">
        <div className="notice top">
          <Info />
          列表包含已整理的公开职位。BOSS 直聘可能要求登录或验证，最新岗位和招聘状态请在原站查看。
        </div>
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
                target="_blank"
                rel="noreferrer"
              >
                {c}职位
                <ExternalLink />
              </a>
            ))}
          </div>
        )}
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
        {error && <div className="error">{error}</div>}
      </div>
      <div className="modal-footer">
        <button className="secondary" onClick={close}>
          关闭
        </button>
        <button className="primary" disabled={saving} onClick={add}>
          <Plus />
          添加并评分
        </button>
      </div>
    </Modal>
  )
}

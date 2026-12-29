import React, { useState } from 'react'
import { SlidersHorizontal, RotateCcw, X } from 'lucide-react'
import { Modal } from './ui'
import { standard, cleanPrefs, levels, scores, kinds, floors, degrees } from './job-filters.js'
import './job-filters.css'

const storage = 'zhihang.job.preferences.v1'
export function getPrefs() {
  try {
    return cleanPrefs(JSON.parse(localStorage.getItem(storage)))
  } catch {
    return standard
  }
}
export function persistPrefs(value) {
  const clean = cleanPrefs(value)
  try {
    localStorage.setItem(storage, JSON.stringify(clean))
  } catch {}
  return clean
}
export function JobFilters({
  prefs,
  change,
  mode,
  fresh,
  setFresh,
  newCount,
  hidden,
  role,
  focused,
  setFocused,
}) {
  const [open, setOpen] = useState(false)
  const active = !focused || fresh || Object.keys(standard).some((k) => prefs[k] !== standard[k])
  function input(key, options, label, show) {
    return (
      <label className="jl-field">
        <span>{label}</span>
        <select
          value={prefs[key]}
          aria-label={mode === 'boss' && key === 'minimum' ? 'BOSS 最低匹配分' : label}
          onChange={(e) =>
            change({ ...prefs, [key]: key === 'degree' ? e.target.value : Number(e.target.value) })
          }
        >
          {options.map((val) => (
            <option key={val} value={val}>
              {show(val)}
            </option>
          ))}
        </select>
      </label>
    )
  }
  return (
    <div className="job-limits">
      {role && (
        <label className="jl-check" title={'当前方向为' + role + '，取消后仍按最低分筛选'}>
          <input type="checkbox" checked={focused} onChange={(e) => setFocused(e.target.checked)} />
          只看简历方向
        </label>
      )}
      {input('minimum', scores, '最低匹配分', (v) => (v ? v + ' 分' : '不限'))}
      {input('salary', floors, '月薪起点', (v) => (v ? v + 'K 以上' : '不限'))}
      {input('years', levels, '工作经验', (v) => (v < 0 ? '不限' : v ? v + ' 年' : '无经验'))}
      {input('degree', degrees, '岗位学历', (v) => v || '全部')}
      <label className="jl-check">
        <input
          type="checkbox"
          checked={prefs.pending}
          onChange={(e) => change({ ...prefs, pending: e.target.checked })}
        />
        仅未投递
      </label>
      <label className="jl-check" title="按简历与职位要求比较，保留信息不足、需要核实的岗位">
        <input
          type="checkbox"
          checked={prefs.hideBlocked}
          onChange={(e) => change({ ...prefs, hideBlocked: e.target.checked })}
        />
        隐藏门槛不符
      </label>
      {newCount != null && (
        <label className="jl-check">
          <input type="checkbox" checked={fresh} onChange={(e) => setFresh(e.target.checked)} />
          仅看新增 {newCount}
        </label>
      )}
      <button
        className={'jl-more' + (prefs.kind || prefs.block ? ' on' : '')}
        onClick={() => setOpen(true)}
      >
        <SlidersHorizontal />
        更多筛选
      </button>
      {active && (
        <button
          className="jl-reset"
          onClick={() => {
            change(standard)
            setFocused(true)
            setFresh(false)
          }}
        >
          <RotateCcw />
          重置
        </button>
      )}
      {(prefs.kind || prefs.block) && (
        <div className="jl-tags">
          {prefs.kind && (
            <button onClick={() => change({ ...prefs, kind: '' })}>
              {prefs.kind}
              <X />
            </button>
          )}
          {prefs.block && (
            <button title={prefs.block} onClick={() => change({ ...prefs, block: '' })}>
              <span>已排除 {prefs.block}</span>
              <X />
            </button>
          )}
        </div>
      )}
      {hidden.size > 0 && (
        <div className="jl-summary" title="同一岗位只按首个不符合的条件统计">
          <span>已隐藏 {[...hidden.values()].reduce((a, b) => a + b, 0)} 个</span>
          {[...hidden].map(([reason, count]) => (
            <span key={reason}>
              {reason === 'minimum' ? '低于 ' + prefs.minimum + ' 分' : reason} {count} 个
            </span>
          ))}
          {hidden.has('minimum') && (
            <button className="text" onClick={() => change({ ...prefs, minimum: 0 })}>
              最低分改为不限
            </button>
          )}
        </div>
      )}
      {open && <More prefs={prefs} close={() => setOpen(false)} change={change} />}
    </div>
  )
}
function More({ prefs, close, change }) {
  const [kind, setKind] = useState(prefs.kind)
  const [block, setBlock] = useState(prefs.block)
  return (
    <Modal title="更多岗位筛选" close={close}>
      <div className="modal-body form">
        <label>
          岗位类型
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            {kinds.map((k) => (
              <option key={k} value={k}>
                {k || '全部类型'}
              </option>
            ))}
          </select>
        </label>
        <label>
          排除的岗位或公司关键词
          <textarea
            rows={3}
            placeholder="例如 销售、外包、培训机构"
            value={block}
            onChange={(e) => setBlock(e.target.value)}
            maxLength={180}
          />
        </label>
        <small>
          用逗号、顿号或换行分隔。岗位名或公司名含有任一词时隐藏。仅在当前浏览器保存，不会传给招聘平台。
        </small>
        <div className="notice top">
          月薪按范围下限筛选，年薪按 12
          个月折算。设置月薪起点后，日薪、时薪、面议及薪资不明的岗位会隐藏。工作经验按你具备的年限匹配最低要求，设置后会隐藏未注明经验的岗位。
        </div>
      </div>
      <div className="modal-footer">
        <button
          className="text"
          onClick={() => {
            setKind('')
            setBlock('')
          }}
        >
          清空这两项
        </button>
        <button
          className="primary"
          onClick={() => {
            change({ ...prefs, kind, block })
            close()
          }}
        >
          应用筛选
        </button>
      </div>
    </Modal>
  )
}

import React, { useState } from 'react'
import { Check, Layers, MapPin, Search, SlidersHorizontal } from 'lucide-react'
import { defaults, moreCities, preferred, searchPlan } from '../shared/search-plan.mjs'
import { Modal } from './ui'

const storeKey = 'zhihang.boss.range.v1'
const wordKey = 'zhihang.boss.words.v1'
function readSettings() {
  try {
    const s = JSON.parse(localStorage.getItem(storeKey))
    if (
      Array.isArray(s?.extraCities) &&
      Number.isInteger(s.maxPages) &&
      s.maxPages >= 1 &&
      s.maxPages <= 10
    )
      return {
        extraCities: moreCities.filter((c) => s.extraCities.includes(c)),
        maxPages: s.maxPages,
      }
  } catch {}
  return defaults
}
function savedWords() {
  try {
    const choice = JSON.parse(localStorage.getItem(wordKey))
    if (Array.isArray(choice?.words)) return choice
  } catch {}
  return null
}

export function useScope(resume, city, query) {
  const [prefs, setPrefs] = useState(readSettings)
  const [choice, setChoice] = useState(savedWords)
  const suggested = resume?.bossKeywords || resume?.profile.keywords || []
  const signature = JSON.stringify(suggested)
  const chosen =
    choice?.signature === signature ? suggested.filter((w) => choice.words.includes(w)) : []
  const keywords = chosen.length ? chosen : suggested
  const typed = query.trim()
  const words = typed ? [typed] : keywords
  const more = prefs.extraCities.filter((c) => c !== '全国')
  const extra = more.length > 3 ? [more.length + ' 个城市'] : [...more]
  if (prefs.extraCities.includes('全国')) extra.push('全国')
  const cities =
    city === preferred
      ? extra.length
        ? '先搜广深，再搜' + extra.join('、')
        : '广州、深圳'
      : city || '全国'
  const summary = words.length
    ? (typed ? '“' + typed + '”' : words.length + ' 个关键词') +
      ' · ' +
      cities +
      ' · 每组最多 ' +
      prefs.maxPages +
      ' 页'
    : '请在下方输入职位关键词'
  function save(settings, selected) {
    setPrefs(settings)
    const selection = { signature, words: selected }
    setChoice(selection)
    try {
      localStorage.setItem(storeKey, JSON.stringify(settings))
      localStorage.setItem(wordKey, JSON.stringify(selection))
    } catch {}
  }
  return { prefs, city, suggested, keywords, typed, summary, save }
}

function Choices({ options, selected, change }) {
  return (
    <div className="scope-chips">
      {options.map((word) => {
        const on = selected.includes(word)
        return (
          <button
            key={word}
            aria-pressed={on}
            onClick={() => change(on ? selected.filter((w) => w !== word) : [...selected, word])}
          >
            {on && <Check />}
            {word}
          </button>
        )
      })}
    </div>
  )
}

export function ScopeButton({ scope, disabled }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        className="secondary scope-button"
        onClick={() => setOpen(true)}
        disabled={disabled}
        title={scope.summary}
      >
        <SlidersHorizontal />
        搜索设置
      </button>
      {open && <ScopeDialog scope={scope} close={() => setOpen(false)} />}
    </>
  )
}

function ScopeDialog({ scope, close }) {
  const { prefs, suggested, keywords, city, typed } = scope
  const [extraCities, setCities] = useState(prefs.extraCities)
  const [maxPages, setPages] = useState(prefs.maxPages)
  const [selected, setWords] = useState(keywords)
  const plan = searchPlan({ city, words: typed ? [typed] : selected, extraCities })
  function reset() {
    setCities(defaults.extraCities)
    setPages(defaults.maxPages)
    setWords(suggested)
  }
  function save() {
    scope.save(
      { extraCities, maxPages },
      suggested.filter((w) => selected.includes(w)),
    )
    close()
  }
  return (
    <Modal title="BOSS 搜索设置" close={close} wide>
      <div className="modal-body scope">
        <h3>
          <Search />
          搜索关键词{' '}
          {typed ? (
            ''
          ) : (
            <small>
              已选 {selected.length} / {suggested.length}
            </small>
          )}
        </h3>
        {typed ? (
          <p>当前只搜“{typed}”。清空列表上方的搜索框即可使用简历推荐词。</p>
        ) : suggested.length ? (
          <Choices options={suggested} selected={selected} change={setWords} />
        ) : (
          <p>未识别到求职方向，请直接在岗位列表上方输入关键词。</p>
        )}
        <h3>
          <MapPin />
          搜索城市
        </h3>
        {city === preferred ? (
          <>
            <p>先搜广州、深圳，再搜下方选中的地区。全国结果可能包含已搜城市。</p>
            <Choices options={moreCities} selected={extraCities} change={setCities} />
          </>
        ) : (
          <p>当前只搜{city || '全国'}。在岗位列表选择“广深优先”可设置更多城市。</p>
        )}
        <h3>
          <Layers />
          自动翻页
          <label>
            每组最多
            <select
              aria-label="每组最多搜索页数"
              value={maxPages}
              onChange={(e) => setPages(Number(e.target.value))}
            >
              {Array.from({ length: 10 }, (_, i) => (
                <option key={i} value={i + 1}>
                  {i + 1} 页
                </option>
              ))}
            </select>
          </label>
        </h3>
        <p>
          每个关键词和地区算一组。没有下一页或结果重复时会提前结束该组。遇到验证或限额时，整个任务暂停。
        </p>
        <div className="scope-estimate">
          {plan.length ? (
            <>
              <strong>
                {plan.length} 组搜索 · 最多 {plan.length * maxPages} 页
              </strong>
              <span>逐页去重并保存到本机</span>
            </>
          ) : (
            '请至少选择一个关键词。'
          )}
        </div>
      </div>
      <div className="modal-footer">
        <button className="text" onClick={reset}>
          恢复默认
        </button>
        <button
          className="primary"
          onClick={save}
          disabled={!!suggested.length && !selected.length}
        >
          保存设置
        </button>
      </div>
    </Modal>
  )
}

export function SearchStats({ info }) {
  const stats = info.searchStats
  if (!stats?.groups || (info.operation && info.operation !== 'search')) return null
  const { pages, added, duplicates, completed, groups } = stats
  return (
    <div className="search-stats" aria-label="搜索进度">
      <span>
        完成{' '}
        <b>
          {completed} / {groups}
        </b>{' '}
        组
      </span>
      <span>
        已搜 <b>{pages}</b> 页
      </span>
      <span>
        新增 <b>{added}</b>
      </span>
      <span title="含岗位库已收录的职位及本次不同页面中的重复职位">
        重复 <b>{duplicates}</b>
      </span>
      <span>
        本次去重后 <b>{info.ids.length}</b> 个
      </span>
      {info.phase === 'paused' && stats.page > 0 && (
        <span>
          {stats.city} · {stats.keyword} · 第 {stats.page} 页
        </span>
      )}
    </div>
  )
}

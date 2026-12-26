import React, { useState } from 'react'
import { Check, Layers, MapPin, Search, SlidersHorizontal } from 'lucide-react'
import { assertNoName, MAX_TERMS, resolveTerms, splitTerms } from '../shared/job-terms.mjs'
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
    // Migrate the previous single-direction setting when saving next time.
    if (Array.isArray(choice?.words)) return { [choice.signature]: choice }
    if (choice && typeof choice === 'object' && !Array.isArray(choice)) return choice
  } catch {}
  return {}
}

function suggestions(resume) {
  return resume?.bossKeywords || resume?.profile?.keywords || []
}

function validate(suggested, picked, custom, name) {
  try {
    return { words: assertNoName(resolveTerms(suggested, picked, custom), name), error: '' }
  } catch (e) {
    return { words: [], error: e.message }
  }
}

export function useScope(resume, city, query) {
  const [prefs, setPrefs] = useState(readSettings)
  const [choices, setChoices] = useState(savedWords)
  const suggested = suggestions(resume)
  const name = resume?.profile?.name
  const signature = JSON.stringify(suggested)
  function forResume(next) {
    const options = suggestions(next)
    const choice = choices[JSON.stringify(options)]
    if (choice && Array.isArray(choice.words)) {
      const { words } = validate(options, choice.words, choice.customKeywords, next?.profile?.name)
      if (words.length) {
        const keywords = options.filter((w) => choice.words.includes(w))
        return { keywords, customKeywords: words.slice(keywords.length) }
      }
    }
    return { keywords: options, customKeywords: [] }
  }
  const { keywords, customKeywords } = forResume(resume)
  const typed = query.trim()
  const { words, error } = typed
    ? validate([], [], [typed], name)
    : validate(suggested, keywords, customKeywords, name)
  const more = prefs.extraCities.filter((c) => c !== '全国')
  const extra = more.length > 3 ? [more.length + ' 个城市'] : [...more]
  if (prefs.extraCities.includes('全国')) extra.push('全国')
  const cities =
    city === preferred
      ? extra.length
        ? '先搜广深，再搜' + extra.join('、')
        : '广州、深圳'
      : city || '全国'
  const summary =
    error ||
    (words.length
      ? (typed ? '“' + typed + '”' : words.length + ' 个关键词') +
        ' · ' +
        cities +
        ' · 每组最多 ' +
        prefs.maxPages +
        ' 页'
      : '请在搜索设置中添加职位词，或在下方输入关键词')
  function save(settings, selected, customKeywords) {
    setPrefs(settings)
    const next = { ...choices }
    if (!customKeywords.length && selected.length === suggested.length) delete next[signature]
    else next[signature] = { words: selected, customKeywords }
    setChoices(next)
    try {
      localStorage.setItem(storeKey, JSON.stringify(settings))
      if (Object.keys(next).length) localStorage.setItem(wordKey, JSON.stringify(next))
      else localStorage.removeItem(wordKey)
    } catch {}
  }
  return {
    prefs,
    city,
    suggested,
    keywords,
    customKeywords,
    typed,
    words,
    error,
    summary,
    save,
    forResume,
    validateTerms: (picked, custom) => validate(suggested, picked, custom, name),
  }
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
  const { prefs, suggested, keywords, customKeywords, city, typed } = scope
  const [extraCities, setCities] = useState(prefs.extraCities)
  const [maxPages, setPages] = useState(prefs.maxPages)
  const [selected, setWords] = useState(keywords)
  const [input, setInput] = useState(customKeywords.join('、'))
  const { words, error } = scope.validateTerms(selected, splitTerms(input))
  const all = suggested.length === selected.length
  const plan = searchPlan({ city, words: typed ? scope.words : words, extraCities })
  function reset() {
    setCities(defaults.extraCities)
    setPages(defaults.maxPages)
    setWords(suggested)
    setInput('')
  }
  function save() {
    scope.save(
      { extraCities, maxPages },
      suggested.filter((w) => selected.includes(w)),
      words.slice(selected.length),
    )
    close()
  }
  return (
    <Modal title="BOSS 搜索设置" close={close} wide>
      <div className="modal-body scope">
        <h3>
          <Search />
          搜索关键词
          <small aria-live="polite">
            {error ? '请调整关键词' : `去重后 ${words.length} / ${MAX_TERMS} 个`}
          </small>
        </h3>
        {typed && (
          <p className="scope-override">
            {scope.error || `当前只搜“${typed}”。`}
            清空岗位列表上方的搜索框后，本页的关键词才会生效。
          </p>
        )}
        {suggested.length ? (
          <>
            <div className="scope-terms">
              简历推荐
              <span>
                {!all && (
                  <button className="text" onClick={() => setWords(suggested)}>
                    全选推荐词
                  </button>
                )}
                {!!selected.length && (
                  <button className="text" onClick={() => setWords([])}>
                    取消全选推荐词
                  </button>
                )}
              </span>
            </div>
            <Choices options={suggested} selected={selected} change={setWords} />
          </>
        ) : (
          <p>暂无推荐词，可以直接在下方添加想搜的职位。</p>
        )}
        <div className="scope-terms">
          <label htmlFor="custom-terms">自定义职位词</label>
          {!!input && (
            <button className="text" onClick={() => setInput('')}>
              清空自定义词
            </button>
          )}
        </div>
        <textarea
          id="custom-terms"
          rows={2}
          autoComplete="off"
          spellCheck={false}
          aria-describedby="custom-hint custom-error"
          aria-invalid={!!error}
          value={input}
          placeholder="例如 产品助理、数据分析、C++ 开发"
          onChange={(e) => setInput(e.target.value)}
        />
        <p id="custom-hint">
          {selected.length === MAX_TERMS && !input && '推荐词已选满，添加前请先取消部分推荐词。'}
          用逗号、顿号或换行分隔，空格保留。请勿填写个人信息。
        </p>
        {error && (
          <p role="alert" id="custom-error">
            {error}
          </p>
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
          ) : error || scope.error ? (
            '请检查搜索关键词。'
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
          disabled={!!error || (!!suggested.length && !words.length)}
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

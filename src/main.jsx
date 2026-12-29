import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  BriefcaseBusiness,
  Bookmark,
  History as Past,
  Settings,
  ChevronDown,
  MapPin,
  ArrowDownWideNarrow,
  RefreshCw,
  Search,
  Send,
  ChevronRight,
  FileText,
  ShieldCheck,
  Upload,
  Info,
  LoaderCircle,
  ArrowUpRight,
  TriangleAlert,
  Plus,
} from 'lucide-react'
import {
  api,
  Modal,
  Picker,
  Banner,
  Import,
  Profile,
  Checkbox,
  Score,
  Channel,
  Star,
  Tags,
  Company,
  Detail,
  Empty,
} from './ui'
import { Batch, Settings as MailSettings, emptyMail } from './apply'
import { BossSearch, isBoss } from './boss'
import { usePilot, PilotBar, BossConfirm } from './automation'
import { BrowserSetup, useBrowserSync } from './browser-sync'
import { useScope } from './search-options'
import { History } from './history'
import { JobFilters, getPrefs, persistPrefs } from './job-filters.jsx'
import { monthlySalary, preferenceTest, standard } from './job-filters.js'
import { preferred as prefer } from '../shared/search-plan.mjs'
import { portals, portalKey } from '../shared/portals.mjs'
import { portalCounts } from './portal-search'
import { PortalSummary, PublicProgress, usePublicSearch } from './portal-panel'
import './style.css'
import './panels.css'
import './automation.css'
import './search-options.css'

const sections = [
  ['岗位推荐', BriefcaseBusiness],
  ['我的收藏', Bookmark],
  ['投递记录', Past],
]
const cityNames =
  '广州 深圳 北京 上海 杭州 成都 武汉 佛山 东莞 珠海 南京 苏州 西安 长沙 重庆 天津 厦门 郑州 合肥 青岛 济南 大连 福州 南昌 宁波 无锡 昆明 南宁 远程'.split(
    ' ',
  )
const modes = [
  ['boss', 'BOSS 直聘'],
  ...portals,
  ['mail', '邮箱直投'],
  ['web', '官网申请'],
  ['', '全部岗位'],
]
const channel = (j) => (isBoss(j) ? 'boss' : j.email ? 'mail' : portalKey(j.source) || 'web')
const preferredChannel = (jobs) =>
  jobs.some((j) => isBoss(j) && j.directionMatch !== false && j.score >= 50) ? 'boss' : ''
const sorts = [
  ['match', '匹配度优先'],
  ['salary', '薪资优先'],
  ['date', '最新发布'],
]
const compact = (s) => s.replace(/\s/g, '').toLowerCase()
const byScore = (a, b) =>
  b.score - a.score ||
  Number(isBoss(b)) - Number(isBoss(a)) ||
  Number(!!b.email) - Number(!!a.email) ||
  (b.publishedAt || '').localeCompare(a.publishedAt || '')
const salaryMemo = new WeakMap()
const salary = (job) => {
  if (!salaryMemo.has(job)) salaryMemo.set(job, monthlySalary(job.salary))
  return salaryMemo.get(job)
}

function App() {
  const [state, setState] = useState(null),
    [problem, setProblem] = useState('')
  const [tab, setTab] = useState(0),
    [modal, setModal] = useState(null),
    [settings, setSettings] = useState(false),
    [mail, setMail] = useState(emptyMail)
  const [selected, setSelected] = useState([]),
    [msg, setMsg] = useState('')
  const [city, setCity] = useState(prefer),
    [mode, setMode] = useState(''),
    [sort, setSort] = useState('match'),
    [query, setQuery] = useState('')
  const [amount, setAmount] = useState(15)
  const timer = useRef(),
    ready = useRef(false)
  const [choosing, setChoosing] = useState(false)
  const pendingSearch = useRef(false)
  const resume = state?.resume,
    p = resume?.profile
  const browser = useBrowserSync(resume?.version, setState, notice)
  const dedicated = usePilot(state, setState, setSelected, !!browser.overlay)
  const pilot = browser.overlay
    ? { ...dedicated, info: { ...dedicated.info, ...browser.overlay }, command: browser.command }
    : choosing
      ? { ...dedicated, updating: true }
      : dedicated
  const scope = useScope(resume, city, query)
  const [onlyLive, setOnlyLive] = useState(true)
  const [prefs, setPrefs] = useState(getPrefs)
  const [fresh, setFresh] = useState(false)
  const [focused, setFocused] = useState(true)
  const [onlyRound, setOnlyRound] = useState(false)
  const portal = portals.some(([key]) => key === mode)
  const searcher = usePublicSearch({
    setState,
    notice,
    session: state?.portalWindow,
    resetScope: () => {
      setOnlyRound(false)
      if (portal) setFresh(false)
    },
  })
  const { search, busy, status } = searcher
  const counts = portal ? portalCounts(status, mode) : null
  function changePrefs(value) {
    if (value === standard) setOnlyRound(false)
    changeFilter(setPrefs, persistPrefs(value))
  }
  function toggleLive(v) {
    setSelected([])
    setFresh(false)
    setOnlyLive(v)
    setAmount(15)
  }
  async function launchSearch(current, params, quick = false) {
    if (pendingSearch.current) return false
    if (
      current.pilot.viewActive ||
      current.pilot.watchIds?.length ||
      current.pilot.running ||
      (current.pilot.locked && current.pilot.reason !== 'blank')
    ) {
      notice('当前任务仍在进行，已保留进度。')
      return false
    }
    pendingSearch.current = true
    setChoosing(true)
    try {
      const input = { ...params, version: current.resume.version }
      if (quick && current.pilot.builtIn) return await browser.run(input, true)
      if (!browser.manual) {
        if (await browser.detect()) return await browser.run(input)
        if (current.pilot.builtIn) return await browser.run(input, true)
      }
      return await dedicated.command('search', input)
    } finally {
      pendingSearch.current = false
      setChoosing(false)
    }
  }
  async function start(action) {
    try {
      const useBrowser =
        (browser.enabled || (pilot.info?.builtIn && !browser.manual)) && action === 'search'
      const replaceBlank =
        useBrowser &&
        pilot.info?.reason === 'blank' &&
        ['login', 'search'].includes(pilot.info?.operation)
      if (
        pilot.updating ||
        pilot.info?.running ||
        (pilot.info?.phase === 'paused' && !replaceBlank)
      )
        return notice('请先完成或停止当前 BOSS 任务。')
      if (scope.error && action === 'search') return notice(scope.error)
      const params =
        action === 'recover-search'
          ? {}
          : {
              city,
              query: query.trim(),
              ...scope.prefs,
              keywords: scope.keywords,
              customKeywords: scope.customKeywords,
            }
      if (
        action === 'search'
          ? await launchSearch(state, params)
          : await pilot.command(action, params)
      ) {
        if (tab !== 0) setTab(0)
        setMode(
          action === 'search' && !browser.manual && !browser.enabled && pilot.info?.builtIn
            ? ''
            : 'boss',
        )
        if (action === 'search' && (!busy || query.trim())) search(resume, city, query.trim())
        toggleLive(true)
        setQuery('')
        if (action === 'recover-search') setCity(prefer)
      }
    } catch (e) {
      notice(e.message)
    }
  }
  function notice(text) {
    clearTimeout(timer.current)
    setMsg(text)
    timer.current = setTimeout(() => setMsg(''), 3900)
  }
  async function init() {
    setProblem('')
    try {
      const id = /^#search=([a-f0-9]{32})$/.exec(location.hash)?.[1]
      if (id) history.replaceState(null, '', location.pathname)
      const quick = id && (await api('quick-search', { id })).start
      const s = await api('state')
      setState(s)
      setMode(quick ? '' : preferredChannel(s.jobs))
      if (s.resume) search(s.resume, prefer)
      if (quick) {
        if (!s.resume) return upload()
        const terms = scope.forResume(s.resume)
        if (!terms.keywords.length && !terms.customKeywords.length)
          return notice('请在搜索框输入想找的岗位。')
        if (s.pilot) {
          launchSearch(s, { city: prefer, ...scope.prefs, ...terms }, true).catch((e) =>
            notice(e.message),
          )
        }
      }
    } catch {
      setProblem('无法连接本地服务，请重新打开启动程序。')
    }
  }
  useEffect(() => {
    if (!ready.current) {
      ready.current = true
      init()
    }
  }, [])
  function reset() {
    setFresh(false)
    setOnlyRound(false)
    setSelected([])
    setCity(prefer)
    setMode('')
    setQuery('')
    setAmount(15)
    setSort('match')
  }
  function go(i) {
    setTab(i)
    reset()
    if (!i) setMode(preferredChannel(state.jobs))
    window.scrollTo(0, 0)
  }
  const close = () => setModal(null)
  const upload = () => setModal({ type: 'upload' })
  const account = () => (resume ? setModal({ type: 'profile' }) : upload())
  async function changeResume(f) {
    const s = f ? await api('resume', f) : await api('resume/remove', { version: resume.version })
    replaceResumeState(s)
  }
  async function changeDirection(selectedRole, selectedEducation) {
    const previousRole = p.roleSource === '手动指定' ? p.role : ''
    const s = await api('resume/direction', {
      version: resume.version,
      selectedRole,
      selectedEducation,
      city: city === '远程' ? '' : city,
    })
    if (selectedRole === previousRole) {
      searcher.reset(true)
      setSelected([])
      setState(s)
      close()
      const degree = s.resume.profile.education
      notice(degree ? '已按' + degree + '重新评分' : '已恢复自动识别，学历待核实')
      return
    }
    replaceResumeState(s, true)
  }
  function replaceResumeState(s, sameFile = false) {
    searcher.reset()
    setState(s)
    close()
    go(0)
    if (!sameFile) setMail(emptyMail)
    setFocused(true)
    if (s.resume) {
      setMode(preferredChannel(s.jobs))
      notice(
        s.resume.profile.role
          ? '正在按“' + s.resume.profile.role + '”重新匹配岗位'
          : '暂未识别求职方向，请输入职位词搜索',
      )
      search(s.resume, prefer)
      // Only a new resume or direction starts a browser automatically.
      // Reloading the dashboard and correcting education leave it alone.
      if (s.pilot && s.resume.bossKeywords?.length) {
        setMode('boss')
        toggleLive(true)
        const params = {
          version: s.resume.version,
          city: prefer,
          ...scope.prefs,
          ...scope.forResume(s.resume),
        }
        if (s.pilot.builtIn && !browser.manual && !browser.enabled) setMode('')
        launchSearch(s, params).catch((e) => notice(e.message))
      }
    } else notice('已移除简历')
  }
  if (pilot.stale)
    return (
      <div className="loading" role="alert">
        <img alt="" src="/mark.svg" />
        <p>简历、学历或推荐方向已在其他窗口更新，请重新载入后再选岗位。</p>
        <button className="secondary" onClick={() => window.location.reload()}>
          载入当前简历
        </button>
      </div>
    )
  if (!state)
    return (
      <div className="loading">
        <img alt="" src="/mark.svg" />
        {problem ? (
          <>
            <p>{problem}</p>
            <button className="secondary" onClick={init}>
              重新连接
            </button>
          </>
        ) : (
          <p>正在载入职航…</p>
        )}
      </div>
    )
  const { jobs, records, pins } = state
  const byId = Object.assign(Object.create(null), Object.fromEntries(records.map((r) => [r.id, r])))
  const done = (j) => byId[j.id] && (byId[j.id].status !== 'failed' || byId[j.id].needsReview)
  const cities = [
    [prefer, prefer],
    ['', '全部城市'],
    ...[...new Set([p?.city, ...cityNames, ...jobs.flatMap((j) => j.city.split(/\s*[/、]\s*/))])]
      .filter((c) => c && c !== '未注明' && c.length <= 8)
      .map((c) => [c, c]),
  ]
  const sessionJobs = new Set(pilot.info?.ids || [])
  const newJobs = fresh && mode === 'boss' ? new Set(pilot.info?.newIds || []) : null
  const activeList = onlyLive && pilot.info?.searched && tab === 0
  const hidden = new Map()
  const exclude = (reason) => {
    hidden.set(reason, (hidden.get(reason) || 0) + 1)
    return false
  }
  const fits = preferenceTest(prefs)
  const explainedFits = preferenceTest(prefs, exclude)
  const localQuery = compact(query.trim())
  const savedIds = new Set(pins)
  const pool = jobs.filter((j) => {
    const boss = isBoss(j)
    if (activeList && boss && !sessionJobs.has(j.id)) return false
    if (activeList && boss && newJobs && !newJobs.has(j.id)) return exclude('非新增')
    if (tab === 1 && !savedIds.has(j.id)) return false
    const explain = tab === 0 && (!mode || channel(j) === mode)
    if (portal && explain) {
      if (onlyRound && !counts.ids.has(j.id)) return exclude('本轮以外')
      if (fresh && !counts.newIds.has(j.id)) return exclude('非新增')
    }
    if (tab === 0 && p?.role && focused && j.directionMatch === false)
      return explain && exclude('其他方向')
    if (city && city !== prefer && !j.city.includes(city)) return explain && exclude('工作城市')
    if (
      localQuery &&
      !compact([j.title, j.company, j.city, ...j.matched, ...(j.tags || [])].join(' ')).includes(
        localQuery,
      )
    )
      return explain && exclude('搜索词')
    if (tab === 1) return true
    if (!(explain ? explainedFits : fits)(j, done(j))) return false
    if (
      j.score >= prefs.minimum ||
      (!activeList && j.addedAt && !j.fromSearch && prefs.minimum === 40)
    )
      return true
    return explain && exclude('minimum')
  })
  const visible = pool
    .filter((j) => !mode || mode === channel(j))
    .sort(
      (a, b) =>
        (sort === 'salary'
          ? salary(b) - salary(a)
          : sort === 'date'
            ? (b.publishedAt || '').localeCompare(a.publishedAt || '')
            : 0) || byScore(a, b),
    )
  const bossPanel = () => setModal({ type: 'boss' })
  const pastePage = () => setModal({ type: 'boss', bulk: true })
  function added({ id, jobs, pilot: imported }) {
    toggleLive(!!imported)
    setState((s) => ({ ...s, jobs, pilot: imported || s.pilot }))
    go(0)
    setMode('boss')
    if (imported) {
      close()
      notice(imported.note)
      return
    }
    detail(jobs.find((j) => j.id === id))
  }
  const selectedIds = new Set(selected)
  const options = visible.filter((j) => !j.referenceOnly && !done(j)),
    chosen = options.filter((j) => selectedIds.has(j.id))
  const n = chosen.length,
    m = chosen.filter((j) => j.email).length,
    b = chosen.filter(isBoss).length
  const onSite = n ? !b && !m : portal || mode === 'web'
  const all = n > 0 && n === options.length
  function selectFirst(count) {
    setSelected(options.slice(0, count).map((j) => j.id))
  }
  function selectAll(v) {
    selectFirst(v ? options.length : 0)
  }
  function changeFilter(fn, v) {
    setSelected([])
    setAmount(15)
    fn(v)
  }
  function changeCity(v) {
    changeFilter(setCity, v)
    if (!tab) search(resume, v, query.trim())
  }
  function choose(job, value) {
    setSelected((old) => (value ? [...old, job.id] : old.filter((id) => id !== job.id)))
  }
  async function pin(j) {
    try {
      const on = !pins.includes(j.id)
      const result = await api('pin', { id: j.id, value: on })
      setState((s) => ({ ...s, pins: result }))
      if (!on && tab === 1) choose(j, false)
      notice(on ? '已加入我的收藏' : '已取消收藏')
    } catch (e) {
      notice(e.message)
    }
  }
  const selectBox = () => (
    <Checkbox
      label="全选当前筛选结果"
      checked={all}
      partial={n > 0 && !all}
      disabled={!options.length}
      change={selectAll}
    />
  )
  function apply(set) {
    if (!set.length) return notice('请先勾选想投递的岗位')
    setModal({ type: set.every(isBoss) ? 'greet' : 'batch', jobs: set })
  }
  function checkResumes(list) {
    if (!resume) return notice('请先导入对应简历。')
    setModal({ type: 'check', jobs: list })
  }
  const bar = (
    <PilotBar
      pilot={pilot}
      browser={browser}
      resume={resume}
      scope={scope}
      librarySize={jobs.filter(isBoss).length}
      start={start}
      pastePage={pastePage}
      history={tab === 2}
      showRecords={() => go(2)}
      onlyLive={onlyLive}
      setOnlyLive={toggleLive}
    />
  )
  function record(rec) {
    setState((s) => ({ ...s, records: [rec, ...s.records.filter((r) => r.id !== rec.id)] }))
    if (rec.status !== 'failed' || rec.needsReview) choose(rec, false)
  }
  const detail = (j) => setModal({ type: 'detail', job: j })
  const searchLabel = tab === 1 ? '筛选收藏' : '联网搜索'
  const bossSearch = tab === 0 && mode === 'boss' && pilot.info?.operation === 'search'
  const findingJobs = tab === 0 && (mode === 'boss' ? bossSearch && pilot.info.running : busy)
  return (
    <>
      <header>
        <div className="wrap top">
          <button className="brand" onClick={() => go(0)}>
            <img src="/mark.svg" alt="" />
            职航
          </button>
          <nav>
            {sections.map(([text, I], i) => (
              <button key={text} onClick={() => go(i)} className={tab === i ? 'current' : ''}>
                <I />
                {text}
              </button>
            ))}
          </nav>
          <div className="userbar">
            <button
              className="prefs"
              title="投递设置"
              aria-label="投递设置"
              onClick={() => setSettings(true)}
            >
              <Settings />
              <span>投递设置</span>
              {mail.from && <i />}
            </button>
            <span className="line" />
            <button className="user" aria-label="简历信息" onClick={account}>
              <b>{p?.name?.slice(0, 1) || <FileText />}</b>
              <span>{p?.name || '我的简历'}</span>
              <ChevronDown />
            </button>
          </div>
        </div>
      </header>
      <main className="wrap">
        {tab === 2 && bar}
        {tab === 2 ? (
          <History
            records={records}
            checkResumes={checkResumes}
            back={() => go(0)}
            retry={(r) => {
              const j = jobs.find((a) => r.id === a.id)
              if (r.needsReview && (!resume || !j?.email || j.email !== r.email))
                return apply([{ ...r, reviewOnly: true }])
              j ? apply([j]) : notice('当前简历或岗位不可用，请先重新匹配。')
            }}
          />
        ) : (
          <>
            {(tab === 0 || !resume) && <Banner resume={resume} open={account} upload={upload} />}
            {!resume ? (
              <div className="panel">
                <Empty
                  icon={Upload}
                  title="导入你的第一份简历"
                  detail="支持 DOCX、PDF 和 TXT 文件，简历会在本机解析。"
                  action={upload}
                  button="选择文件"
                />
              </div>
            ) : (
              <>
                {(mode === 'boss' ||
                  mode === '' ||
                  (!portal && pilot.info?.connected) ||
                  pilot.info?.locked ||
                  pilot.info?.running) &&
                  bar}
                <div className="sectionbar">
                  <div className="titlegroup">
                    <h2>{tab ? '我的收藏' : '推荐岗位'}</h2>
                    <span className="count">{visible.length}</span>
                    {!tab &&
                      (mode === 'boss' ? (
                        <button className="refresh boss-link" onClick={bossPanel}>
                          手动添加职位
                          <ArrowUpRight />
                        </button>
                      ) : (
                        <button
                          title="刷新岗位"
                          className="refresh"
                          disabled={busy}
                          onClick={() => search(resume, city, query, true)}
                        >
                          <RefreshCw className={busy ? 'spin' : ''} />
                          <span>{busy ? '匹配中' : '刷新'}</span>
                        </button>
                      ))}
                  </div>
                  <div className="filters">
                    <form
                      className="search"
                      onSubmit={(e) => {
                        e.preventDefault()
                        if (tab === 1) return
                        if (mode === 'boss') start('search')
                        else search(resume, city, query.trim(), true)
                      }}
                    >
                      <button title={searchLabel} aria-label={searchLabel}>
                        <Search />
                      </button>
                      <input
                        type="search"
                        aria-label="搜索岗位或公司"
                        value={query}
                        placeholder={tab === 1 ? '在收藏中搜索' : '搜索岗位或公司'}
                        maxLength={40}
                        onChange={(e) => changeFilter(setQuery, e.target.value)}
                      />
                    </form>
                    <Picker
                      label="工作城市"
                      icon={MapPin}
                      choices={cities}
                      value={city}
                      change={changeCity}
                      active={city && city !== prefer}
                    />
                    <Picker
                      label="排序"
                      icon={ArrowDownWideNarrow}
                      choices={sorts}
                      value={sort}
                      change={(v) => {
                        setAmount(15)
                        setSort(v)
                      }}
                      active={sort !== 'match'}
                    />
                  </div>
                </div>
                <section className="panel" aria-label="岗位列表">
                  <div className="channels">
                    {modes.map(([v, label]) => (
                      <button
                        key={v}
                        className={mode === v ? 'selected' : ''}
                        aria-pressed={mode === v}
                        onClick={() => {
                          setFresh(false)
                          setOnlyRound(false)
                          changeFilter(setMode, v)
                        }}
                      >
                        {label}
                        <span>{v ? pool.filter((j) => channel(j) === v).length : pool.length}</span>
                      </button>
                    ))}
                    {mode === 'boss' ? (
                      <small>
                        {activeList
                          ? (pilot.info.imported ? '本次导入' : '本次搜索') + ' · 已去重'
                          : '本机累计 ' + jobs.filter(isBoss).length + ' 个'}
                      </small>
                    ) : portal ? (
                      <small>公开职位 · 原站申请</small>
                    ) : (
                      <button className="addboss" onClick={bossPanel}>
                        <Plus />
                        添加 BOSS 职位
                      </button>
                    )}
                  </div>
                  {tab === 0 && !portal && busy && (
                    <div className="portal-status">
                      <PublicProgress searcher={searcher} />
                    </div>
                  )}
                  {tab === 0 && portal && (
                    <PortalSummary
                      searcher={searcher}
                      mode={mode}
                      session={state.portalWindow}
                      control={(action, key, source) =>
                        searcher.control(resume.version, action, key, source)
                      }
                      counts={counts}
                      onlyRound={onlyRound}
                      changeRound={(v) => changeFilter(setOnlyRound, v)}
                      retry={() =>
                        search(resume, city, query.trim() || status?.keys?.at(-1) || '', true, mode)
                      }
                      terms={p.keywords || []}
                      extend={(word) => {
                        changeFilter(setQuery, '')
                        search(resume, city, word, true)
                      }}
                    />
                  )}
                  {tab === 0 && (
                    <JobFilters
                      role={p.role}
                      focused={focused}
                      setFocused={(value) => changeFilter(setFocused, value)}
                      prefs={prefs}
                      hidden={hidden}
                      change={changePrefs}
                      mode={mode}
                      fresh={fresh}
                      setFresh={(v) => changeFilter(setFresh, v)}
                      newCount={
                        activeList && mode === 'boss'
                          ? (pilot.info.newIds || []).length
                          : portal && counts.ids.size
                            ? counts.newIds.size
                            : null
                      }
                    />
                  )}
                  <div className="grid tablehead">
                    <div>{selectBox()}</div>
                    <span>岗位信息</span>
                    <span>薪资范围</span>
                    <span>地点 / 要求</span>
                    <span className="skillcol">匹配技能</span>
                    <span className="via">投递方式</span>
                    <button
                      className={'sortscore' + (sort === 'match' ? ' on' : '')}
                      onClick={() => setSort('match')}
                    >
                      匹配度 {sort === 'match' && <ArrowDownWideNarrow />}
                    </button>
                    <span className="actions">操作</span>
                  </div>
                  {visible.slice(0, amount).map((j) => (
                    <article
                      className={'grid row' + (selectedIds.has(j.id) ? ' picked' : '')}
                      key={j.id}
                      onClick={() => detail(j)}
                    >
                      <label className="pick" onClick={(e) => e.stopPropagation()}>
                        <Checkbox
                          label={'选择 ' + j.title}
                          checked={selectedIds.has(j.id) && !done(j)}
                          disabled={j.referenceOnly || !!done(j)}
                          change={(on) => choose(j, on)}
                        />
                      </label>
                      <div className="job-line">
                        <Company name={j.company} />
                        <div>
                          <div className="role-line">
                            <button className="job-title" title={j.title}>
                              {j.title}
                            </button>
                            {j.directionNote && (
                              <span
                                className="direction-note"
                                title="职位名称较宽泛，点击查看职责和技术标签"
                              >
                                {j.directionNote}
                              </span>
                            )}
                            {!!j.blockers?.length && (
                              <span
                                className="fit-flag"
                                title={j.blockers.join('、')}
                                aria-label={'门槛不符，' + j.blockers.join('、')}
                              >
                                <TriangleAlert />
                              </span>
                            )}
                          </div>
                          <p title={j.company}>{j.company}</p>
                        </div>
                      </div>
                      <span className={'salary' + (j.salary === '面议' ? ' openpay' : '')}>
                        {j.salary}
                      </span>
                      <div className="place">
                        <div>{j.city}</div>
                        <p>
                          {[
                            j.experience === '未注明'
                              ? j.type === '未注明'
                                ? ''
                                : j.type
                              : j.experience,
                            j.education === '未注明'
                              ? ''
                              : j.education.replace(/及以上/, '').replace(' / ', '/'),
                          ]
                            .filter(Boolean)
                            .join(' · ') || '要求未注明'}
                        </p>
                      </div>
                      <div className="skillcol">
                        <Tags job={j} />
                      </div>
                      <div className="via">
                        <Channel job={j} record={byId[j.id]} />
                      </div>
                      <div className="sc">
                        <Score job={j} />
                      </div>
                      <div className="actions">
                        <Star active={pins.includes(j.id)} toggle={() => pin(j)} />
                        <button className="icon detail" title="查看详情" aria-label="查看详情">
                          <ChevronRight />
                        </button>
                      </div>
                    </article>
                  ))}
                  {!visible.length &&
                    (findingJobs ? (
                      <Empty
                        icon={LoaderCircle}
                        title="正在查找匹配岗位…"
                        detail="将根据简历技能、经验、学历和工作地点进行排序。"
                      />
                    ) : tab === 1 && !pins.length ? (
                      <Empty
                        icon={Bookmark}
                        title="还没有收藏岗位"
                        detail="点击岗位右侧的书签，就可以保存到这里。"
                        action={() => go(0)}
                        button="查看推荐岗位"
                      />
                    ) : bossSearch && pilot.info.phase === 'paused' ? (
                      <Empty
                        title="BOSS 搜索已暂停"
                        detail="可以在上方处理暂停的任务，或切换渠道查看其他岗位。"
                      />
                    ) : (
                      <Empty
                        title="没有符合条件的岗位"
                        detail={
                          query && !tab
                            ? '按回车联网搜索这个关键词，或调整筛选条件。'
                            : !tab && p.role && focused && hidden.has('其他方向')
                              ? '当前方向为' +
                                p.role +
                                '。可在搜索设置中补充职位词，或取消“只看简历方向”并调低最低分。'
                              : '尝试更换城市、投递方式或搜索关键词。'
                        }
                        action={() => {
                          reset()
                          setFocused(true)
                          if (!tab) changePrefs(standard)
                          toggleLive(false)
                        }}
                        button="清空筛选"
                      />
                    ))}
                  {visible.length > amount && (
                    <button className="loadmore" onClick={() => setAmount((v) => v + 15)}>
                      查看更多岗位（剩余 {visible.length - amount} 个）
                      <ChevronDown />
                    </button>
                  )}
                </section>
                <div className="footnote">
                  <button onClick={() => setModal({ type: 'sources' })}>
                    <Info />
                    岗位来源与评分说明
                  </button>
                  {status && <span>最近匹配于 {status.time}</span>}
                </div>
                <footer>
                  <div className="wrap bottom">
                    <label>
                      {selectBox()}
                      <span>全选{options.length > 0 ? ' (' + options.length + ')' : ''}</span>
                    </label>
                    {options.length > 3 && (
                      <select
                        className="pick-top"
                        aria-label="按当前排序批量勾选"
                        title="按当前排序替换已有勾选，仍需确认后才会投递"
                        value=""
                        onChange={(e) => selectFirst(Number(e.target.value))}
                      >
                        <option value="" disabled>
                          选前几名
                        </option>
                        {[3, 5, 10, 20, 50]
                          .filter((v) => v < options.length)
                          .map((v) => (
                            <option key={v} value={v}>
                              选前 {v} 个
                            </option>
                          ))}
                      </select>
                    )}
                    <span className="line" />
                    <span className="num">
                      已选 <b>{n}</b> 个岗位
                    </span>
                    {n > 0 && (
                      <button className="text clear" onClick={() => setSelected([])}>
                        清空
                      </button>
                    )}
                    <div className="spacer" />
                    {n > 0 ? (
                      <span className="hint">
                        {[
                          b > 0 && b + ' 个 BOSS 沟通',
                          m > 0 && m + ' 个邮箱直投',
                          n > m + b && n - m - b + ' 个需在原站提交',
                        ]
                          .filter(Boolean)
                          .join('，')}
                      </span>
                    ) : (
                      <span className="hint">
                        <ShieldCheck />
                        {mode === 'boss'
                          ? '先打招呼，对方同意后再发附件'
                          : onSite
                            ? '在招聘原站提交申请'
                            : '确认后才会发送简历'}
                      </span>
                    )}
                    <button className="primary apply" onClick={() => apply(chosen)}>
                      {onSite ? <ArrowUpRight /> : <Send />}
                      {mode === 'boss' || (b > 0 && n === b)
                        ? '一键打招呼'
                        : onSite
                          ? '查看申请清单'
                          : '一键投递'}
                      {n > 0 ? ' (' + n + ')' : ''}
                    </button>
                  </div>
                </footer>
              </>
            )}
          </>
        )}
      </main>
      {modal?.type === 'sources' && (
        <Modal title="岗位来源与评分说明" close={close}>
          <div className="modal-body">
            <h3>BOSS 直聘搜索词</h3>
            <p>{scope.error || scope.words.join('、') || '请先输入关键词'}</p>
            <h3>其他渠道搜索词</h3>
            <p>{status?.keys?.join('、') || '尚未联网搜索'}</p>
            <p>
              前程无忧按每个职位词和城市最多读取 {searcher.limit}{' '}
              页，选择“全部城市”时查广州和深圳。智联招聘读取公开首页。可在渠道内一键扩搜简历职位词，或在专用窗口登录后手动翻页，再同步当前页。
            </p>
            <h3>岗位来源</h3>
            <p>
              BOSS 直聘先按设置搜索公开可见的岗位，逐组翻页并按职位编号去重保存。
              平台要求登录时搜索会暂停，扫码后可继续。打招呼或发送附件前需要登录并确认。
            </p>
            {status?.sources?.map((a) => (
              <p key={a.name}>
                {a.name} · {a.count} 个 {a.error && '（' + a.error + '）'}
              </p>
            ))}
            <p>
              推荐列表合并本地保存的公开招聘信息和联网搜索结果。部分渠道会短时缓存。请查看原文，确认职位仍开放并核对收件人。
            </p>
            <h3>匹配分如何计算</h3>
            <p>
              先识别简历上的求职意向，再参考职位经历和项目技能。“只看简历方向”默认开启，其他方向的岗位不会被选入投递清单。收藏和历史记录不受影响。
            </p>
            <p>
              岗位适配 35 分、技能 40 分、经验 10 分、学历 10 分、城市 5
              分。广州、深圳均有城市加分。默认推荐 40 分及以上岗位，同分优先显示 BOSS
              直聘岗位。点开职位可查看每项得分，匹配分不能预测录用概率。
            </p>
            <p>
              三角图标表示简历与职位的明确要求可能有差距，可在详情中核对。勾选“隐藏门槛不符”仍会保留资料不足的岗位。
            </p>
            <p>
              本轮与新增的数量均在筛选之前统计。新增指读取时尚未收录在本机岗位库的职位。全选只勾选点击时已有的岗位，后续翻页得到的岗位需要重新选择。
            </p>
            <p>
              全选和按排名勾选均包含尚未展开的岗位，跳过已有投递、正在处理及待核对发件的岗位。批量勾选将替换当前选择。
            </p>
          </div>
        </Modal>
      )}
      {modal?.type === 'boss' && (
        <BossSearch
          resume={resume}
          bulk={modal.bulk}
          pausedSearch={pilot.info?.operation === 'search' && pilot.info.reason === 'blank'}
          initialKeyword={
            modal.bulk && pilot.info?.reason === 'blank'
              ? pilot.info.searchStats?.keyword
              : undefined
          }
          initialCity={
            modal.bulk && pilot.info?.reason === 'blank' ? pilot.info.searchStats?.city : undefined
          }
          city={city}
          query={query}
          words={[...scope.keywords, ...scope.customKeywords]}
          close={close}
          added={added}
        />
      )}
      {modal?.type === 'upload' && <Import close={close} accept={changeResume} />}
      {modal?.type === 'profile' && (
        <Profile
          resume={resume}
          changeDirection={changeDirection}
          close={close}
          upload={upload}
          remove={() => changeResume(null).catch((e) => notice(e.message))}
        />
      )}
      {modal?.type === 'detail' && (
        <Detail
          job={modal.job}
          record={byId[modal.job.id]}
          close={close}
          apply={() => apply([modal.job])}
          pinned={pins.includes(modal.job.id)}
          pin={() => pin(modal.job)}
        />
      )}
      {modal?.type === 'batch' && (
        <Batch
          jobs={modal.jobs}
          resume={resume}
          close={close}
          mail={mail}
          configure={() => setSettings(true)}
          onRecord={record}
          records={byId}
          automate={modal.manual ? null : apply}
        />
      )}
      {['check', 'greet'].includes(modal?.type) && (
        <BossConfirm
          jobs={modal.jobs}
          records={records}
          resume={resume}
          pilot={pilot}
          checking={modal.type === 'check'}
          close={close}
          manual={(items) => setModal({ type: 'batch', jobs: items, manual: true })}
        />
      )}
      {settings && (
        <MailSettings
          resume={resume}
          close={() => setSettings(false)}
          mail={mail}
          save={(v) => {
            setMail(v)
            setSettings(false)
            notice(v.from ? '邮箱已连接' : '邮箱设置已清除')
          }}
        />
      )}
      {browser.help && <BrowserSetup browser={browser} />}
      {msg && (
        <div className="toast" role="status">
          {msg}
        </div>
      )}
    </>
  )
}
createRoot(document.getElementById('root')).render(<App />)

import React, { useEffect, useRef, useState } from 'react'
import {
  ArrowUpRight,
  LoaderCircle,
  Plus,
  TriangleAlert,
  Square,
  MonitorUp,
  X,
  RefreshCw,
  Search,
} from 'lucide-react'
import { pageChoices, portals } from '../shared/portals.mjs'
import { api } from './ui'
import { mergeSearchJobs, runPublicSearch, readPageLimit, savePageLimit } from './portal-search'
import { isBoss } from './boss'

const time = () =>
  new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
const label = (key) => portals.find(([id]) => id === key)?.[1]

export function usePublicSearch({ setState, notice, resetScope, session }) {
  const generation = useRef(0)
  const cancel = useRef(false)
  const [status, setStatus] = useState(null)
  const [progress, setProgress] = useState(null)
  const [stopping, setStopping] = useState(false)
  const [working, setWorking] = useState('')
  const [limit, setLimit] = useState(readPageLimit)
  useEffect(() => {
    if (!session || working) return
    let ended = false
    async function checkWindow() {
      const current = await api('portal/window').catch(() => null)
      if (current && !ended)
        setState((s) =>
          s.portalWindow === session ? { ...s, portalWindow: current.portalWindow } : s,
        )
    }
    window.addEventListener('focus', checkWindow)
    return () => {
      ended = true
      window.removeEventListener('focus', checkWindow)
    }
  }, [session, working, setState])
  function reset(keepResults = false) {
    generation.current++
    setProgress(null)
    setStopping(false)
    if (!keepResults) setStatus(null)
    else if (progress) setStatus((old) => old && { ...old, stopped: true })
    setWorking('')
  }
  function stop() {
    cancel.current = true
    setStopping(true)
  }
  function receive(response) {
    setState((s) => ({ ...s, jobs: mergeSearchJobs(s.jobs, response, isBoss) }))
  }
  async function search(r, location, q = '', announce = false, retryPortal = '') {
    if (!r) return
    const ticket = ++generation.current
    const stale = () => generation.current !== ticket
    cancel.current = false
    setStopping(false)
    setStatus(null)
    resetScope()
    const terms = Array.isArray(q) ? q : q.trim() ? [q.trim()] : r.profile.keywords.slice(0, 1)
    const body = {
      version: r.version,
      city: location === '远程' ? '' : location,
      query: Array.isArray(q) ? q[0] : q.trim(),
      retryPortal: retryPortal || undefined,
    }
    const publish = (info) => setStatus({ ...info, time: time(), city: location })
    try {
      const info = await runPublicSearch({
        body,
        terms,
        maxPages: limit,
        stale,
        stopped: () => cancel.current,
        request: (data) => api('search', data),
        onProgress: setProgress,
        onBatch: (res, data) => {
          receive(res)
          publish(data)
        },
      })
      if (stale() || !info) return
      publish(info)
      if (info.stopped) notice('已停止搜索，已读取的岗位已保存在本机。')
      else if (info.noKeywords) notice('未能识别求职方向，请输入职位后按回车联网搜索。')
      else if (info.sources.length && info.sources.every((s) => s.error))
        notice('公开渠道暂时无法连接，已保留本地岗位。')
      else if (announce)
        notice(info.updated ? '已更新岗位匹配结果' : '暂无新增结果，保留本地岗位。')
    } catch (e) {
      if (!stale()) notice(e.message)
    } finally {
      if (!stale()) {
        setProgress(null)
        setStopping(false)
      }
    }
  }
  async function control(version, action, portal, source) {
    if (working) return
    setWorking(action)
    try {
      const res = await api('portal/window', {
        version,
        action,
        portal,
        keyword: source?.keyword,
        city: source?.city,
      })
      setState((s) =>
        s.resume?.version !== version
          ? s
          : {
              ...s,
              portalWindow: res.portalWindow,
              jobs: res.jobs ? mergeSearchJobs(s.jobs, res, isBoss) : s.jobs,
            },
      )
      if (action === 'sync') {
        const key = portal + '@' + res.portalWindow.city
        const saved = res.jobs.map((job) => job.id)
        setStatus((old) => {
          const sources = old?.sources || []
          const prev = sources.find((s) => s.target === key)
          const all = new Set([...(prev?.ids || []), ...saved])
          const updated = {
            ...res.portalWindow,
            name: label(portal) + '（' + res.portalWindow.city + '）',
            target: key,
            ...prev,
            ids: [...all],
            count: all.size,
            newIds: [...new Set([...(prev?.newIds || []), ...res.newIds])],
            synced: (prev?.synced || 0) + 1,
            duplicates:
              (prev?.duplicates || 0) + (prev?.ids?.length || 0) + saved.length - all.size,
          }
          return {
            ...old,
            sources: prev ? sources.map((s) => (s === prev ? updated : s)) : [...sources, updated],
            time: time(),
          }
        })
        notice('当前页已同步 ' + saved.length + ' 个岗位，本机新增 ' + res.newIds.length + ' 个。')
      }
    } catch (e) {
      notice(e.message)
      const current = await api('portal/window').catch(() => null)
      if (current)
        setState((s) =>
          s.resume?.version === version ? { ...s, portalWindow: current.portalWindow } : s,
        )
    } finally {
      setWorking('')
    }
  }
  return {
    status,
    progress,
    busy: !!progress,
    stopping,
    working,
    search,
    reset,
    stop,
    control,
    limit,
    changeLimit: (value) => {
      savePageLimit(value)
      setLimit(value)
    },
  }
}

export function PublicProgress({ searcher }) {
  const { progress: p, stopping, stop } = searcher
  if (!p) return null
  const site = p.targets?.every((t) => t.startsWith('51job@')) ? '前程无忧' : '公开岗位'
  return (
    <div className="portal-progress" role="status">
      <LoaderCircle className="spin" />
      <span>
        {site} · {p.keyword || '匹配中'}
        {p.total > 1 ? '（' + p.index + '/' + p.total + '）' : ''} · 第 {p.page} 页
      </span>
      <button onClick={stop} disabled={stopping}>
        <Square />
        {stopping ? '本页完成后停止' : '停止搜索'}
      </button>
    </div>
  )
}

export function PortalSummary({
  searcher,
  mode,
  session,
  retry,
  terms,
  extend,
  counts,
  onlyRound,
  changeRound,
  control,
}) {
  const { status, busy, working, limit, changeLimit } = searcher
  const sources = status?.sources?.filter((s) => s.portal === mode) || []
  const errors = [...new Set(sources.map((s) => s.error).filter(Boolean))]
  const reasons = [...new Set(sources.map((s) => s.moreReason).filter(Boolean))]
  const words = status?.keys || []
  const more = terms.filter((word) => !words.includes(word))
  const matching = session?.portal === mode
  return (
    <div className="portal-status">
      <PublicProgress searcher={searcher} />
      {!!sources.length && (
        <>
          <div className="portal-topline">
            <strong>
              {status.stopped ? '已停止' : '本轮搜索'} · {words.join('、') || sources[0].keyword}
            </strong>
            <span>
              {counts.pages} 页{sources.some((s) => s.synced) ? ' + 手动同步' : ''} · 去重后{' '}
              {counts.ids.size} 个 · 新增 {counts.newIds.size} 个
            </span>
            {!!counts.ids.size && (
              <button
                className={'portal-filter' + (onlyRound ? ' active' : '')}
                aria-pressed={onlyRound}
                onClick={() => changeRound(!onlyRound)}
              >
                只看本轮
              </button>
            )}
            {mode === '51job' && (
              <label className="page-limit">
                每词每城最多
                <select
                  aria-label="前程无忧每词每城页数"
                  disabled={busy}
                  value={limit}
                  onChange={(e) => changeLimit(Number(e.target.value))}
                >
                  {pageChoices.map((n) => (
                    <option key={n} value={n}>
                      {n} 页
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          <div className="portal-cities">
            {sources.map((s) => (
              <div key={s.name}>
                <span>
                  {s.city} · {s.error && !s.count ? '未更新' : '读取 ' + s.count + ' 个'}
                </span>
                {s.searchUrl && (
                  <>
                    <a
                      href={s.searchUrl}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={s.name + '原站搜索'}
                    >
                      原站搜索
                      <ArrowUpRight />
                    </a>
                    <button
                      disabled={!!working || (!!session && !matching)}
                      onClick={() => control('open', mode, s)}
                      title={'在专用窗口打开' + s.city + '「' + s.keyword + '」'}
                    >
                      <MonitorUp />
                      {matching && session.city === s.city && session.keyword === s.keyword
                        ? '查看窗口'
                        : '打开专用窗口'}
                    </button>
                  </>
                )}
              </div>
            ))}
          </div>
          {!busy && !!terms.length && (
            <div className="portal-terms">
              {terms.length > 1 && (
                <button
                  className="expand-all"
                  disabled={!!working}
                  title="按简历职位词依次搜索前程无忧和智联招聘并合并结果"
                  onClick={() => extend(terms)}
                >
                  <Search />
                  一键扩搜 {terms.length} 个词
                </button>
              )}
              {!!more.length && (
                <>
                  单独补搜
                  {more.map((word) => (
                    <button key={word} disabled={!!working} onClick={() => extend(word)}>
                      <Plus />
                      {word}
                    </button>
                  ))}
                </>
              )}
            </div>
          )}
          {!!errors.length && (
            <div className="portal-error">
              <TriangleAlert />
              {errors.join(' ')}
              {!busy && (
                <button className="text" disabled={!!working} onClick={retry}>
                  重新尝试
                </button>
              )}
            </div>
          )}
        </>
      )}
      {!busy && !sources.length && (
        <span>输入职位词后按回车搜索，勾选岗位后可逐个在原站申请。</span>
      )}
      {!!reasons.length && !matching && (
        <span className="portal-help">{reasons.join(' ')} 可在专用窗口手动翻页后同步。</span>
      )}
      {(session || working) && (
        <div className="portal-session">
          {working && (
            <span>
              <LoaderCircle className="spin" />
              {working === 'open'
                ? '正在打开专用窗口…'
                : working === 'sync'
                  ? '正在读取当前页…'
                  : '正在关闭…'}
            </span>
          )}
          {!working && session && (
            <>
              <span>
                {label(session.portal)} · {session.city} · {session.keyword}
              </span>
              {matching ? (
                <>
                  <span>在专用窗口的搜索页登录或翻页后同步</span>
                  <button
                    disabled={busy}
                    title={busy ? '请等待公开搜索结束或先停止搜索' : '只读取专用窗口中的职位列表'}
                    onClick={() => control('sync', mode)}
                  >
                    <RefreshCw />
                    同步当前页
                  </button>
                </>
              ) : (
                <span>切换平台前请关闭现有专用窗口</span>
              )}
              <button onClick={() => control('close', session.portal)}>
                <X />
                关闭窗口
              </button>
            </>
          )}
        </div>
      )}
    </div>
  )
}

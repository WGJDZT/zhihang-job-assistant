import React, { useEffect, useRef, useState } from 'react'
import {
  ScanLine,
  Search,
  Pause,
  Play,
  LogOut,
  RefreshCw,
  StopCircle,
  SquareArrowOutUpRight,
  AlertTriangle,
  FileText,
  X,
  MessageCircle,
  LoaderCircle,
  ShieldCheck,
  Send,
  MonitorCheck,
  ClipboardCheck,
  Undo2,
} from 'lucide-react'
import { api, Modal, Company } from './ui'
import { ScopeButton, SearchStats } from './search-options'
import { remainingJobs, reviewBatch } from './batch-review'
import { bossSearchUrl } from '../server/boss.mjs'
import { BrowserChoice } from './browser-sync'
import './batch-review.css'

const submitted = (r) => r.status !== 'failed' || r.needsReview
export function usePilot(state, setState, setSelected, browserActive = false) {
  const [updating, setUpdating] = useState(false)
  const [fault, setFault] = useState('')
  const [outdatedVersion, setOutdatedVersion] = useState(null)
  const revision = useRef(null),
    turn = useRef(0)
  const info = state?.pilot
  const version = state?.resume?.version
  useEffect(() => {
    if (!info || browserActive) return
    if (revision.current === null) revision.current = info.revision
    let ended = false,
      snapshot = '',
      timer
    async function poll() {
      const stamp = turn.current
      try {
        const {
          jobs,
          records,
          full,
          stale,
          unchanged,
          stamp: nextStamp,
          ...next
        } = await api(
          'boss/status?since=' +
            revision.current +
            '&version=' +
            encodeURIComponent(version || '') +
            '&stamp=' +
            snapshot,
        )
        if (ended || stamp !== turn.current) return
        if (unchanged) {
          setFault((old) => (old.startsWith('本机服务连接中断') ? '' : old))
          return
        }
        if (stale) {
          setOutdatedVersion(version || '')
          setFault('简历或服务已更新，请刷新网页。')
          return
        }
        if (full) {
          const all = await api('state')
          if (ended || stamp !== turn.current) return
          if (version !== all.resume?.version) {
            setOutdatedVersion(version || '')
            setFault('简历或服务已更新，请刷新网页。')
            return
          }
          revision.current = all.pilot.revision
          snapshot = ''
          setState((s) => ({ ...s, ...all }))
          const done = new Set(all.records.filter(submitted).map((r) => r.id))
          setSelected((old) => old.filter((id) => !done.has(id)))
        } else {
          revision.current = next.revision
          snapshot = nextStamp || ''
          setState((s) => {
            let merged = s.jobs
            if (jobs?.length) {
              const map = new Map(s.jobs.map((job) => [job.id, job]))
              for (const job of jobs) map.set(job.id, job)
              merged = [...map.values()]
            }
            return { ...s, jobs: merged, records: records || s.records, pilot: next }
          })
          if (records) {
            const done = new Set(records.filter(submitted).map((r) => r.id))
            setSelected((old) => old.filter((id) => !done.has(id)))
          }
        }
        setFault((old) => (old.startsWith('本机服务连接中断') ? '' : old))
      } catch {
        if (!ended) setFault('本机服务连接中断，请检查投递记录后再继续。')
      } finally {
        if (!ended) timer = setTimeout(poll, info.running ? 950 : info.connected ? 2800 : 6500)
      }
    }
    timer = setTimeout(poll, info.running ? 550 : info.connected ? 2000 : 6000)
    return () => {
      ended = true
      clearTimeout(timer)
    }
  }, [!!info, info?.running, info?.connected, version, browserActive])
  async function command(action, params = {}) {
    if (updating) return false
    ++turn.current
    setUpdating(true)
    setFault('')
    try {
      const next = await api('boss/control', { version, action, ...params })
      setState((s) => ({ ...s, pilot: next }))
      return true
    } catch (e) {
      setFault(e.message)
      throw e
    } finally {
      setUpdating(false)
    }
  }
  return {
    info,
    command,
    updating,
    fault,
    stale: outdatedVersion === (version || ''),
    clear: () => setFault(''),
  }
}

// Both the search bar and the review dialog can own the active login flow.
// Keep recovery controls reachable while the native dialog blocks the page.
function TaskControls({ pilot }) {
  const { info, command, updating } = pilot
  const paused = info.phase === 'paused'
  const disabled = updating || info.phase === 'stopping'
  const action = (name) => () => command(name).catch(() => {})
  let resumeLabel = '继续任务'
  const blank = info.reason === 'blank'
  const canRetry = !blank || ['search', 'login'].includes(info.operation)
  if (blank) resumeLabel = '重试打开'
  if (info.reason === 'lostSearch') resumeLabel = '恢复原搜索'
  if (info.reason === 'minimized') resumeLabel = '还原并继续'
  if (info.reason === 'login' && !info.browserActive) {
    if (info.operation === 'search') resumeLabel = '扫码继续搜索'
    if (info.operation === 'login') resumeLabel = '继续登录'
  }
  return (
    <>
      {(info.connected || info.browserActive) && (
        <button className="text focus-boss" onClick={action('focus')} disabled={updating}>
          <SquareArrowOutUpRight />
          {info.browserActive ? '查看职位页' : '查看窗口'}
        </button>
      )}
      {info.running && info.phase !== 'login' && (
        <button className="secondary" onClick={action('pause')} disabled={disabled}>
          <Pause />
          暂停
        </button>
      )}
      {(paused || info.running) && (
        <button className="secondary" onClick={action('stop')} disabled={disabled}>
          <StopCircle />
          停止
        </button>
      )}
      {paused && blank && info.operation === 'search' && info.searchStats?.keyword && (
        <a
          className="secondary"
          href={bossSearchUrl(info.searchStats.keyword, info.searchStats.city)}
          target="_blank"
          rel="noreferrer"
        >
          <SquareArrowOutUpRight />
          原站搜索
        </a>
      )}
      {paused && canRetry && (
        <button className="primary" disabled={disabled} onClick={action('resume')}>
          {info.reason === 'login' ? <ScanLine /> : <Play />}
          {resumeLabel}
        </button>
      )}
    </>
  )
}

export function PilotBar({
  pilot,
  browser,
  resume,
  scope,
  librarySize,
  start,
  pastePage,
  history,
  showRecords,
  onlyLive,
  setOnlyLive,
}) {
  const { info: p, command, updating, fault, clear } = pilot
  if (!resume || !p) return null
  const wait = p.phase === 'paused',
    active = p.running,
    locked = active || wait
  const watch = p.watchIds.length
  const action = (a, v) => () => command(a, v).catch(() => {})
  const nextTime = p.nextCheck
    ? new Date(p.nextCheck).toLocaleTimeString('zh-CN', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })
    : ''
  const text =
    p.phase === 'offline' &&
    !p.reason &&
    !p.searched &&
    !p.connected &&
    p.note?.startsWith('在本机')
      ? scope.summary
      : p.note
  const repeat = p.connected && p.searched
  return (
    <section
      className={
        'pilot' + (wait || fault ? ' attention' : '') + (!locked && !p.connected ? ' initial' : '')
      }
      aria-label="BOSS 直聘自动化"
    >
      <div className="pilot-line">
        <span className="pilot-mark">
          {wait || fault ? (
            <AlertTriangle />
          ) : p.phase === 'login' ? (
            <ScanLine />
          ) : active ? (
            <LoaderCircle className="spin" />
          ) : p.loggedIn ? (
            <MonitorCheck />
          ) : (
            <Search />
          )}
        </span>
        <div className="pilot-body">
          <div className="pilot-title">
            <strong>BOSS 直聘</strong>
            <span>
              {wait
                ? '已暂停'
                : p.phase === 'login'
                  ? '等待扫码'
                  : active
                    ? '执行中'
                    : p.loggedIn
                      ? '已登录'
                      : '公开搜索'}
            </span>
            {!history && (!locked || p.reason === 'blank') && <BrowserChoice browser={browser} />}
            {p.total > 0 && ['greet', 'attach'].includes(p.operation) && (
              <small>
                {p.position} / {p.total}
              </small>
            )}
          </div>
          <p role="status">{fault || (!locked && p.browserSearch && browser.issue) || text}</p>
          {p.total > 0 && p.operation !== 'login' && (
            <div className="pilot-progress">
              <i style={{ width: Math.round((p.position * 100) / p.total) + '%' }} />
            </div>
          )}
        </div>
        <div className="pilot-actions">
          {fault && (
            <button className="icon" title="关闭提示" onClick={clear}>
              <X />
            </button>
          )}
          <TaskControls pilot={pilot} />
          {wait &&
            !history &&
            browser.enabled &&
            p.reason === 'blank' &&
            ['search', 'login'].includes(p.operation) && (
              <button className="secondary" disabled={updating} onClick={() => start('search')}>
                日常浏览器搜岗
              </button>
            )}
          {!history && (!locked || (wait && p.reason === 'blank' && p.operation === 'search')) && (
            <button className="text" onClick={pastePage} disabled={updating || !!watch}>
              <ClipboardCheck />
              粘贴整页
            </button>
          )}
          {!locked && !p.loggedIn && !browser.enabled && (!p.builtIn || browser.manual) && (
            <button className="text login-boss" onClick={action('login')} disabled={updating}>
              <ScanLine />
              扫码登录
            </button>
          )}
          {!locked && !history && <ScopeButton scope={scope} disabled={updating} />}
          {!locked && p.connected && !browser.enabled && (
            <button className="secondary sync" onClick={() => start('sync')} disabled={updating}>
              <ClipboardCheck />
              同步当前页
            </button>
          )}
          {!locked && (
            <button
              className="primary start-boss"
              disabled={updating}
              onClick={() => start('search')}
            >
              {repeat ? <RefreshCw /> : <Search />}
              {repeat ? '重新搜岗' : '一键搜岗'}
            </button>
          )}
          {p.connected && !locked && (
            <button
              className="icon"
              title="关闭专用窗口并停止自动检查"
              aria-label="断开 BOSS"
              onClick={action('disconnect')}
              disabled={updating}
            >
              <LogOut />
            </button>
          )}
        </div>
      </div>
      {p.recovery && !locked && !history && (
        <div className="pilot-sub recovery">
          <span>
            上次搜索中断，已保存 {p.recovery.pages} 页，完成 {p.recovery.completed} /{' '}
            {p.recovery.groups} 组
          </span>
          <button className="text" onClick={() => start('recover-search')} disabled={updating}>
            <Play />
            继续上次搜索
          </button>
          <button className="text" onClick={action('discard-search')} disabled={updating}>
            放弃进度
          </button>
        </div>
      )}
      {p.checkpointError && (
        <p className="notice warn">搜索进度暂时无法写入本机，关闭服务后可能无法续搜。</p>
      )}
      {!history && <SearchStats info={p} />}
      {(watch > 0 ||
        (!history && p.searched) ||
        p.operation === 'greet' ||
        p.operation === 'attach') && (
        <div className="pilot-sub">
          {!history &&
            (p.searched ? (
              <div className="library-switch" aria-label="BOSS 岗位范围">
                <button aria-pressed={onlyLive} onClick={() => setOnlyLive(true)}>
                  {p.imported ? '本次导入' : '本次搜索'} {p.ids.length}
                </button>
                <button aria-pressed={!onlyLive} onClick={() => setOnlyLive(false)}>
                  累计岗位 {librarySize}
                </button>
              </div>
            ) : (
              <span>本机累计 {librarySize} 个 BOSS 岗位</span>
            ))}
          {watch > 0 && (
            <>
              <span>
                {watch} 个会话等待同意 {nextTime && !locked ? '· 下次检查 ' + nextTime : ''}
              </span>
              <button className="text" onClick={action('unwatch')}>
                关闭自动检查
              </button>
            </>
          )}
          {!history && (
            <button className="text" onClick={showRecords}>
              查看投递记录
            </button>
          )}
        </div>
      )}
    </section>
  )
}

export function BossConfirm({
  jobs,
  resume,
  pilot,
  close,
  manual,
  checking = false,
  records = [],
}) {
  const { info, command, updating } = pilot
  const [watch, setWatch] = useState(true),
    [checked, setChecked] = useState(false),
    [current, setCurrent] = useState(false)
  const [selection] = useState(jobs)
  const [edits, setEdits] = useState([]),
    [error, setError] = useState('')
  const items = React.useMemo(() => remainingJobs(selection, edits), [selection, edits])
  const blocked = checking ? [] : items.filter((j) => j.blockers?.length).map((j) => j.id)
  const review = React.useMemo(
    () => (checking ? null : reviewBatch(items, records)),
    [checking, items, records],
  )
  const locked = info.running || info.phase === 'paused'
  const signedIn = info.connected && info.loggedIn
  const canManage = locked && ['search', 'login'].includes(info.operation)
  const attachments = checking || watch
  useEffect(() => {
    if (!signedIn || locked) {
      setChecked(false)
      setCurrent(false)
    }
  }, [signedIn, locked])
  function remove(ids) {
    if (updating || !ids.length) return
    setEdits((prior) => [...prior, ids])
    setCurrent(false)
    setError('')
  }
  function undo() {
    if (updating) return
    setEdits((prior) => prior.slice(0, -1))
    // Restoring jobs can expand the list beyond the previously authorized set.
    setChecked(false)
    setCurrent(false)
    setError('')
  }
  async function confirm() {
    if (updating || locked || !items.length) return
    if (!signedIn) return setError('请扫码登录，再核对本次选择。')
    if (attachments && !checked) return setError('请先核对 BOSS 附件文件名和内容。')
    try {
      const ids = items.map((j) => j.id)
      const ok = await command(
        checking ? 'attach' : 'greet',
        checking
          ? { ids, current, confirm: 'send-approved-resume' }
          : { ids, watch, confirm: watch ? 'greet-then-send-approved' : 'greet-only' },
      )
      if (ok) {
        close()
        window.scrollTo(0, 0)
      }
    } catch (e) {
      setError(e.message)
    }
  }
  return (
    <Modal
      title={checking ? '核对同意并发送附件' : '确认批量打招呼'}
      close={close}
      wide
      locked={updating}
    >
      <div className="modal-body confirm-boss">
        <div className="notice top">
          <ShieldCheck />
          {checking
            ? '只检查下列已有会话。明确索要或同意接收、公司职位和附件均匹配时才会发送。'
            : '将逐个点击所选职位的“立即沟通”，使用 BOSS 直聘站内的默认招呼设置。已有沟通或已下线的岗位会跳过，遇到安全验证会暂停。'}
        </div>
        {!checking && (
          <label className="checkline">
            <input
              type="checkbox"
              checked={watch}
              disabled={updating}
              onChange={(e) => {
                setWatch(e.target.checked)
                setChecked(false)
                setError('')
              }}
            />
            对方明确同意后自动发送附件简历
          </label>
        )}
        {attachments && (
          <>
            <div className="attach">
              <FileText />
              <strong title={resume.filename}>{resume.filename}</strong>
              <small>使用 BOSS 上的同名附件</small>
            </div>
            <p>
              {checking
                ? ''
                : '请保持本页和专用浏览器开启。每 10 分钟检查一次，也可在投递记录中立即检查。'}
              请先在 BOSS
              直聘上传一份同名简历。网页无法核对附件内容，文件名重复、未获同意或状态不明时不会发送。
            </p>
            {resume.warning && (
              <div className="notice warn">
                <AlertTriangle />
                {resume.warning}
              </div>
            )}
            {checking && items.length === 1 && signedIn && !locked && (
              <label className="checkline">
                <input
                  type="checkbox"
                  checked={current}
                  disabled={updating}
                  onChange={(e) => setCurrent(e.target.checked)}
                />
                仅检查专用窗口当前打开的会话和附件选择框
              </label>
            )}
          </>
        )}
        <div className="review-heading">
          <h3>
            本次选择
            <small aria-live="polite">
              {items.length} 个岗位
              {review?.companies > 0 && ' · ' + review.companies + ' 家公司'}
              {review?.unknown > 0 && ' · ' + review.unknown + ' 个岗位公司名不明'}
              {edits.length > 0 && ' · 已移除 ' + (selection.length - items.length) + ' 个'}
            </small>
          </h3>
          {edits.length > 0 && (
            <button
              className="text"
              disabled={updating}
              onClick={undo}
              title={'恢复上次移除的 ' + edits.at(-1).length + ' 个岗位'}
            >
              <Undo2 />
              撤销上一步
            </button>
          )}
        </div>
        {!!(blocked.length || review?.repeatedCompanies || review?.recordedCompanies) && (
          <div className="review-options" role="group" aria-label="检查岗位门槛和重复投递">
            {!!blocked.length && (
              <div>
                <span>{blocked.length} 个岗位可能不符合硬性要求</span>
                <button disabled={updating} onClick={() => remove(blocked)}>
                  移除门槛不符
                </button>
              </div>
            )}
            {review.repeatedCompanies > 0 && (
              <div>
                <span>{review.repeatedCompanies} 家公司有多个岗位</span>
                <button
                  disabled={updating}
                  onClick={() => remove(review.lower)}
                  title={'将移除 ' + review.lower.length + ' 个岗位，同分时保留列表中靠前的岗位'}
                >
                  每家公司保留最高分
                </button>
              </div>
            )}
            {review.recordedCompanies > 0 && (
              <div>
                <span>{review.recordedCompanies} 家同名公司已有记录</span>
                <button
                  disabled={updating}
                  onClick={() => remove([...review.recorded])}
                  title={'将移除这 ' + review.recorded.size + ' 个岗位，包含其他渠道的同名公司'}
                >
                  排除有记录的公司
                </button>
              </div>
            )}
          </div>
        )}
        <div className="recipients" role="group" aria-label="待确认岗位">
          {!items.length && (
            <p className="review-empty">已移除全部岗位，可撤销上一步或返回列表重新选择。</p>
          )}
          {items.map((j) => (
            <div className="target-line" key={j.id}>
              <Company name={j.company} />
              <div>
                <strong>{j.title}</strong>
                <p>
                  {j.company} · {j.city}
                  {!checking &&
                    j.blockers?.map((s) => (
                      <span className="review-tag prior" key={s}>
                        {s}
                      </span>
                    ))}
                  {review?.repeated.has(j.id) && <span className="review-tag">同公司多岗</span>}
                  {review?.recorded.has(j.id) && <span className="review-tag prior">已有记录</span>}
                </p>
              </div>
              {j.score != null && <b>{j.score} 分</b>}
              <button
                className="icon"
                title="移除"
                aria-label={'移除 ' + j.company + ' ' + j.title}
                disabled={updating || items.length <= 1}
                onClick={() => remove([j.id])}
              >
                <X />
              </button>
            </div>
          ))}
        </div>
      </div>
      <div className="batch-footer">
        {canManage ? (
          <div className="login-progress">
            <p role="status">{pilot.fault || info.note}</p>
            <div className="pilot-actions">
              <TaskControls pilot={pilot} />
            </div>
          </div>
        ) : locked ? (
          <p className="error">请先完成或结束当前 BOSS 任务。</p>
        ) : !signedIn ? (
          <p className="login-progress" role="status">
            {pilot.fault ||
              '打招呼需在专用窗口扫码，日常浏览器的登录状态仅用于搜岗。登录后会保留勾选，仍需你确认。'}
          </p>
        ) : (
          attachments && (
            <label>
              <input
                type="checkbox"
                checked={checked}
                disabled={updating || !items.length}
                onChange={(e) => {
                  setChecked(e.target.checked)
                  setError('')
                }}
              />
              我已核对 BOSS 同名附件内容，授权获同意后发送
            </label>
          )
        )}
        {error && <p className="error">{error}</p>}
        <div className="modal-footer">
          {!checking ? (
            <button
              className="text"
              disabled={updating || !items.length}
              onClick={() => manual(items)}
            >
              改用手动沟通
            </button>
          ) : (
            <button className="secondary" disabled={updating} onClick={close}>
              取消
            </button>
          )}
          {!signedIn && !locked ? (
            <button
              key="login"
              className="primary"
              disabled={updating || !items.length}
              onClick={() => command('login').catch(() => {})}
            >
              <ScanLine />
              扫码登录
            </button>
          ) : (
            <button
              key="confirm"
              className="primary"
              disabled={updating || locked || !signedIn || !items.length}
              onClick={confirm}
            >
              {checking ? <Send /> : <MessageCircle />}
              {checking ? '检查并发送' : '确认打招呼'}（{items.length}）
            </button>
          )}
        </div>
      </div>
    </Modal>
  )
}

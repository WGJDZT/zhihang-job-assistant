import React, { useEffect, useRef, useState } from 'react'
import {
  ScanLine,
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
} from 'lucide-react'
import { api, Modal, Company } from './ui'
import { ScopeButton, SearchStats } from './search-options'

export function usePilot(state, setState, setSelected) {
  const [updating, setUpdating] = useState(false)
  const [fault, setFault] = useState('')
  const revision = useRef(null),
    turn = useRef(0)
  const info = state?.pilot
  const version = state?.resume?.version
  useEffect(() => {
    if (!info) return
    if (revision.current === null) revision.current = info.revision
    let ended = false,
      timer
    async function poll() {
      const stamp = turn.current
      try {
        const next = await api('boss/status')
        if (ended || stamp !== turn.current) return
        if (next.revision !== revision.current) {
          const all = await api('state')
          if (ended || stamp !== turn.current) return
          if (version !== all.resume?.version) {
            setFault('简历或服务已更新，请刷新网页。')
            return
          }
          revision.current = all.pilot.revision
          setState((s) => ({ ...s, ...all }))
          setSelected((old) =>
            old.filter((id) => !all.records.some((r) => r.id === id && r.status !== 'failed')),
          )
        } else {
          setState((s) => ({ ...s, pilot: next }))
        }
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
  }, [!!info, info?.running, info?.connected, version])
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
  return { info, command, updating, fault, clear: () => setFault('') }
}

export function PilotBar({
  pilot,
  resume,
  scope,
  librarySize,
  start,
  history,
  showRecords,
  onlyLive,
  setOnlyLive,
  minimum,
  setMinimum,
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
    p.phase === 'offline' && !fault && !p.reason && !p.connected && p.note.startsWith('在本机')
      ? scope.summary
      : p.note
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
            <ScanLine />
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
                      ? '已连接'
                      : '未连接'}
            </span>
            {p.total > 0 && p.operation !== 'search' && (
              <small>
                {p.position} / {p.total}
              </small>
            )}
          </div>
          <p role="status">{fault || text}</p>
          {p.total > 0 && (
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
          {p.connected && (
            <button className="text focus-boss" onClick={action('focus')}>
              <SquareArrowOutUpRight />
              查看窗口
            </button>
          )}
          {!locked && !history && <ScopeButton scope={scope} disabled={updating} />}
          {!locked && p.connected && (
            <button className="secondary sync" onClick={() => start('sync')} disabled={updating}>
              <ClipboardCheck />
              同步当前页
            </button>
          )}
          {active && p.phase !== 'login' && (
            <button
              className="secondary"
              onClick={action('pause')}
              disabled={updating || p.phase === 'stopping'}
            >
              <Pause />
              暂停
            </button>
          )}
          {locked && (
            <button
              className="secondary"
              onClick={action('stop')}
              disabled={updating || p.phase === 'stopping'}
            >
              <StopCircle />
              停止
            </button>
          )}
          {wait && (
            <button className="primary" disabled={updating} onClick={action('resume')}>
              <Play />
              继续任务
            </button>
          )}
          {!locked && (
            <button
              className="primary start-boss"
              disabled={updating}
              onClick={() => start(p.connected ? 'search' : 'connect')}
            >
              {p.connected ? <RefreshCw /> : <ScanLine />}
              {p.connected ? '重新搜岗' : '扫码登录并搜岗'}
            </button>
          )}
          {p.connected && !locked && (
            <button
              className="icon"
              title="关闭专用窗口并停止自动检查"
              aria-label="断开 BOSS"
              onClick={action('disconnect')}
            >
              <LogOut />
            </button>
          )}
        </div>
      </div>
      {!history && <SearchStats info={p} />}
      {(watch > 0 ||
        (!history && (p.searched || librarySize > 0)) ||
        p.operation === 'greet' ||
        p.operation === 'attach') && (
        <div className="pilot-sub">
          {!history &&
            (p.searched ? (
              <div className="library-switch" aria-label="BOSS 岗位范围">
                <button aria-pressed={onlyLive} onClick={() => setOnlyLive(true)}>
                  本次搜索 {p.ids.length}
                </button>
                <button aria-pressed={!onlyLive} onClick={() => setOnlyLive(false)}>
                  累计岗位 {librarySize}
                </button>
              </div>
            ) : (
              <span>本机累计 {librarySize} 个 BOSS 岗位</span>
            ))}
          {!history && (
            <label>
              最低匹配分
              <select
                aria-label="BOSS 最低匹配分"
                value={minimum}
                onChange={(e) => setMinimum(Number(e.target.value))}
              >
                {[0, 40, 60, 70, 80, 90].map((n) => (
                  <option key={n} value={n}>
                    {n ? n + ' 分' : '不限'}
                  </option>
                ))}
              </select>
            </label>
          )}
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

export function BossConfirm({ jobs, resume, pilot, close, manual, checking = false }) {
  const { info, command, updating } = pilot
  const [watch, setWatch] = useState(true),
    [checked, setChecked] = useState(false),
    [current, setCurrent] = useState(false)
  const [items, setItems] = useState(jobs),
    [error, setError] = useState('')
  const locked = info.running || info.phase === 'paused'
  const attachments = checking || watch
  async function confirm() {
    if (!info.loggedIn || !info.connected) return setError('请先返回列表，点击“扫码登录并搜岗”。')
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
              onChange={(e) => {
                setWatch(e.target.checked)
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
              <strong>{resume.filename}</strong>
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
            {checking && items.length === 1 && (
              <label className="checkline">
                <input
                  type="checkbox"
                  checked={current}
                  onChange={(e) => setCurrent(e.target.checked)}
                />
                仅检查专用窗口当前打开的会话和附件选择框
              </label>
            )}
          </>
        )}
        <h3>
          本次选择 <small>{items.length} 个岗位</small>
        </h3>
        <div className="recipients">
          {items.map((j) => (
            <div className="target-line" key={j.id}>
              <Company name={j.company} />
              <div>
                <strong>{j.title}</strong>
                <p>
                  {j.company} · {j.city}
                </p>
              </div>
              {j.score != null && <b>{j.score} 分</b>}
              <button
                className="icon"
                title="移除"
                disabled={items.length <= 1}
                onClick={() => setItems(items.filter((i) => i.id !== j.id))}
              >
                <X />
              </button>
            </div>
          ))}
        </div>
        {!info.loggedIn && <p className="error">请先在列表上方扫码登录，再选择要沟通的岗位。</p>}
        {locked && <p className="error">请先完成或结束当前 BOSS 任务。</p>}
      </div>
      <div className="batch-footer">
        {attachments && (
          <label>
            <input
              type="checkbox"
              checked={checked}
              onChange={(e) => {
                setChecked(e.target.checked)
                setError('')
              }}
            />
            我已核对 BOSS 同名附件内容，授权获同意后发送
          </label>
        )}
        {error && <p className="error">{error}</p>}
        <div className="modal-footer">
          {!checking ? (
            <button className="text" onClick={() => manual(items)}>
              改用手动沟通
            </button>
          ) : (
            <button className="secondary" onClick={close}>
              取消
            </button>
          )}
          <button
            className="primary"
            disabled={updating || locked || !info.loggedIn}
            onClick={confirm}
          >
            {checking ? <Send /> : <MessageCircle />}
            {checking ? '检查并发送' : '确认打招呼'}（{items.length}）
          </button>
        </div>
      </div>
    </Modal>
  )
}

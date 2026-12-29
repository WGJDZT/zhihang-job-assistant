import React, { useEffect, useRef, useState } from 'react'
import { CheckCircle2, Copy, Monitor, ChevronDown, RefreshCw } from 'lucide-react'
import { api, Modal } from './ui'
import { BrowserSearch, extensionRequest } from './browser-search'
import './browser-sync.css'

const modeKey = 'zhihang.boss.window.v1'
const supported = location.origin === 'http://127.0.0.1:4318'

export function useBrowserSync(version, setState, notice) {
  const [connected, setConnected] = useState(false)
  const [manual, setManual] = useState(() => {
    try {
      return localStorage.getItem(modeKey) === 'dedicated'
    } catch {
      return false
    }
  })
  const [help, setHelp] = useState(false)
  const [current, setCurrent] = useState(null)
  const [issue, setIssue] = useState('')
  const active = useRef(null)
  const enabled = connected && !manual
  async function detect() {
    if (!supported) return false
    const response = await extensionRequest('ping', {}, 1500)
    const ok = response.state === 'connected' && response.version === 1
    setConnected(ok)
    return ok
  }
  useEffect(() => {
    detect()
    window.addEventListener('focus', detect)
    const stop = () => {
      const task = active.current
      if (!task) return
      task.stop()
      if (task.run) task.finish(true).catch(() => {})
    }
    window.addEventListener('pagehide', stop)
    return () => {
      stop()
      window.removeEventListener('pagehide', stop)
      window.removeEventListener('focus', detect)
    }
  }, [])
  useEffect(() => {
    if (active.current && version !== active.current.version) active.current.stop()
  }, [version])

  function publish(response, owner) {
    if (active.current !== owner) return
    setState((s) => {
      if (s?.resume?.version !== owner.version) return s
      let jobs = s.jobs
      if (response.jobs?.length) {
        const merged = new Map(jobs.map((j) => [j.id, j]))
        for (const j of response.jobs) merged.set(j.id, j)
        jobs = [...merged.values()]
      }
      return { ...s, jobs, pilot: response.pilot }
    })
  }
  async function run(params, useBuiltIn = false) {
    if (active.current) return false
    setIssue('')
    const { version } = params
    const send = (data) => api('boss/browser', { ...data, version })
    const native = async (op, data) => {
      if (op === 'close') return
      const result = await send({ ...data, action: 'view', op })
      if (result.state === 'network')
        throw Error('BOSS 官网连接失败，网络恢复后可重新搜岗。其他平台的岗位仍可查看。')
      if (result.state === 'closed') throw Error('职航职位窗口已关闭，已保存的岗位仍可筛选。')
      return result
    }
    const flow = new BrowserSearch({
      send: useBuiltIn ? native : extensionRequest,
      wait: useBuiltIn ? (ms) => native('wait', { run: flow.run, ms }) : undefined,
      progress: (status) => {
        if (
          useBuiltIn &&
          status.phase === 'paused' &&
          ['login', 'verify'].includes(status.reason)
        ) {
          const step = status.reason === 'login' ? '登录' : '验证'
          setCurrent({
            ...status,
            note:
              '请在 BOSS 窗口完成' + step + '，再点「继续任务」。找不到窗口时点「查看职位页」。',
          })
        } else setCurrent(status)
      },
      save: async (data) => publish(await send({ action: 'page', ...data }), flow),
    })
    flow.version = version
    flow.contact = useBuiltIn ? native : extensionRequest
    flow.finish = (stopped) => send({ action: 'finish', run: flow.run, stopped })
    active.current = flow
    flow.update({
      phase: 'working',
      running: true,
      reason: '',
      note: useBuiltIn ? '正在后台启动 BOSS 职位窗口…' : '正在连接日常浏览器…',
    })
    let start
    try {
      if (flow.stopped) return false
      start = await send({ ...params, action: 'start', builtIn: useBuiltIn })
      publish(start, flow)
    } catch (error) {
      notice(error.message)
      return false
    } finally {
      if (!start) {
        active.current = null
        setCurrent(null)
      }
    }
    // Let the caller reset only the old selection, then stream the scored
    // jobs page by page. New arrivals are never added to existing selections.
    async function work() {
      let complete = false,
        fault = ''
      const keep =
        useBuiltIn &&
        setInterval(() => {
          if (flow.run) native('heartbeat', { run: flow.run }).catch(() => flow.stop())
        }, 45000)
      try {
        complete = await flow.execute(start)
      } catch (error) {
        fault = error.message || '同步中断，已保存的岗位仍可查看。'
        notice(fault)
      } finally {
        try {
          clearInterval(keep)
          const result = await flow.finish(!complete)
          if (fault && !flow.stopped) setIssue(fault)
          publish(result, flow)
        } catch (error) {
          notice(error.message)
        } finally {
          active.current = null
          setCurrent(null)
        }
      }
    }
    void work()
    return true
  }

  async function command(action) {
    const task = active.current
    if (!task) return false
    if (action === 'focus') {
      if (!task.run || (await task.contact('focus', { run: task.run })).state !== 'focused')
        notice('暂时无法定位职位页，请检查 BOSS 窗口。')
    } else if (action === 'pause') task.pause()
    else if (action === 'resume') {
      if (task.current.reason === 'minimized') {
        try {
          if ((await task.contact('focus', { run: task.run })).state !== 'focused')
            return notice('请先还原职航的职位窗口，再继续搜索。')
        } catch (error) {
          notice(error.message)
          return false
        }
        if (active.current !== task || task.stopped) return false
      }
      task.resume()
    } else if (action === 'stop') task.stop()
    else throw Error('请先完成或停止当前搜索。')
    return true
  }
  function choose(dedicated) {
    setManual(dedicated)
    try {
      localStorage.setItem(modeKey, dedicated ? 'dedicated' : 'browser')
    } catch {}
    setHelp(false)
  }
  const overlay = current && { ...current, operation: 'search', browserActive: true, locked: true }
  return { enabled, connected, manual, detect, run, command, overlay, choose, help, setHelp, issue }
}

export function BrowserChoice({ browser }) {
  return (
    <button
      type="button"
      className={'browser-choice' + (browser.enabled ? ' connected' : '')}
      onClick={() => browser.setHelp(true)}
      title="选择 BOSS 搜索窗口或查看扩展安装步骤"
    >
      <Monitor />
      {browser.enabled ? '日常浏览器已连接' : '搜索窗口'}
      <ChevronDown />
    </button>
  )
}
export function BrowserSetup({ browser }) {
  const [folder, setFolder] = useState('')
  const [launch, setLaunch] = useState(null)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [checking, setChecking] = useState(false)
  useEffect(() => {
    api('boss/browser', { action: 'location' })
      .then((r) => {
        setFolder(r.folder)
        setLaunch(r)
      })
      .catch(() => setMessage('请选择项目中的 extension 文件夹。'))
  }, [])
  async function prefer(value) {
    setSaving(true)
    try {
      const result = await api('boss/browser', { action: 'preference', browser: value })
      setLaunch((previous) => ({ ...previous, browser: result.browser }))
      setMessage('已保存。下次用快捷键或启动脚本打开职航时生效。')
    } catch (error) {
      setMessage(error.message)
    } finally {
      setSaving(false)
    }
  }
  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text)
      setMessage('已复制，可在浏览器或选择文件夹窗口粘贴。')
    } catch {
      setMessage('请选中上面的路径并按 Ctrl+C 复制。')
    }
  }
  async function test() {
    setChecking(true)
    const ok = await browser.detect()
    setMessage(
      ok
        ? '已检测到扩展，点击下方按钮即可启用。'
        : '尚未连接。安装后请在同一浏览器中刷新职航，再检查连接。',
    )
    setChecking(false)
  }
  return (
    <Modal title="搜索窗口" close={() => browser.setHelp(false)}>
      <div className="modal-body browser-setup">
        <p>
          Windows
          版可直接点「一键搜岗」，无需安装扩展。内置窗口默认最小化，使用独立的登录状态。需要登录或验证时会自动弹出。
        </p>
        {!!launch?.options?.length && (
          <label className="browser-launch">
            快捷键打开职航时使用
            <select
              disabled={saving}
              value={launch.options.includes(launch.browser) ? launch.browser : 'default'}
              onChange={(e) => prefer(e.target.value)}
            >
              <option value="default">系统默认浏览器</option>
              {launch.options.map((id) => (
                <option key={id} value={id}>
                  {id === 'edge' ? 'Microsoft Edge' : 'Google Chrome'}
                </option>
              ))}
            </select>
          </label>
        )}
        {browser.connected ? (
          <div className="browser-ready">
            <CheckCircle2 /> 扩展已经连接
          </div>
        ) : (
          <details className="optional-extension">
            <summary>可选设置 · 复用日常浏览器登录</summary>
            <h3>1. 打开浏览器的扩展管理页</h3>
            <p>将对应的地址粘贴到地址栏，打开「开发者模式」。</p>
            {['chrome://extensions/', 'edge://extensions/'].map((url) => (
              <button className="browser-path" key={url} onClick={() => copy(url)}>
                <code>{url}</code>
                <Copy />
              </button>
            ))}
            <h3>2. 点击「加载已解压的扩展程序」</h3>
            <p>选择下面的文件夹。安装一次即可，保留这个文件夹供浏览器使用。</p>
            {folder && (
              <button className="browser-path" onClick={() => copy(folder)}>
                <code>{folder}</code>
                <Copy />
              </button>
            )}
            <h3>3. 在同一浏览器刷新职航</h3>
            <p>
              保持助手页面打开，点击「一键搜岗」。扩展会新建一个标签页自动翻页，遇到验证时暂停。
            </p>
            <button className="secondary" disabled={checking} onClick={test}>
              <RefreshCw /> 检查连接
            </button>
          </details>
        )}
        {!supported && <p className="error">请使用启动程序在本机 4318 端口打开职航。</p>}
        <p className="browser-privacy">
          内置窗口和日常浏览器只同步职位列表。发送消息和简历仍需在专用窗口登录并确认。
        </p>
        {message && <p role="status">{message}</p>}
      </div>
      <div className="modal-footer">
        <button className="secondary" onClick={() => browser.choose(true)}>
          使用原专用窗口
        </button>
        {browser.connected ? (
          <button className="primary" onClick={() => browser.choose(false)}>
            使用日常浏览器
          </button>
        ) : (
          <button className="primary" onClick={() => browser.choose(false)}>
            使用内置窗口
          </button>
        )}
      </div>
    </Modal>
  )
}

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
    const stop = () => active.current?.stop()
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
  async function run(params) {
    if (active.current) return false
    const { version } = params
    const send = (data) => api('boss/browser', { ...data, version })
    const flow = new BrowserSearch({
      progress: setCurrent,
      save: async (data) => publish(await send({ action: 'page', ...data }), flow),
    })
    flow.version = version
    active.current = flow
    flow.update({ phase: 'working', running: true, reason: '', note: '正在连接日常浏览器…' })
    let start
    try {
      if (!(await detect())) {
        setHelp(true)
        return false
      }
      if (flow.stopped) return false
      start = await send({ ...params, action: 'start' })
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
      let complete = false
      try {
        complete = await flow.execute(start)
      } catch (error) {
        notice(error.message || '同步中断，已保存的岗位仍可查看。')
      } finally {
        try {
          publish(await send({ action: 'finish', run: start.run, stopped: !complete }), flow)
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
      if (!task.run || (await extensionRequest('focus', { run: task.run })).state !== 'focused')
        notice('暂时无法定位职位页，请查看当前浏览器的 BOSS 标签页。')
    } else if (action === 'pause') task.pause()
    else if (action === 'resume') task.resume()
    else if (action === 'stop') task.stop()
    else throw Error('请先完成或停止日常浏览器搜索。')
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
  return { enabled, connected, detect, run, command, overlay, choose, help, setHelp }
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
      {browser.enabled ? '日常浏览器已连接' : '使用日常浏览器'}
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
    <Modal title="日常浏览器搜岗" close={() => browser.setHelp(false)}>
      <div className="modal-body browser-setup">
        <p>
          在你常用的 Chrome 或 Edge 中搜索，复用该浏览器的 BOSS 登录状态。未登录也能同步公开岗位。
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
          <>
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
              保持助手页面打开，点击「搜索 BOSS
              岗位」。扩展会新建一个标签页自动翻页，遇到验证时暂停。
            </p>
          </>
        )}
        {!supported && <p className="error">请使用启动程序在本机 4318 端口打开职航。</p>}
        <p className="browser-privacy">
          扩展只同步职位列表，不读取密码或 Cookie。发送消息和简历仍需在专用窗口登录并确认。
        </p>
        {message && <p role="status">{message}</p>}
      </div>
      <div className="modal-footer">
        <button className="secondary" onClick={() => browser.choose(true)}>
          使用专用窗口
        </button>
        {browser.connected ? (
          <button className="primary" onClick={() => browser.choose(false)}>
            使用日常浏览器
          </button>
        ) : (
          <button className="primary" disabled={checking} onClick={test}>
            <RefreshCw />
            检查连接
          </button>
        )}
      </div>
    </Modal>
  )
}

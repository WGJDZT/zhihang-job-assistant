import { spawn, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { digest, fingerprint, identify, launchPath } from './server/launch-service.mjs'

const root = fileURLToPath(new URL('.', import.meta.url))
const priv = resolve(root, process.env.ZH_DATA_DIR || '.private')
const port = Number(process.env.PORT || 4318)
const endpoint = 'http://127.0.0.1:' + port + launchPath
const win = process.platform === 'win32'
const vite = join(root, 'node_modules/vite/bin/vite.js')
const occupied =
  port + ' 端口已有旧版职航或其他程序。请先完成任务并关闭旧服务，或重启电脑后再打开。'
const busy = '职航仍有任务或专用浏览器未关闭。请完成任务、断开 BOSS 后再启动新版。'

function readText(path) {
  try {
    return readFileSync(path, 'utf8').trim()
  } catch {
    return ''
  }
}

function installed() {
  try {
    const json = (path) => JSON.parse(readText(join(root, path)))
    const manifest = json('package.json')
    const locked = json('package-lock.json').packages
    const actual = json('node_modules/.package-lock.json').packages
    for (const type of ['dependencies', 'devDependencies'])
      if (!isDeepStrictEqual(manifest[type], locked[''][type])) return false
    for (const [path, expected] of Object.entries(locked)) {
      if (!path || (expected.optional && !actual[path])) continue
      if (
        actual[path]?.integrity !== expected.integrity ||
        json(join(path, 'package.json')).version !== expected.version
      )
        return false
    }
    return existsSync(vite)
  } catch {
    return false
  }
}

function installPackages() {
  const args = 'ci --include=dev --no-audit --no-fund'
  const cmd = win ? process.env.ComSpec || 'cmd.exe' : 'npm'
  const params = win ? ['/d', '/c', 'npm.cmd ' + args] : args.split(' ')
  const result = spawnSync(cmd, params, { cwd: root, stdio: 'inherit', windowsHide: true })
  if (result.status !== 0) throw new Error('运行 npm ' + args + ' 失败，请检查上方提示。')
}

async function probe() {
  try {
    const response = await fetch(endpoint, {
      headers: { 'x-zhihang': '1' },
      redirect: 'error',
      signal: AbortSignal.timeout(1800),
    })
    if (response.ok) {
      const info = await response.json()
      if (info?.app === 'zhihang' && info?.installation && info?.version) return info
    }
  } catch (e) {
    if (e.cause?.code === 'ECONNREFUSED') return null
  }
  throw new Error(occupied)
}

async function retire(running, keyFile) {
  if (running.locked !== false) throw new Error(busy)
  const key = readText(keyFile)
  if (!key || digest(key) !== running.owner) throw new Error(occupied)
  const reply = await fetch(endpoint, {
    method: 'POST',
    headers: { 'x-zhihang': '1', 'x-zhihang-restart': key },
    redirect: 'error',
    signal: AbortSignal.timeout(2500),
  })
  if (reply.status === 409) throw new Error(busy)
  if (!reply.ok || !(await reply.json()).closed) throw new Error(occupied)
}

async function launch(identity) {
  const running = await probe()
  if (running && running.installation !== identity.installation)
    throw new Error('另一份职航正在运行。请先关闭那份服务，再从本目录启动。')
  const keyFile = join(priv, '.launcher-key')
  const stamp = join(root, 'node_modules', '.zhihang-build')
  const assets = () => identity.client + ':' + fingerprint(root, ['dist'])
  const install = !installed()
  const build =
    install || !existsSync(join(root, 'dist/index.html')) || readText(stamp) !== assets()
  if (running) {
    if (!build && running.version === identity.version) return
    if (!running.owner)
      throw new Error('已有手动启动的职航服务。请先完成任务，在旧终端按 Ctrl + C 后再启动新版。')
    await retire(running, keyFile)
  }
  if (install) {
    console.log('正在安装或更新依赖，请保持窗口开启…')
    installPackages()
  }
  if (build) {
    console.log('正在更新网页…')
    // The Windows vite.cmd shim interprets "&" in project paths as a separator.
    const result = spawnSync(process.execPath, [vite, 'build'], {
      cwd: root,
      stdio: 'inherit',
      windowsHide: true,
    })
    if (result.status !== 0 || !existsSync(join(root, 'dist/index.html')))
      throw new Error('网页编译失败，请检查上方提示。')
    writeFileSync(stamp, assets())
  }
  mkdirSync(priv, { recursive: true })
  const key = randomUUID()
  const child = spawn(process.execPath, ['server/index.mjs'], {
    cwd: root,
    env: { ...process.env, PORT: String(port), ZH_LAUNCH_KEY: key },
    windowsHide: true,
    detached: true,
    stdio: 'ignore',
  })
  child.unref()
  for (let n = 0; n < 75; n++) {
    await sleep(200)
    const info = await probe()
    if (info) {
      if (
        info.owner !== digest(key) ||
        info.version !== identity.version ||
        info.installation !== identity.installation
      )
        throw new Error(occupied)
      writeFileSync(keyFile, key, { mode: 0o600 })
      return
    }
    if (child.exitCode !== null) break
  }
  throw new Error('启动失败。请在项目目录运行 npm.cmd start 查看错误信息。')
}

async function main() {
  const identity = identify(root, priv)
  // Double-clicks should never run concurrent npm ci operations.
  if (!win) return launch(identity)
  const lock = createServer((socket) => socket.destroy())
  try {
    await new Promise((resolve, reject) => {
      lock.once('error', reject)
      lock.listen('\\\\.\\pipe\\zhihang-' + identity.installation, resolve)
    })
    await launch(identity)
  } catch (e) {
    if (e.code === 'EADDRINUSE') throw new Error('正在启动职航，请稍后再试。')
    throw e
  } finally {
    if (lock.listening) lock.close()
  }
}
main().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})

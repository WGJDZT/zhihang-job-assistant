import { execFileSync } from 'node:child_process'
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { isAbsolute, join, relative, resolve } from 'node:path'

export const launchPath = '/api/launcher'
export const digest = (text) => createHash('sha256').update(text).digest('hex')

// A dashboard preference selects a known application, never a command or path.
export function browserBinary(choice, env = process.env, exists = existsSync) {
  if (choice !== 'edge' && choice !== 'chrome') return ''
  const parts =
    choice === 'edge'
      ? ['Microsoft', 'Edge', 'Application', 'msedge.exe']
      : ['Google', 'Chrome', 'Application', 'chrome.exe']
  for (const base of [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA]) {
    if (!base || !isAbsolute(base)) continue
    const path = join(base, ...parts)
    if (exists(path)) return path
  }
  return ''
}

export function browserPreference(priv) {
  try {
    const value = JSON.parse(readFileSync(join(priv, 'browser.json'), 'utf8'))
    if (value === 'edge' || value === 'chrome') return value
  } catch {}
  return 'default'
}

export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false
  return timingSafeEqual(
    createHash('sha256').update(a).digest(),
    createHash('sha256').update(b).digest(),
  )
}

const hardenedDirs = new Set()
export function ensurePrivateDir(dir) {
  const target = resolve(dir)
  mkdirSync(target, { recursive: true, mode: 0o700 })
  if (process.platform !== 'win32' || hardenedDirs.has(target)) return
  try {
    const sys32 = join(process.env.SystemRoot || 'C:\\Windows', 'System32')
    const whoami = join(sys32, 'whoami.exe')
    const icacls = join(sys32, 'icacls.exe')
    const out = execFileSync(whoami, ['/user', '/fo', 'csv', '/nh'], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 3000,
    })
    const sid = out.match(/S-1-[\d-]+/)?.[0]
    if (sid) {
      execFileSync(
        icacls,
        [target, '/inheritance:r', '/grant:r', '*' + sid + ':(OI)(CI)F', '*S-1-5-18:(OI)(CI)F'],
        { stdio: 'ignore', windowsHide: true, timeout: 5000 },
      )
    }
    hardenedDirs.add(target)
  } catch {
    // Non-NTFS or restricted environments must not prevent startup.
  }
}

export function atomicWritePrivate(dest, content) {
  const temp = dest + '.' + randomUUID() + '.tmp'
  try {
    writeFileSync(temp, content, { flag: 'wx', mode: 0o600, flush: true })
    renameSync(temp, dest)
  } catch (error) {
    try {
      unlinkSync(temp)
    } catch {}
    throw error
  }
}

export function isSafeRemoteHttpsUrl(raw) {
  try {
    const url = new URL(raw)
    if (url.protocol !== 'https:' || url.username || url.password) return false
    const host = url.hostname.toLowerCase()
    if (!host) return false
    if (
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === '0.0.0.0' ||
      host === '[::1]' ||
      host === '[::]' ||
      /^\d+$/.test(host) ||
      /^0x[0-9a-f]+$/i.test(host)
    )
      return false
    if (
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      /^0\./.test(host)
    )
      return false
    if (host.startsWith('[')) {
      const inner = host.slice(1, -1)
      if (
        /^(?:fc|fd|fe[89ab]|::1$|::$|::ffff:(?:127\.|10\.|169\.254\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|0\.))/i.test(
          inner,
        )
      )
        return false
    }
    return true
  } catch {
    return false
  }
}

// Unpacked updates can retain old dates. Check file contents instead of mtimes.
export function fingerprint(root, names) {
  const hash = createHash('sha256')
  function add(path) {
    const absolute = join(root, path)
    hash
      .update(path + '\0')
      .update(readFileSync(absolute))
      .update('\0')
  }
  for (const name of names) {
    const dir = join(root, name)
    if (!existsSync(dir)) continue
    if (name.includes('.')) add(name)
    else {
      const files = readdirSync(dir, { withFileTypes: true, recursive: true })
        .filter((entry) => entry.isFile())
        .map((entry) => relative(root, join(entry.parentPath, entry.name)))
      for (const path of files.sort()) add(path)
    }
  }
  return hash.digest('hex')
}

export function identify(root, priv) {
  const dependencies = fingerprint(root, ['package.json', 'package-lock.json'])
  const client = digest(dependencies + fingerprint(root, ['index.html', 'src', 'public', 'shared']))
  return {
    app: 'zhihang',
    installation: digest(resolve(root) + '\0' + resolve(priv)),
    version: digest(
      client +
        fingerprint(root, [
          'server',
          'extension/list.js',
          'data/boss-seed.json',
          'data/mail-seed.json',
          'data/mailjobs.json',
          'data/livejobs.json',
        ]),
    ),
    client,
  }
}

export function createLaunchGuard({ root, priv, busy }) {
  const identity = identify(root, priv)
  // Only a detached server started by this launcher can retire itself.
  // Do not pass its random, per-start key on to any browser child processes.
  const key = process.env.ZH_LAUNCH_KEY
  delete process.env.ZH_LAUNCH_KEY
  let pending = 0
  let closing = false
  return function launchGuard(req, res, server) {
    if (closing) {
      res.writeHead(503, { Connection: 'close' }).end()
      return true
    }
    if (req.url !== launchPath) {
      if (req.method !== 'GET') {
        pending++
        res.once('close', () => pending--)
      }
      return false
    }
    const reply = (status, value) => {
      res.writeHead(status, { 'Content-Type': 'application/json', Connection: 'close' })
      res.end(JSON.stringify(value))
      return true
    }
    if (req.headers.origin || req.headers['sec-fetch-site'] || req.headers['x-zhihang'] !== '1')
      return reply(403, {})
    const locked = pending > 0 || busy()
    if (req.method === 'GET')
      return reply(200, { ...identity, owner: key ? digest(key) : '', locked })
    if (req.method !== 'POST' || !key || !safeEqual(req.headers['x-zhihang-restart'], key))
      return reply(403, {})
    if (locked) return reply(409, {})
    // Reject further work before closing. Never kill a process by its PID or port.
    closing = true
    server.close()
    return reply(200, { closed: true })
  }
}

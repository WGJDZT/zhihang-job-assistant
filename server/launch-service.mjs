import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

export const launchPath = '/api/launcher'
export const digest = (text) => createHash('sha256').update(text).digest('hex')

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
    if (req.method !== 'POST' || !key || req.headers['x-zhihang-restart'] !== key)
      return reply(403, {})
    if (locked) return reply(409, {})
    // Reject further work before closing. Never kill a process by its PID or port.
    closing = true
    server.close()
    return reply(200, { closed: true })
  }
}

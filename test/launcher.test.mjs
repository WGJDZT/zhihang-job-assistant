import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:http'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { promisify } from 'node:util'
import {
  browserBinary,
  browserPreference,
  createLaunchGuard,
  launchPath,
} from '../server/launch-service.mjs'

const run = promisify(execFile)
const headers = { 'x-zhihang': '1' }
test('仅按职航本机偏好选择已安装的 Edge 或 Chrome，不接受任意路径和命令', (t) => {
  const dir = fixture(t)
  const set = (s) => writeFileSync(join(dir, 'browser.json'), JSON.stringify(s))
  const env = { ProgramFiles: dir }
  const exe = join(dir, 'Microsoft', 'Edge', 'Application', 'msedge.exe')
  assert.equal(browserPreference(dir), 'default')
  set('edge')
  assert.equal(
    browserBinary(browserPreference(dir), env, (file) => file === exe),
    exe,
  )
  assert.equal(
    browserBinary('chrome', env, () => true),
    join(dir, 'Google', 'Chrome', 'Application', 'chrome.exe'),
  )
  assert.equal(
    browserBinary('edge', env, () => false),
    '',
  )
  for (const invalid of [exe, 'edge --args', null, 'default', ['edge'], { id: 'chrome' }]) {
    set(invalid)
    assert.equal(browserPreference(dir), 'default')
    assert.equal(
      browserBinary(invalid, env, () => true),
      '',
    )
  }
})
const request = (port, key, extra = {}) =>
  fetch('http://127.0.0.1:' + port + launchPath, {
    method: key ? 'POST' : 'GET',
    headers: { ...headers, ...(key ? { 'x-zhihang-restart': key } : {}), ...extra },
    signal: AbortSignal.timeout(3500),
  })
const listen = async (server) => {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return server.address().port
}
function fixture(t, onCleanup) {
  const base = realpathSync(tmpdir())
  const root = mkdtempSync(join(base, 'zhihang-test-中文 & '))
  t.after(async () => {
    await onCleanup?.()
    const target = realpathSync(root)
    if (dirname(target) === base && basename(target).startsWith('zhihang-test-'))
      await rm(target, { recursive: true, force: true, maxRetries: 7 })
  })
  mkdirSync(join(root, 'server'))
  for (const file of ['server/launch-service.mjs', 'launcher.mjs'])
    copyFileSync(new URL('../' + file, import.meta.url), join(root, file))
  return root
}

test('升级接口保护浏览器、未授权请求、忙碌中的服务和未完成的请求', async (t) => {
  const root = fixture(t)
  const key = randomUUID()
  let busy = true
  const before = process.env.ZH_LAUNCH_KEY
  process.env.ZH_LAUNCH_KEY = key
  const guard = createLaunchGuard({ root, priv: root, busy: () => busy })
  if (before) process.env.ZH_LAUNCH_KEY = before
  let hold
  const server = createServer((req, res) => {
    if (guard(req, res, server)) return
    res.writeHead(200)
    res.write('waiting')
    hold = res
  })
  t.after(() => {
    hold?.end()
    server.close()
  })
  const port = await listen(server)
  const info = await (await request(port)).json()
  assert.ok(info.locked)
  assert.ok(!JSON.stringify(info).includes(key) && !JSON.stringify(info).includes('中文'))
  assert.equal((await request(port, 'wrong')).status, 403)
  assert.equal((await request(port, key, { origin: 'http://127.0.0.1:' + port })).status, 403)
  assert.equal((await request(port, key, { 'sec-fetch-site': 'same-origin' })).status, 403)
  assert.equal((await request(port, key)).status, 409)
  busy = false
  const flight = await fetch('http://127.0.0.1:' + port + '/example', { method: 'POST' })
  assert.equal((await request(port, key)).status, 409)
  hold.end()
  await flight.text()
  assert.equal((await request(port, key)).status, 200)
  assert.equal(server.listening, false)
})

test('启动器识别未知端口，保留原进程和原文件', async (t) => {
  const root = fixture(t)
  const server = createServer((req, res) => res.end('其他程序'))
  t.after(() => server.close())
  const port = await listen(server)
  await assert.rejects(
    run(process.execPath, ['launcher.mjs'], {
      cwd: root,
      windowsHide: true,
      env: { ...process.env, PORT: String(port), ZH_DATA_DIR: '' },
    }),
    (e) => e.code === 1 && e.stderr.includes('端口'),
  )
  assert.ok(server.listening)
  assert.ok(!existsSync(join(root, 'node_modules')))
  assert.ok(!existsSync(join(root, '.private')))
})

test('干净安装、热启动、过期资源、依赖修复和空闲升级均在独立目录离线验证', async (t) => {
  const keyFile = '.private/.launcher-key'
  const root = fixture(t, async () => {
    if (existsSync(join(root, 'busy'))) unlinkSync(join(root, 'busy'))
    if (existsSync(join(root, keyFile))) await request(port, read(keyFile)).catch(() => {})
  })
  const write = (p, v) => writeFileSync(join(root, p), v)
  const read = (p) => readFileSync(join(root, p), 'utf8')
  // Tiny offline npm project, with no external dependencies or real user data.
  write(
    'package.json',
    JSON.stringify({
      name: 'fixture',
      version: '1.0.0',
      scripts: { postinstall: 'node prepare.mjs' },
    }),
  )
  write(
    'package-lock.json',
    JSON.stringify({
      name: 'fixture',
      version: '1.0.0',
      lockfileVersion: 3,
      packages: { '': { name: 'fixture', version: '1.0.0' } },
    }),
  )
  write('index.html', 'first')
  write(
    'prepare.mjs',
    [
      "import {mkdirSync,writeFileSync} from 'node:fs'",
      "mkdirSync('node_modules/vite/bin',{recursive:true})",
      "writeFileSync('node_modules/vite/bin/vite.js', \"import('../../../build.mjs')\")",
    ].join('\n'),
  )
  write(
    'build.mjs',
    [
      "import {mkdirSync,writeFileSync,copyFileSync,appendFileSync} from 'node:fs'",
      "writeFileSync('node_modules/.package-lock.json',JSON.stringify({packages:{}}))",
      "mkdirSync('dist',{recursive:true})",
      "copyFileSync('index.html','dist/index.html')",
      "appendFileSync('builds','x')",
    ].join('\n'),
  )
  write(
    'server/index.mjs',
    [
      "import {createServer} from 'node:http'",
      "import {existsSync} from 'node:fs'",
      "import {createLaunchGuard} from './launch-service.mjs'",
      "const guard=createLaunchGuard({root:process.cwd(),priv:'.private',busy:()=>existsSync('busy')})",
      'const server=createServer((req,res)=>{ if (!guard(req,res,server)) res.end() })',
      "server.listen(Number(process.env.PORT),'127.0.0.1')",
      'setTimeout(()=>server.close(),45000).unref()',
    ].join('\n'),
  )
  const placeholder = createServer()
  const port = await listen(placeholder)
  await new Promise((resolve) => placeholder.close(resolve))
  const launch = () =>
    run(process.execPath, ['launcher.mjs'], {
      cwd: root,
      windowsHide: true,
      timeout: 35000,
      env: { ...process.env, PORT: String(port), ZH_DATA_DIR: '', npm_config_offline: 'true' },
    })
  await launch()
  assert.equal(read('dist/index.html'), 'first')
  const first = read(keyFile)
  await launch()
  assert.equal(read('builds'), 'x')
  assert.equal(read(keyFile), first)
  write('index.html', 'second')
  write('busy', 'busy')
  await assert.rejects(launch(), (e) => e.code === 1 && e.stderr.includes('任务'))
  assert.equal(read(keyFile), first)
  assert.equal(read('dist/index.html'), 'first')
  unlinkSync(join(root, 'busy'))
  await launch()
  assert.equal(read('dist/index.html'), 'second')
  assert.notEqual(read(keyFile), first)
  const second = read(keyFile)
  write('server/extra.mjs', '// server update')
  await launch()
  assert.notEqual(read(keyFile), second)
  assert.equal(read('builds'), 'xx')
  write('dist/index.html', 'bad')
  await launch()
  assert.equal(read('dist/index.html'), 'second')
  unlinkSync(join(root, 'node_modules/.package-lock.json'))
  await launch()
  assert.ok(existsSync(join(root, 'node_modules/.package-lock.json')))
  assert.equal(read('builds'), 'xxxx')
})

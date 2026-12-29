import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join } from 'node:path'
import { zipSync } from 'fflate'
import { createJobViewBuilder } from '../server/webview-build.mjs'

const sha = (data) => createHash('sha256').update(data).digest('hex')
const core = 'Microsoft.Web.WebView2.Core.dll'
const forms = 'Microsoft.Web.WebView2.WinForms.dll'
const loader = 'WebView2Loader.dll'
const data = zipSync({
  ['lib/net462/' + core]: Buffer.from('core'),
  ['lib/net462/' + forms]: Buffer.from('forms'),
  ['runtimes/win-x64/native/' + loader]: Buffer.from('x64'),
  ['runtimes/win-x86/native/' + loader]: Buffer.from('x86'),
  'ignore.exe': Buffer.from('ignore'),
})
const hashes = {
  package: sha(data),
  core: sha('core'),
  forms: sha('forms'),
  x64: sha('x64'),
  x86: sha('x86'),
}

function fixture(t, arch = 'x64') {
  const base = realpathSync(tmpdir())
  const root = mkdtempSync(join(base, 'zhihang-webview-'))
  t.after(async () => {
    const target = realpathSync(root)
    if (dirname(target) === base && basename(target).startsWith('zhihang-webview-')) {
      await rm(target, { recursive: true, force: true, maxRetries: 7 })
    }
  })
  const priv = join(root, '本机 缓存')
  const sourceFile = join(root, 'JobView.cs')
  writeFileSync(sourceFile, '源码')
  const calls = { downloaded: 0, compiled: 0 }
  const config = {
    compiler: () => ({ path: 'csc.exe', arch }),
    sourceFile,
    hashes,
    getPackage: async () => {
      calls.downloaded++
      return data
    },
    execute: async (path, args, options) => {
      calls.compiled++
      assert.equal(path, 'csc.exe')
      assert.ok(args.includes('/target:winexe'))
      assert.ok(args.includes('/platform:' + arch))
      assert.ok(args.includes('/reference:' + join(options.cwd, core)))
      assert.ok(args.includes('/reference:' + join(options.cwd, forms)))
      assert.ok(args.includes('/reference:System.Web.Extensions.dll'))
      assert.equal(options.windowsHide, true)
      assert.ok(options.timeout > 0)
      assert.deepEqual(readFileSync(args.at(-1)), readFileSync(sourceFile))
      writeFileSync(args.find((arg) => arg.startsWith('/out:')).slice(5), 'MZtest')
    },
  }
  return { config, priv, calls }
}

test('内置窗口并发启动只准备一次，离线复用缓存，更新源码后另存新版本', async (t) => {
  const { config, priv, calls } = fixture(t)
  const build = createJobViewBuilder(config)
  const [exe, other] = await Promise.all([build(priv), build(join(priv, '.'))])
  assert.equal(other, exe)
  assert.ok(isAbsolute(exe))
  const dir = dirname(exe)
  assert.equal(dirname(dirname(dir)), priv)
  assert.equal(readFileSync(join(dir, loader), 'utf8'), 'x64')
  assert.deepEqual(
    readdirSync(dir).sort(),
    [core, forms, loader, basename(exe), basename(exe) + '.sha256'].sort(),
  )
  assert.equal(await createJobViewBuilder(config)(priv), exe)
  assert.deepEqual(calls, { downloaded: 1, compiled: 1 })
  writeFileSync(config.sourceFile, '更新')
  const next = await build(priv)
  assert.notEqual(next, exe)
  assert.equal(readFileSync(exe, 'utf8'), 'MZtest')
  assert.deepEqual(calls, { downloaded: 1, compiled: 2 })
})

test('x86 选择对应的加载器，缓存内容损坏时重新校验并恢复', async (t) => {
  const { config, priv, calls } = fixture(t, 'x86')
  const build = createJobViewBuilder(config)
  const exe = await build(priv)
  const dll = join(dirname(exe), loader)
  assert.equal(readFileSync(dll, 'utf8'), 'x86')
  writeFileSync(dll, 'changed')
  writeFileSync(exe, 'changed')
  assert.equal(await build(priv), exe)
  assert.equal(readFileSync(dll, 'utf8'), 'x86')
  assert.equal(readFileSync(exe, 'utf8'), 'MZtest')
  assert.deepEqual(calls, { downloaded: 2, compiled: 2 })
})

test('微软包或 DLL 校验失败时不编译，失败后可重试', async (t) => {
  const { config, priv, calls } = fixture(t)
  let bad = true
  const build = createJobViewBuilder({
    ...config,
    getPackage: async () => (bad ? Buffer.from('invalid') : data),
  })
  await assert.rejects(build(priv), /校验失败/)
  const wrongDll = createJobViewBuilder({ ...config, hashes: { ...hashes, core: 'incorrect' } })
  await assert.rejects(wrongDll(priv), /校验失败/)
  assert.equal(calls.compiled, 0)
  bad = false
  await build(priv)
  assert.equal(calls.compiled, 1)
})

test('首次使用只从固定的 NuGet 包地址读取，缓存命中后不再请求', async (t) => {
  const { config, priv } = fixture(t)
  const request = t.mock.method(globalThis, 'fetch', async () => new Response(data))
  const build = createJobViewBuilder({ ...config, getPackage: undefined })
  await build(priv)
  await build(priv)
  assert.equal(request.mock.callCount(), 1)
  const [url, options] = request.mock.calls[0].arguments
  assert.equal(
    url,
    'https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.3537.50/microsoft.web.webview2.1.0.3537.50.nupkg',
  )
  assert.equal(options.redirect, 'error')
  assert.ok(options.signal instanceof AbortSignal)
})

test('编译失败只显示中文提示和错误码，临时源码清理后可离线重试', async (t) => {
  const { config, priv, calls } = fixture(t)
  let dir
  const build = createJobViewBuilder({
    ...config,
    execute: async (file, args, options) => {
      dir = options.cwd
      throw Object.assign(new Error(priv), { stdout: priv + ' error CS0001' })
    },
  })
  await assert.rejects(
    build(priv),
    (e) => /编译失败.*CS0001/.test(e.message) && !e.message.includes(priv),
  )
  assert.deepEqual(readdirSync(dir).sort(), [core, forms, loader].sort())
  await createJobViewBuilder(config)(priv)
  assert.equal(calls.downloaded, 1)
})

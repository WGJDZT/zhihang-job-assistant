import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { unzipSync } from 'fflate'
import { atomicWritePrivate, ensurePrivateDir } from './launch-service.mjs'

const run = promisify(execFile)
const windows = process.env.SystemRoot || 'C:\\Windows'
const version = '1.0.3537.50'
const url =
  'https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/' +
  version +
  '/microsoft.web.webview2.' +
  version +
  '.nupkg'
const maxBytes = 10 * 1024 * 1024
const core = 'Microsoft.Web.WebView2.Core.dll'
const forms = 'Microsoft.Web.WebView2.WinForms.dll'
const loader = 'WebView2Loader.dll'
const pins = {
  package: '5ea526bbd728adda0da4d31219267e96460494a427e4894c4e09d9f320f4b9aa',
  core: 'e6c517412c245c0f0d65fc494d4f7bf883eba3cfd7023c3f66cc1fe774ec0a22',
  forms: '362ede7adc427ff631cd313418d6d331c01eb1f7874a5ca54911130739792145',
  x64: '2f965e10aed3b356a408978a0e6d74eb86e3e722dd008fa9ad39f68884479e85',
  x86: '64242980e4c4c125f91056589bea141cfc9218a9c667bc1d5b14b5a165e78000',
}
const sha = (data) => createHash('sha256').update(data).digest('hex')

function findCompiler() {
  if (process.platform !== 'win32') throw new Error('内置 Edge 搜索窗口需要 Windows。')
  for (const arch of process.arch === 'x64' ? ['x64', 'x86'] : ['x86']) {
    const framework = arch === 'x64' ? 'Framework64' : 'Framework'
    const path = join(windows, 'Microsoft.NET', framework, 'v4.0.30319', 'csc.exe')
    if (existsSync(path)) return { arch, path }
  }
  throw new Error('未找到 Windows 的 .NET 编译器，请安装或修复 .NET Framework 4.8 后重试。')
}

async function download() {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(30000), redirect: 'error' })
    if (!response.ok || Number(response.headers.get('content-length')) > maxBytes) {
      await response.body?.cancel()
      throw new Error()
    }
    const chunks = []
    let size = 0
    for await (const chunk of response.body) {
      size += chunk.length
      if (size > maxBytes) throw new Error()
      chunks.push(chunk)
    }
    return Buffer.concat(chunks)
  } catch {
    // Use the system TLS and proxy configuration if Node cannot reach NuGet.
    try {
      const { stdout } = await run(
        join(windows, 'System32', 'curl.exe'),
        [
          '--disable',
          '--silent',
          '--show-error',
          '--fail',
          '--proto',
          '=https',
          '--connect-timeout',
          '12',
          '--max-time',
          '150',
          url,
        ],
        { encoding: 'buffer', maxBuffer: maxBytes, timeout: 155000, windowsHide: true },
      )
      return stdout
    } catch {
      throw new Error(
        '首次启动需从 api.nuget.org 下载约 9 MB 的微软 WebView2 组件，请检查网络后重试。',
      )
    }
  }
}

function valid(file, hash) {
  try {
    return sha(readFileSync(file)) === hash
  } catch {
    return false
  }
}

async function ensureSdk(dir, arch, hashes, getPackage) {
  const files = new Map([
    ['lib/net462/' + core, hashes.core],
    ['lib/net462/' + forms, hashes.forms],
    ['runtimes/win-' + arch + '/native/' + loader, hashes[arch]],
  ])
  const missing = [...files].filter(([name, hash]) => !valid(join(dir, basename(name)), hash))
  if (!missing.length) return
  const data = await getPackage()
  const invalid = new Error('微软 WebView2 组件校验失败，已停止安装，请检查网络后重试。')
  if (sha(data) !== hashes.package) throw invalid
  const dlls = unzipSync(data, { filter: (entry) => files.has(entry.name) })
  for (const [name, hash] of files) {
    if (!dlls[name] || sha(dlls[name]) !== hash) throw invalid
  }
  for (const [name, hash] of missing) {
    const file = join(dir, basename(name))
    // A second local server may have finished while this one was downloading.
    if (!valid(file, hash)) atomicWritePrivate(file, dlls[name])
  }
}

function compiled(file) {
  const checksum = file + '.sha256'
  return existsSync(checksum) && valid(file, readFileSync(checksum, 'utf8'))
}

async function compile(dir, compiler, source, file, execute) {
  const temp = join(dir, randomUUID())
  try {
    atomicWritePrivate(temp + '.cs', source)
    const refs = [
      'System.dll',
      'System.Core.dll',
      'System.Web.Extensions.dll',
      'System.Drawing.dll',
      'System.Windows.Forms.dll',
      join(dir, core),
      join(dir, forms),
    ]
    await execute(
      compiler.path,
      [
        '/nologo',
        '/target:winexe',
        '/platform:' + compiler.arch,
        '/optimize+',
        '/codepage:65001',
        '/utf8output',
        '/out:' + temp + '.exe',
        ...refs.map((ref) => '/reference:' + ref),
        temp + '.cs',
      ],
      { cwd: dir, windowsHide: true, timeout: 30000 },
    )
    const bytes = readFileSync(temp + '.exe')
    if (bytes.subarray(0, 2).toString() !== 'MZ') throw new Error()
    if (compiled(file)) return
    atomicWritePrivate(file, bytes)
    atomicWritePrivate(file + '.sha256', sha(bytes))
  } catch (error) {
    const code = error.stdout?.match(/\bCS\d{4}\b/)?.[0]
    throw new Error(
      '内置 Edge 窗口编译失败' +
        (code ? '（' + code + '）' : '') +
        '，请检查 .NET Framework 4.8 和应用目录写入权限后重试。',
    )
  } finally {
    for (const ext of ['.cs', '.exe']) {
      try {
        rmSync(temp + ext, { force: true })
      } catch {}
    }
  }
}

// Isolate the native toolchain so tests never need network access or a Windows desktop.
export function createJobViewBuilder({
  compiler = findCompiler,
  getPackage = download,
  hashes = pins,
  execute = run,
  sourceFile = fileURLToPath(new URL('./JobView.cs', import.meta.url)),
} = {}) {
  const pending = new Map()
  async function build(root) {
    const tool = compiler()
    const dir = join(root, 'webview2', version + '-' + tool.arch)
    ensurePrivateDir(dir)
    await ensureSdk(dir, tool.arch, hashes, getPackage)
    const source = readFileSync(sourceFile)
    const file = join(dir, 'JobView-' + sha(source).slice(0, 20) + '.exe')
    if (!compiled(file)) await compile(dir, tool, source, file, execute)
    return file
  }
  return async function prepareJobView(priv) {
    const root = resolve(priv)
    if (!pending.has(root)) {
      pending.set(
        root,
        build(root)
          .catch((error) => {
            if (error.code)
              throw new Error(
                '内置 Edge 组件准备失败，请检查应用文件是否完整及本机私有目录是否可写。',
              )
            throw error
          })
          .finally(() => pending.delete(root)),
      )
    }
    return pending.get(root)
  }
}

export const prepareJobView = createJobViewBuilder()

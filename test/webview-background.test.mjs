import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { JobView, openView } from '../server/job-view.mjs'
import { createJobViewBuilder } from '../server/webview-build.mjs'
import { BrowserSearch } from '../src/browser-search.js'

// No page can finish without both the document's timers and its frame callbacks.
// The first city has a normal last page. The second interrupts paging with a gate.
const html = `<!doctype html><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'">
<header><a href="/web/user/">登录 / 注册</a></header>
<h1>离线测试 · 模拟职位列表</h1><ul class="job-list"></ul>
<div class="pagination"><button class="next">下一页</button></div>
<script>
const city = new URLSearchParams(location.search).get('city')
const next = document.querySelector('button')
let page = 0
function load() {
  page++
  if (page === 4) {
    document.body.insertAdjacentHTML('beforeend','<div id="gate" class="security-check">模拟安全验证</div>')
    return
  }
  setTimeout(() => requestAnimationFrame(() => setTimeout(() => requestAnimationFrame(() => {
    if (innerWidth < 200 || innerHeight < 150) return
    document.querySelector('ul').innerHTML = [1,2,3].map(i =>
      '<li class="job-card-wrapper"><a href="/job_detail/offline' + city + page + i + '.html">' +
      '<span class="job-name">嵌入式开发工程师</span></a>' +
      '<span class="company-name">模拟公司' + i + '</span><span class="job-area">' +
      (city === '101280100' ? '广州' : '深圳') + '</span></li>').join('')
    if (page === 3 && city === '101280100') next.remove()
  }), 90)), 90)
}
next.onclick = load
load()
const steps = ['', '<div class="login-mask">扫码登录</div>', '', '<div role="alert">访问频繁</div>']
function nextGate() {
  document.querySelector('#gate').outerHTML = '<section id="gate">' + steps.shift() + '</section>'
}
</script>`

// Build an isolated copy with test-only window controls. The production
// host never accepts test controls, arbitrary URLs or page content.
async function fixture(root) {
  const source = readFileSync(new URL('../server/JobView.cs', import.meta.url), 'utf8')
  const setup = `
    var options = new CoreWebView2EnvironmentOptions();
    options.AdditionalBrowserArguments = "--disable-background-networking --disable-component-update --proxy-server=http://127.0.0.1:1 --host-resolver-rules=\\"MAP * ~NOTFOUND\\"";
    var environment = await CoreWebView2Environment.CreateAsync(null, profile, options);`
  const intercept = `
    browser.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All);
    browser.WebResourceRequested += (source, e) => {
        bool ok = e.ResourceContext == CoreWebView2WebResourceContext.Document &&
            e.Request.Uri.StartsWith("https://www.zhipin.com/web/geek/jobs?", StringComparison.Ordinal);
        var stream = new MemoryStream(ok ? Convert.FromBase64String("${Buffer.from(html).toString('base64')}") : new byte[0]);
        e.Response = browser.Environment.CreateWebResourceResponse(stream, ok ? 200 : 403, ok ? "OK" : "Forbidden", "Content-Type: text/html; charset=utf-8");
    };`
  const controls = `
    if (action == "test-window") return State(!Visible ? "hidden" :
        WindowState == FormWindowState.Minimized ? "minimized" : "visible");
    if (action == "test-minimize") { WindowState = FormWindowState.Minimized; return State("minimized"); }
    if (action == "test-step") { await browser.ExecuteScriptAsync("nextGate()"); return State("done"); }`
  const testHost = source
    .replace('职航 · BOSS 直聘职位搜索', '职航 · 离线后台同步测试')
    .replace('var environment = await CoreWebView2Environment.CreateAsync(null, profile);', setup)
    .replace('Configure();', 'Configure();' + intercept)
    .replace('if (action == "close") return null;', '$&' + controls)
  for (const part of [setup, intercept, controls]) assert.ok(testHost.includes(part))
  const sourceFile = join(root, 'OfflineJobView.cs')
  writeFileSync(sourceFile, testHost)
  const build = createJobViewBuilder({
    sourceFile,
    getPackage: async () => assert.fail('请先在本机运行一次内置窗口以缓存 WebView2 组件。'),
  })
  return build('.private')
}

const plan = ['101280100', '101280600'].map((code, i) => ({
  city: i ? '深圳' : '广州',
  keyword: 'STM32',
  url: 'https://www.zhipin.com/web/geek/jobs?city=' + code + '&query=STM32',
}))

async function measure(root, exe, minimized) {
  const host = await openView(root, async () => exe)
  const view = new JobView(root, plan, async () => host)
  try {
    const windowState = async () => (await host.request({ action: 'test-window' })).state
    assert.equal(await windowState(), 'minimized')
    if (!minimized) assert.equal((await host.request({ action: 'focus' })).state, 'focused')
    const searching = minimized ? 'minimized' : 'visible'
    assert.equal(await windowState(), searching)
    let reason
    const saved = []
    const flow = new BrowserSearch({
      send: async (op, options) => {
        if (op === 'close') return
        const page = await view.command({ op, ...options })
        if (page.state === 'ready') assert.equal(!!page.minimized, minimized)
        if (page.state === 'verify') assert.ok(!page.minimized)
        if (page.state === 'ready' && minimized) assert.equal(page.rendering, true)
        return page
      },
      wait: (ms) => view.command({ op: 'wait', ms }),
      save: ({ index, page, items }) => saved.push([index, page, items.map((j) => j.url)]),
      progress: (state) => {
        if (state.phase === 'paused') {
          reason = state.reason
          flow.stop()
        }
      },
    })
    const start = performance.now()
    assert.equal(await flow.execute({ run: 'offline', plan, maxPages: 4 }), false)
    const elapsed = Math.round(performance.now() - start)
    assert.equal(reason, 'verify')
    assert.equal(saved.length, 6)
    assert.equal(new Set(saved.flatMap((row) => row[2])).size, 18)
    assert.equal(await windowState(), 'visible')
    if (minimized) {
      // Manually dismissing the same prompt must not bring it back on every read.
      await host.request({ action: 'test-minimize' })
      assert.equal((await view.command({ op: 'read' })).state, 'verify')
      assert.equal(await windowState(), 'minimized')
      assert.equal((await view.command({ op: 'focus' })).state, 'focused')
      assert.deepEqual(await view.command({ op: 'read' }), { state: 'verify' })
    }
    for (const state of ['ready', 'login', 'ready', 'limit']) {
      await host.request({ action: 'test-step' })
      // Finishing verification alone must not dismiss the prompt until the
      // user continues and the reader confirms a usable list.
      if (state === 'ready') assert.equal(await windowState(), 'visible')
      assert.equal((await view.command({ op: 'read' })).state, state)
      assert.equal(await windowState(), state === 'login' ? 'visible' : searching)
    }
    return { saved, elapsed }
  } finally {
    view.close()
  }
}

test(
  '内置窗口默认最小化，翻页和换城正常，扫码或验证弹出一次，继续后恢复原窗口状态',
  {
    skip: process.platform !== 'win32' || process.env.ZH_TEST_WEBVIEW !== '1',
    timeout: 90000,
  },
  async (t) => {
    const base = realpathSync(tmpdir())
    const root = mkdtempSync(join(base, 'zhihang-bg-'))
    t.after(async () => {
      const target = realpathSync(root)
      if (dirname(target) === base && basename(target).startsWith('zhihang-bg-'))
        await rm(target, { recursive: true, force: true, maxRetries: 12, retryDelay: 250 })
    })
    const exe = await fixture(root)
    const normal = await measure(mkdtempSync(join(root, 'normal-')), exe, false)
    const minimized = await measure(mkdtempSync(join(root, 'min-')), exe, true)
    assert.deepEqual(minimized.saved, normal.saved)
    t.diagnostic(
      '6 页 18 岗位，正常 ' + normal.elapsed + ' ms，最小化 ' + minimized.elapsed + ' ms',
    )
    await delay(500)
  },
)

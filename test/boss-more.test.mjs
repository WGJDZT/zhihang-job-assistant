import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { nextVisibleJobs } from '../server/boss-search.mjs'

let browser
before(async () => {
  browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
  })
})
after(async () => browser?.close())
const url = 'https://www.zhipin.com/web/geek/jobs?query=test'
const card = (n) =>
  '<li class="job-card-wrap"><a href="/job_detail/test_00' +
  n +
  '.html">模拟岗位' +
  n +
  '</a><span class="company-name">模拟公司</span></li>'
const first = ['boss-test_001', 'boss-test_002']
const list = (n, m) => '<ul class="rec-job-list">' + card(n) + card(m) + '</ul>'
async function fixture(t, controls = '', second = '') {
  const ctx = await browser.newContext({ serviceWorkers: 'block', offline: true })
  t.after(() => ctx.close())
  const visits = []
  await ctx.route('**/*', (route) => {
    if (!route.request().isNavigationRequest()) return route.abort()
    visits.push(route.request().url())
    const body = visits.length === 1 ? list(1, 2) + controls : second
    return route.fulfill({ contentType: 'text/html; charset=utf-8', body })
  })
  const page = await ctx.newPage()
  await page.goto(url)
  const next = (options = {}) =>
    nextVisibleJobs(page, { city: '广州', guard: async () => {}, previousIds: first, ...options })
  return { page, next, visits }
}
const ids = (rows) => rows.map((row) => row.id)

test('翻页读取下一批岗位，保留跨页部分重叠，最后一页不再点击', async (t) => {
  const { next, visits } = await fixture(
    t,
    '<style>.ui-icon-arrow-right::before { content: "→" }</style><div class="options-pages"><a href="?query=test&page=2"><i class="ui-icon-arrow-right"></i></a></div>',
    list(2, 3) + '<div class="pagination"><a aria-disabled="true" href="?page=3">下一页</a></div>',
  )
  const rows = await next()
  assert.deepEqual(ids(rows), ['boss-test_002', 'boss-test_003'])
  assert.equal(rows[1].city, '广州')
  assert.equal(await next({ previousIds: ids(rows) }), null)
  assert.deepEqual(visits, [url, url + '&page=2'])
})

test('等待异步切换结束，忽略 SPA 暂时空白与原页的延迟展示', async (t) => {
  const { next } = await fixture(
    t,
    `
    <button>下一页</button>
    <script>
      document.querySelector('button').onclick = () => {
        const list = document.querySelector('ul')
        setTimeout(() => list.innerHTML = '', 300)
        setTimeout(() => list.innerHTML = ${JSON.stringify(card(3))}, 750)
      }
    </script>`,
  )
  const rows = await next()
  assert.deepEqual(ids(rows), ['boss-test_003'])
})

test('点击加载更多仅返回新增部分，重复页停止', async (t) => {
  const { next } = await fixture(
    t,
    `
    <button>加载更多职位</button>
    <script>
      document.querySelector('button').onclick = () =>
        document.querySelector('ul').insertAdjacentHTML('beforeend', ${JSON.stringify(card(3))})
    </script>`,
  )
  const rows = await next()
  assert.deepEqual(ids(rows), ['boss-test_003'])
  assert.equal(await next({ previousIds: ids(rows), timeoutMs: 550 }), null)
})

test('不漏掉保存期间已经自动追加的卡片，不多点一次加载', async (t) => {
  const { page, next } = await fixture(t, '<button onclick="document.title = 1">加载更多</button>')
  await page
    .locator('ul')
    .evaluate((el, extra) => el.insertAdjacentHTML('beforeend', extra), card(3))
  assert.deepEqual(ids(await next()), ['boss-test_003'])
  assert.equal(await page.title(), '')
})

test('持续空白的异常列表需要核对，不能当作最后一页', async (t) => {
  const { next } = await fixture(
    t,
    '<button onclick="document.body.innerHTML = null">下一页</button>',
  )
  await assert.rejects(next({ timeoutMs: 400 }), /未加载完成/)
})

test('滚动可见职位列表加载，识别列表容器中的末尾提示', async (t) => {
  const { next } = await fixture(
    t,
    `
    <style>.job-list-box { height: 70px; overflow-y: auto } li { height: 64px }</style>
    <script>
      const box = document.createElement('div')
      box.className = 'job-list-box'
      const list = document.querySelector('ul')
      document.body.appendChild(box)
      box.appendChild(list)
      box.onscroll = () => {
        list.insertAdjacentHTML('beforeend', ${JSON.stringify(card(3))})
        box.insertAdjacentHTML('beforeend', '<p>没有更多了</p>')
      }
    </script>`,
  )
  const rows = await next()
  assert.deepEqual(ids(rows), ['boss-test_003'])
  assert.equal(await next({ previousIds: ids(rows) }), null)
})

test('拒绝非搜索链接、隐藏和禁用控件、弹窗、详情中的翻页以及有歧义的按钮', async (t) => {
  const { next, page, visits } = await fixture(
    t,
    `
    <div class="pagination">
      <a href="https://example.com/web/geek/jobs">下一页</a>
      <a href="/job_detail/test_003.html">下一页</a>
      <a href="/web/geek/chat">下一页</a>
      <button disabled>下一页</button>
      <button hidden>下一页</button>
      <button class="next">立即沟通</button>
    </div>
    <section class="job-detail-box"><button>加载更多</button></section>
    <div role="dialog"><button>下一页</button></div>
    <script>document.onclick = () => document.title = 'clicked'</script>`,
  )
  assert.equal(await next({ timeoutMs: 50 }), null)
  await page.locator('.pagination').evaluate((el) => {
    el.innerHTML = '<button>下一页</button><button>下一页</button>'
  })
  assert.equal(await next({ timeoutMs: 50 }), null)
  assert.equal(await page.title(), '')
  assert.deepEqual(visits, [url])
})

test('不缺省验证保护，点击前和等待新页时立即透传验证异常', async (t) => {
  const { page, next } = await fixture(t, '<button onclick="document.title = 1">下一页</button>')
  await assert.rejects(next({ guard: undefined }), /验证/)
  const stop = new Error('模拟安全验证')
  for (const when of [1, 2, 3, 4]) {
    let checks = 0
    const guard = async () => {
      if (++checks === when) throw stop
    }
    await assert.rejects(next({ guard }), (error) => error === stop)
    assert.equal(checks, when)
    assert.equal(await page.title(), when < 3 ? '' : '1')
  }
})

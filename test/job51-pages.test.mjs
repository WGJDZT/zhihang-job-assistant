import assert from 'node:assert/strict'
import test from 'node:test'
import { chromium } from 'playwright-core'
import { fetch51Jobs, job51SearchUrl } from '../server/job51.mjs'

test('前程无忧页码限制为 1 到 5，原站搜索网址不伪造页码', async () => {
  const first = job51SearchUrl('C++', '深圳')
  assert.ok(first.includes('keyword=C%2B%2B'))
  for (const page of [1, 2, 3, 4, 5]) assert.equal(job51SearchUrl('C++', '深圳', page), first)
  for (const page of [-1, 0, 1.5, 6, '2', NaN, Infinity, null]) {
    assert.equal(job51SearchUrl('C++', '深圳', page), '')
    const out = await fetch51Jobs({ keywords: ['C++'], city: '深圳', page })
    assert.deepEqual(out.jobs, [])
    assert.equal(out.sources[0].hasMore, false)
    assert.match(out.sources[0].error, /页码/)
  }
})

// The current-page highlight changes immediately. Updating the rendered card
// takes longer, and the site leaves the address bar unchanged.
const fixture = `
  <div class="joblist-item">
    <div class="joblist-item-job" sensorsdata='{"jobId":"123456781"}'>
      <span class="jname">示例职位</span>
      <span class="area">广州</span>
      <span class="cname">示例公司</span>
    </div>
  </div>
  <div class="el-pagination">
    <ul>
      <li class="number active">1</li><li class="number">2</li>
      <li class="number">3</li><li class="number">4</li><li class="number">5</li>
    </ul>
    <button class="btn-next">下一页</button>
  </div>
  <script>
    for (const button of document.querySelectorAll(".number")) button.onclick = () => {
      const n = +button.innerText
      document.querySelector(".active").classList.remove("active")
      button.classList.add("active")
      if (n === 3) document.body.insertAdjacentHTML("beforeend", "<div role=dialog>扫码登录</div>")
      if (n === 3 || n === 4) return
      setTimeout(() => {
        const id = String(123456780 + n)
        document.querySelector(".joblist-item-job").setAttribute("sensorsdata", JSON.stringify({jobId:id}))
        document.querySelector(".btn-next").disabled = n === 5
      }, 320)
    }
  </script>
`

test('前程无忧核对目标页和新职位，缓存按页区分，遇到验证或重复页立即停下', async (t) => {
  const launch = chromium.launch.bind(chromium)
  const browser = await launch({
    channel: 'chrome',
    headless: true,
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
  })
  const close = browser.close.bind(browser)
  t.after(() => close())
  t.mock.method(chromium, 'launch', async () => browser)
  t.mock.method(browser, 'close', async () => {})
  const open = browser.newPage.bind(browser)
  const urls = []
  t.mock.method(browser, 'newPage', async (settings) => {
    const page = await open({ ...settings, offline: true })
    await page.route('**/*', (route) => {
      const url = route.request().url()
      if (url !== job51SearchUrl('固件', '广州')) return route.abort()
      urls.push(url)
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: fixture })
    })
    return page
  })
  const read = (page) => fetch51Jobs({ city: '广州', keywords: ['固件'], page })
  const [one, two, blocked, last] = await Promise.all([1, 2, 3, 5].map(read))
  for (const [out, page] of [
    [one, 1],
    [two, 2],
    [last, 5],
  ]) {
    assert.deepEqual(
      out.jobs.map((job) => job.id),
      ['51job-12345678' + page],
    )
    assert.equal(out.sources[0].hasMore, page !== 5)
    assert.deepEqual(await read(page), out)
  }
  assert.equal(urls.length, 4)
  assert.deepEqual(blocked.jobs, [])
  assert.equal(blocked.sources[0].paused, true)
  const repeated = await read(4)
  assert.deepEqual(repeated.jobs, [])
  assert.equal(repeated.sources[0].hasMore, false)
  assert.match(repeated.sources[0].error, /重复/)
  assert.equal(urls.length, 5)
})

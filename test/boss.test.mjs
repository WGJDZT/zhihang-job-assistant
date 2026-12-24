import test from 'node:test'
import assert from 'node:assert/strict'
import { bossSearchUrl, fetchBossJobs } from '../server/boss.mjs'

test('搜索链接使用官网城市编号，编码特殊字符，未知城市回落全国', () => {
  for (const [city, code] of [
    ['广州', 101280100],
    ['深圳市', 101280600],
    [' 北京 ', 101010100],
    ['上海', 101020100],
    ['杭州', 101210100],
    ['东莞', 101281600],
    ['未知城市', 100010000],
    ['constructor', 100010000],
    ['', 100010000],
  ]) {
    const url = new URL(bossSearchUrl(' C++ & AI #研发 ', city))
    assert.equal(url.origin, 'https://www.zhipin.com')
    assert.equal(url.pathname, '/c' + code + '/')
    assert.equal(url.searchParams.get('query'), 'C++ & AI #研发')
    assert.equal(url.hash, '')
  }
})

test('联系方式及多行简历内容不写入跳转参数', () => {
  for (const text of ['name@example.com', '电话 13800000000', '姓名\n工作经历', '简历'.repeat(50)]) {
    assert.equal(bossSearchUrl(text, '广州'), 'https://www.zhipin.com/c101280100/')
  }
})

test('明确反馈限制，无后台请求，不计入真实职位', async (t) => {
  const spy = t.mock.method(globalThis, 'fetch', () => {
    throw new Error('不应联网')
  })
  const { jobs, sources } = await fetchBossJobs({ keywords: ['智能体'], city: '深圳' })
  assert.deepEqual(jobs, [])
  assert.equal(sources[0].count, 0)
  assert.equal(sources[0].name, 'BOSS 直聘')
  assert.match(sources[0].error, /验证/)
  assert.equal(sources[0].searchUrl, bossSearchUrl('智能体', '深圳'))
  assert.equal(spy.mock.callCount(), 0)
})

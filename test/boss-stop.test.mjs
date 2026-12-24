import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import { BossPilot } from '../server/boss-pilot.mjs'
import { Pause } from '../server/boss-window.mjs'

function fixture(t) {
  const resume = { version: 'test', filename: '样例.docx', profile: { keywords: ['AI'] } }
  const codes = ['boss-abc123', 'boss-xyz789']
  const records = new Map()
  const actions = []
  const window = {
    open: true,
    inspect: async () => ({ state: 'ready', loggedIn: true }),
    greet: async (job, commit) => {
      window.interrupt()
      commit()
      actions.push(job.id)
      return { status: 'greeted' }
    },
  }
  const pilot = new BossPilot({
    window,
    getResume: () => resume,
    lookup: (id) => ({
      id,
      title: '测试',
      company: '虚拟',
      source: 'BOSS 直聘',
      url: 'https://www.zhipin.com/job_detail/' + id.slice(5) + '.html',
    }),
    getRecord: (id) => records.get(id),
    writeRecord: (j, status) => records.set(j.id, { status, filename: resume.filename }),
  })
  pilot.loggedIn = true
  clearInterval(pilot.timer)
  const command = (action, data = {}) => pilot.command({ action, version: resume.version, ...data })
  const start = () => command('greet', { ids: codes, watch: true, confirm: 'greet-then-send-approved' })
  async function settle() {
    for (let n = 0; n < 20 && pilot.running; n++) await setImmediate()
    assert.equal(pilot.running, false)
    return pilot.status()
  }
  return { pilot, window, actions, codes, records, command, start, settle }
}
test('打招呼期间关闭自动检查，后续岗位不再加入附件发送队列', async (t) => {
  const { pilot, codes, start, settle, command, actions } = fixture(t)
  await start()
  await command('unwatch')
  const status = await settle()
  assert.deepEqual(actions, codes)
  assert.deepEqual(status.watchIds, [])
  assert.equal(pilot.locked, false)
})
test('中止批次不会再打开未处理的岗位', async (t) => {
  const { start, settle, command, actions } = fixture(t)
  await start()
  await command('stop')
  const status = await settle()
  assert.equal(status.operation, '')
  assert.ok(actions.length < 2)
  assert.equal(status.locked, false)
})
test('登录失效后撤销自动检查，恢复时不沿用旧账号授权', async (t) => {
  const { pilot, window, start, settle, command } = fixture(t)
  await start()
  assert.equal((await settle()).watchIds.length, 2)
  window.inspect = async () => ({ state: 'login', loggedIn: false })
  pilot.nextCheck = Date.now() - 1
  pilot.tick()
  const s = await settle()
  assert.equal(s.phase, 'paused')
  assert.deepEqual(s.watchIds, [])
  window.inspect = async () => ({ state: 'ready', loggedIn: true })
  await command('resume')
  assert.equal((await settle()).phase, 'idle')
})
test('附件检查时取消自动检查，暂停的请求不会自行恢复', async (t) => {
  const { pilot, window, start, settle, command } = fixture(t)
  await start()
  await settle()
  window.attach = async () => {
    throw new Pause('verify', '安全验证')
  }
  pilot.nextCheck = Date.now() - 1
  pilot.tick()
  assert.equal((await settle()).phase, 'paused')
  await command('unwatch')
  assert.equal(pilot.locked, false)
  assert.deepEqual(pilot.status().watchIds, [])
})

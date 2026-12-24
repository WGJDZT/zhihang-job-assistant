import { test } from 'node:test'
import assert from 'node:assert/strict'
import { importBoss } from '../server/import-boss.mjs'
import { readFileSync } from 'node:fs'

const sample = {
  title: 'AI应用工程师',
  company: '演示',
  city: '广州市',
  description: '12-20K·13薪 本科 1-3年 Python 工作流 智能体',
  url: 'https://www.zhipin.com/job_detail/abcdef_ID.html?tracking=123',
}
test('BOSS 直聘岗位导入仅保留职位链接和填写的职位信息', () => {
  const job = importBoss({ ...sample, email: 'user@example.org' })
  assert.equal(job.id, 'boss-abcdef_ID')
  assert.equal(job.city, '广州')
  assert.equal(job.experience, '1-3年')
  assert.equal(job.education, '本科')
  assert.equal(job.salary, '12-20K·13薪')
  assert.ok(!job.url.includes('tracking') && !job.email)
  for (const url of [
    'https://other.com/job_detail/abcdef_ID.html',
    'file:///bad',
    'https://www.zhipin.com.example.org/job_detail/abcdef_ID.html',
  ]) {
    assert.throws(() => importBoss({ ...sample, url }))
  }
})
test('公开列表记录保留可核对来源和唯一职位编号，不得含有收件人', () => {
  const jobs = JSON.parse(readFileSync(new URL('../data/boss-seed.json', import.meta.url), 'utf8'))
  assert.ok(jobs.length > 0)
  assert.equal(jobs.length, new Set(jobs.map((j) => j.id)).size)
  for (const job of jobs) {
    assert.equal(job.source, 'BOSS 直聘')
    assert.ok(job.listUrl && job.verifiedAt && !job.email)
    assert.equal(importBoss(job).id, job.id)
  }
})

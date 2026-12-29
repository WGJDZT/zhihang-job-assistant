import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createBossLibrary } from '../server/boss-library.mjs'
import { importBoss, importBossBatch } from '../server/import-boss.mjs'

function fixture(t) {
  const priv = mkdtempSync(join(tmpdir(), 'zhihang-jobs-'))
  const file = join(priv, 'boss.json')
  t.after(() => {
    for (const entry of readdirSync(priv, { withFileTypes: true })) {
      const path = join(priv, entry.name)
      if (entry.isDirectory()) rmdirSync(path)
      else unlinkSync(path)
    }
    rmdirSync(priv)
  })
  function open(initial = []) {
    const catalog = new Map(initial.map((j) => [j.id, j]))
    const save = createBossLibrary({
      priv,
      valid: (job) => !job.deadline || job.deadline >= '2026-12-01',
      lookup: (id) => catalog.get(id),
      register: (jobs) => jobs.forEach((job) => catalog.set(job.id, job)),
    })
    return { catalog, save }
  }
  return { open, priv, file, read: () => JSON.parse(readFileSync(file, 'utf8')) }
}

function job(code, overrides) {
  return {
    ...importBoss({
      title: '智能体开发工程师',
      company: '示例公司',
      city: '广州',
      description: '负责对话式系统的开发和部署',
      url: 'https://www.zhipin.com/job_detail/' + code + '.html',
    }),
    ...overrides,
  }
}

test('整页导入按可信编号去重，缺少详情链接只保留可评分的参考条目，重启后仍生效', (t) => {
  const { open, read } = fixture(t)
  const example = job('paste_001', {
    salary: '12-18K',
    education: '本科',
    email: 'extra@example.org',
  })
  const items = importBossBatch([
    example,
    { ...example, url: example.url + '?token=example' },
    { ...example, url: '', title: '硬件工程师' },
    { ...example, url: '', title: '硬件工程师' },
  ])
  assert.equal(items.length, 2)
  assert.equal(items[0].url, example.url)
  assert.equal(items[0].salary, '12-18K')
  assert.equal(items[0].education, '本科')
  assert.equal(items[1].referenceOnly, true)
  assert.match(items[1].id, /^reference-/)
  assert.match(items[1].url, /^https:\/\/www.zhipin.com\/c101280100\//)
  const store = open()
  assert.equal(store.save(items).added, 2)
  assert.equal(open().save(items).duplicates, 2)
  assert.equal(open().catalog.get(items[1].id).referenceOnly, true)
  assert.equal(store.save([{ ...items[1], url: example.url }]).duplicates, 0)
  assert.doesNotMatch(JSON.stringify(read()), /token|extra@/)
  for (const list of [
    [],
    [null],
    Array(51).fill(example),
    [{ ...example, url: 'https://example.org/' }],
    [{ ...example, description: '邮箱 private@example.org' }],
  ])
    assert.throws(() => importBossBatch(list))
})

test('跨关键词和跨轮次按岗位编号去重，公开岗位也计入重复，重启后可继续添加', (t) => {
  const { open, read } = fixture(t)
  const a = job('sample_a')
  const b = job('sample_b')
  const c = job('sample_c')
  const seed = { ...a, email: '', salary: '15-25K', tags: ['大模型'] }
  const first = open([seed])
  assert.deepEqual(first.save([a, b, b]), { added: 1, duplicates: 2 })
  assert.equal(first.catalog.size, 2)
  assert.equal(first.catalog.get(a.id).salary, '15-25K')
  assert.deepEqual(first.catalog.get(a.id).tags, ['大模型'])
  const second = open()
  assert.deepEqual(second.catalog, first.catalog)
  assert.deepEqual(second.save([b, c]), { added: 1, duplicates: 1 })
  assert.deepEqual(
    read().map((row) => row.id),
    [a.id, b.id, c.id],
  )
  assert.deepEqual(open().catalog, second.catalog)
})

test('没有新信息的重复页面仍计数，但不替换内存中的岗位', (t) => {
  const { open } = fixture(t)
  const { save, catalog } = open()
  const a = job('sample_a')
  save([a])
  const original = catalog.get(a.id)
  assert.deepEqual(save([{ ...a, addedAt: a.addedAt + 1 }, a]), { added: 0, duplicates: 2 })
  assert.equal(catalog.get(a.id), original)
})

test('原有 BOM 文件能恢复完整详情，更新薪资、合并标签并保留首次收录时间', (t) => {
  const { file, open, read } = fixture(t)
  const a = job('sample_a', {
    tags: ['Agent', 'Python'],
    salary: '10-15K',
    education: '本科',
    addedAt: 100,
  })
  const b = job('sample_a', {
    tags: ['Python', '智能体'],
    salary: '12-18K',
    description: '职位列表信息 · 智能体开发工程师 · 示例公司 · 12-18K · 广州',
    addedAt: 200,
  })
  writeFileSync(file, '\uFEFF' + JSON.stringify([a, { ...a, tags: [] }]))
  const { save, catalog } = open()
  assert.equal(catalog.size, 1)
  assert.deepEqual(save([b]), { added: 0, duplicates: 1 })
  const expected = { ...a, tags: ['Agent', 'Python', '智能体'], salary: '12-18K' }
  assert.deepEqual(catalog.get(a.id), expected)
  assert.deepEqual(read(), [expected])
  assert.deepEqual(open().catalog.get(a.id), expected)
})

test('加载和写入都阻止非 BOSS、收件人、伪造链接与编号、过期岗位进入目录', (t) => {
  const { open, file, read } = fixture(t)
  const a = job('sample_a')
  const rejected = [
    null,
    { ...a, source: '其他渠道' },
    { ...a, email: 'example@example.org' },
    { ...a, id: 'boss-sample_b' },
    { ...a, id: 'user-sample_a' },
    { ...a, url: a.url + '?token=123' },
    { ...a, url: a.url.replace('zhipin.com', 'zhipin.com.example.org') },
    { ...a, deadline: '2001-01-01' },
  ]
  const first = open()
  assert.deepEqual(first.save(rejected), { added: 0, duplicates: 0 })
  assert.equal(first.catalog.size, 0)
  assert.equal(existsSync(file), false)
  writeFileSync(file, JSON.stringify(rejected))
  const next = open()
  assert.equal(next.catalog.size, 0)
  next.save([...rejected, { ...a, score: 100, listUrl: 'https://example.org/', seenAt: 1234 }])
  assert.deepEqual(read(), [{ ...a, tags: [] }])
})

test('原子替换失败时，未发布的岗位不计入下次去重，也不会留下临时文件', (t) => {
  const { open, priv, file, read } = fixture(t)
  const { save, catalog } = open()
  const a = job('sample_a')
  mkdirSync(file)
  assert.throws(() => save([a]))
  assert.equal(catalog.size, 0)
  assert.deepEqual(readdirSync(priv), ['boss.json'])
  rmdirSync(file)
  assert.deepEqual(save([a]), { added: 1, duplicates: 0 })
  assert.deepEqual(read(), [catalog.get(a.id)])
})

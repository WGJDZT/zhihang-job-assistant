import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { atomicWritePrivate, ensurePrivateDir } from './launch-service.mjs'
import { referenceFields } from './import-boss.mjs'

function isBossJob(job) {
  if (job?.referenceOnly === true) {
    if (
      job.source !== 'BOSS 直聘' ||
      job.email ||
      ![job.title, job.company, job.city].every((s) => typeof s === 'string' && s.trim())
    )
      return false
    const expected = referenceFields(job)
    return job.id === expected.id && job.url === expected.url
  }
  return (
    job?.source === 'BOSS 直聘' &&
    !job.email &&
    typeof job.id === 'string' &&
    /^boss-[\w~-]{6,100}$/.test(job.id) &&
    job.url === 'https://www.zhipin.com/job_detail/' + job.id.slice(5) + '.html' &&
    typeof job.title === 'string' &&
    job.title.trim() &&
    typeof job.company === 'string' &&
    job.company.trim()
  )
}

function descriptionRank(text) {
  if (!text) return 0
  // A synthetic list summary can be longer than the actual job description.
  return text.startsWith('职位列表信息 · ') ? 1 : 1 + text.length
}

const fields = [
  'city',
  'district',
  'salary',
  'education',
  'experience',
  'type',
  'publishedAt',
  'verifiedAt',
  'deadline',
]

function mergeJob(old, job) {
  // Copy only job data, never recipients, scores, session data or tracked links.
  const { id, source, title, company, url } = job
  const merged = { id, source, title, company, url }
  if (job.referenceOnly) merged.referenceOnly = true
  const tags = new Set()
  for (const row of [old, job]) {
    if (!row) continue
    for (const field of fields) {
      const value = row[field]
      if (typeof value !== 'string') continue
      if (merged[field] && (!value.trim() || value === '未注明' || value === '面议')) continue
      merged[field] = value
    }
    if (
      typeof row.description === 'string' &&
      descriptionRank(row.description) >= descriptionRank(merged.description)
    ) {
      merged.description = row.description
    }
    if (Array.isArray(row.tags)) {
      for (const tag of row.tags) if (typeof tag === 'string' && tag.trim()) tags.add(tag.trim())
    }
    if (
      typeof row.listUrl === 'string' &&
      /^https:\/\/www\.zhipin\.com\/zhaopin\/[\w~-]+\/$/.test(row.listUrl)
    ) {
      merged.listUrl = row.listUrl
    }
    if (Number.isFinite(row.addedAt)) merged.addedAt ??= row.addedAt
    if (row.fromSearch === true) merged.fromSearch = true
  }
  merged.city ||= '未注明'
  merged.tags = [...tags]
  return merged
}

function replaceFile(path, jobs) {
  atomicWritePrivate(path, JSON.stringify(jobs))
}

export function createBossLibrary({ priv, valid, lookup, register }) {
  ensurePrivateDir(priv)
  const file = join(priv, 'boss.json')
  const records = new Map()

  function prepare(jobs) {
    const updates = new Map()
    let added = 0
    let duplicates = 0
    for (const job of jobs) {
      if (!isBossJob(job) || !valid(job)) continue
      const old = updates.get(job.id) ?? records.get(job.id) ?? lookup(job.id)
      if (old && !isBossJob(old)) continue
      if (old) duplicates++
      else added++
      updates.set(job.id, mergeJob(old, job))
    }
    return { updates, added, duplicates }
  }

  function publish(updates) {
    for (const [id, job] of updates) records.set(id, job)
    register([...updates.values()])
  }

  if (existsSync(file)) {
    const saved = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
    if (!Array.isArray(saved)) throw new Error('无法读取 BOSS 岗位库，已保留原文件。')
    publish(prepare(saved).updates)
  }

  return function storeBossJobs(jobs) {
    const { updates, added, duplicates } = prepare(jobs)
    // A repeated page still contributes to the counters, but does not rewrite the library.
    for (const [id, job] of updates) {
      if (isDeepStrictEqual(records.get(id), job)) updates.delete(id)
    }
    if (updates.size) {
      const snapshot = new Map(records)
      for (const [id, job] of updates) snapshot.set(id, job)
      replaceFile(file, [...snapshot.values()])
      publish(updates)
    }
    return { added, duplicates }
  }
}

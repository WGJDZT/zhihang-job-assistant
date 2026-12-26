// Only compare a company's displayed full name. Keep branches, regions and
// legal suffixes distinct. Unknown and masked names cannot identify a company.
function companyKey(name) {
  if (typeof name !== 'string') return ''
  const key = name.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase()
  if (
    !/[\p{L}\p{N}]/u.test(key) ||
    /[*…]|\.\.\.|保密|未公开|未披露|暂不透露/.test(key) ||
    /^(?:公司)?(?:未注明|未知|未提供|不详|匿名|未填写|暂无|未显示|不限)(?:公司)?$/.test(key) ||
    /^(?:某公司|某企业|招聘方|n\/a|null|undefined)$/.test(key)
  )
    return ''
  return key
}

export function reviewBatch(items, records = []) {
  const prior = new Set()
  for (const r of records) {
    if (!r.status || (r.status === 'failed' && !r.needsReview) || r.status === 'closed') continue
    const key = companyKey(r.company)
    if (key) prior.add(key)
  }
  const groups = new Map()
  const repeated = new Set()
  const recorded = new Set()
  const lower = []
  let repeatedCompanies = 0
  let recordedCompanies = 0
  let unknown = 0
  for (const item of items) {
    const key = companyKey(item.company)
    if (!key) {
      unknown++
      continue
    }
    const best = groups.get(key)
    if (prior.has(key)) {
      recorded.add(item.id)
      if (!best) recordedCompanies++
    }
    const score = Number.isFinite(item.score) ? item.score : -Infinity
    if (best) {
      if (!repeated.has(best.id)) repeatedCompanies++
      repeated.add(best.id)
      repeated.add(item.id)
      // Equal scores keep the first item in the user's chosen sort order.
      if (score <= best.score) {
        lower.push(item.id)
        continue
      }
      lower.push(best.id)
    }
    groups.set(key, { id: item.id, score })
  }
  return {
    companies: groups.size,
    unknown,
    repeatedCompanies,
    recordedCompanies,
    repeated,
    recorded,
    lower,
  }
}

// Edits only subtract IDs from the original selection. Undoing the most recent
// edit cannot bring back jobs removed by a previous edit or a different batch.
export function remainingJobs(jobs, edits) {
  if (!edits.length) return jobs
  const excluded = new Set(edits.flat())
  return jobs.filter((job) => !excluded.has(job.id))
}

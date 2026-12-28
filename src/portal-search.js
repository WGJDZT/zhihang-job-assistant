import { defaultPages, pageChoices } from '../shared/portals.mjs'

const pageSetting = 'zhihang.public.pages.v1'
export function readPageLimit() {
  try {
    const value = Number(localStorage.getItem(pageSetting))
    if (pageChoices.includes(value)) return value
  } catch {}
  return defaultPages
}
export function savePageLimit(n) {
  if (!pageChoices.includes(n)) return
  try {
    localStorage.setItem(pageSetting, String(n))
  } catch {}
}

export function mergeSearchJobs(existing, response, isBoss) {
  // Keep new BOSS arrivals while a public page is on the wire. Later public
  // batches only carry the changed jobs, never a replacement catalog.
  const jobs = new Map()
  for (const job of existing) if (response.partial || isBoss(job)) jobs.set(job.id, job)
  for (const id of response.removedIds || []) jobs.delete(id)
  for (const job of response.jobs) if (!isBoss(job) || !jobs.has(job.id)) jobs.set(job.id, job)
  return [...jobs.values()]
}

const union = (a = [], b = []) => [...new Set([...a, ...b])]
const pause = () => new Promise((resolve) => setTimeout(resolve, 800))

// Summarize by platform and city. Check repeated pages within one term,
// since two different terms can legitimately have the same first page.
export async function runPublicSearch({
  body,
  terms,
  maxPages,
  request,
  onProgress,
  onBatch,
  stopped,
  stale,
  rest = pause,
}) {
  const summaries = new Map()
  const disabled = new Set()
  const paused = new Set()
  const words = [...new Set(terms)].slice(0, 4)
  if (!words.length) words.push('')
  let updated = 0,
    noKeywords = false,
    batches = 0
  const keys = []
  const status = () => ({
    sources: [...summaries.values()],
    updated,
    noKeywords,
    keys: [...keys],
    stopped: stopped(),
  })
  for (const [index, word] of words.entries()) {
    const visited = new Map()
    let targets =
      index === 0
        ? undefined
        : [...summaries.values()]
            .filter((s) => s.target && !paused.has(s.portal) && !disabled.has(s.target))
            .map((s) => s.target)
    for (let page = 1; page <= maxPages; page++) {
      if (targets && !targets.length) break
      if (stale() || stopped()) return status()
      if (batches) await rest()
      if (stale() || stopped()) return status()
      onProgress({ index: index + 1, total: words.length, keyword: word, page, maxPages, targets })
      const response = await request({
        ...body,
        query: index ? word : body.query,
        ...(targets && { targets, page }),
        retryPortal: !batches ? body.retryPortal : undefined,
      })
      if (stale()) return null
      batches++
      if (page === 1 && word) keys.push(word)
      noKeywords = !!response.noKeywords
      updated += response.updated || 0
      const additions = new Set(response.newIds || [])
      const next = []
      for (const s of response.sources) {
        const key = s.target || s.name
        if (!s.portal) {
          summaries.set(key, s)
          continue
        }
        const before = summaries.get(key)
        const ids = union(before?.ids, s.ids)
        const fresh = union(
          before?.newIds,
          (s.ids || []).filter((id) => additions.has(id)),
        )
        const seen = visited.get(key) || new Set()
        const repeat = !!s.ids?.length && s.ids.every((id) => seen.has(id))
        for (const id of s.ids || []) seen.add(id)
        visited.set(key, seen)
        if (s.paused) paused.add(s.portal)
        if (s.error) disabled.add(s.target)
        const count = ids.length || s.count || 0
        summaries.set(key, {
          ...s,
          ids,
          newIds: fresh,
          count,
          pages: (before?.pages || 0) + (s.error || repeat ? 0 : 1),
          duplicates:
            (before?.duplicates || 0) + Math.max(0, (before?.count || 0) + s.count - count),
          moreReason: repeat ? '列表与已读页面重复，已停止本组翻页。' : s.moreReason,
        })
        if (s.target && s.hasMore && s.ids?.length && !repeat && !s.error && !s.paused) next.push(s)
      }
      onBatch(response, status())
      if (noKeywords) return status()
      targets = next.filter((s) => !paused.has(s.portal)).map((s) => s.target)
    }
  }
  return status()
}

export function portalCounts(status, portal) {
  const sources = status?.sources?.filter((s) => s.portal === portal) || []
  return {
    ids: new Set(sources.flatMap((s) => s.ids || [])),
    newIds: new Set(sources.flatMap((s) => s.newIds || [])),
    pages: sources.reduce((sum, s) => sum + (s.pages || 0), 0),
    duplicates: sources.reduce((sum, s) => sum + (s.duplicates || 0), 0),
  }
}

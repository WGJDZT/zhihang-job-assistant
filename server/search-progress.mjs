import { assertNoName, resolveTerms } from '../shared/job-terms.mjs'

// Only restore a read-only search. Browser sessions, chats, delivery queues
// and attachment permissions never belong in this file.
export function toProgress(pilot, task) {
  const resume = pilot.getResume()
  if (
    !resume?.fingerprint ||
    task?.operation !== 'search' ||
    !pilot.searched ||
    task.cursor >= task.items.length ||
    task.items[0]?.sync
  )
    return null
  return {
    schema: 1,
    fingerprint: resume.fingerprint,
    groups: task.items.map(({ city, keyword }) => ({ city, keyword })),
    cursor: task.cursor,
    savedPages: (task.items[task.cursor]?.savedPages || []).map((page) => [...page]),
    ids: [...pilot.results],
    newIds: [...pilot.newIds],
    stats: { ...pilot.searchStats },
  }
}

export function readProgress(store, resume) {
  if (!store || !resume?.fingerprint) return null
  try {
    const value = store.read()
    if (value?.schema !== 1 || value.fingerprint !== resume.fingerprint) return null
    const { groups, cursor, ids, newIds, stats, savedPages } = value
    const validId = (id) => typeof id === 'string' && /^boss-[\w~-]{6,100}$/.test(id)
    const list = (a) => Array.isArray(a) && a.every(validId)
    const count = (n) => Number.isSafeInteger(n) && n >= 0
    if (
      !Array.isArray(groups) ||
      !count(cursor) ||
      cursor >= groups.length ||
      groups.length > 150 ||
      !list(ids) ||
      !list(newIds) ||
      !count(stats.maxPages) ||
      !stats.maxPages ||
      stats.maxPages > 10 ||
      !count(stats.pages) ||
      !count(stats.added) ||
      !count(stats.duplicates) ||
      stats.groups !== groups.length ||
      stats.completed !== cursor ||
      !Array.isArray(savedPages) ||
      savedPages.length > stats.maxPages ||
      !savedPages.every(list) ||
      !groups.every(
        (g) =>
          typeof g.city === 'string' &&
          /^[\p{Script=Han}]{1,10}$/u.test(g.city) &&
          typeof g.keyword === 'string' &&
          g.keyword.trim() &&
          g.keyword.length <= 40 &&
          !/[@\r\n]|\d{5}/.test(g.keyword),
      )
    )
      return null
    // Reconstruct the plan from just the location and term, ignoring arbitrary
    // objects or flags that may have been written by a different version.
    const items = groups.map(({ city, keyword }) => ({
      city,
      keyword: assertNoName(resolveTerms([], [], [keyword]), resume.profile?.name)[0],
    }))
    items[cursor].savedPages = savedPages.map((page) => new Set(page))
    return {
      items,
      cursor,
      ids,
      newIds,
      stats: {
        completed: cursor,
        groups: groups.length,
        pages: stats.pages,
        maxPages: stats.maxPages,
        added: stats.added,
        duplicates: stats.duplicates,
        city: items[cursor].city,
        keyword: items[cursor].keyword,
        page: savedPages.length,
      },
    }
  } catch {
    // An invalid or incomplete optional checkpoint must not prevent startup.
    return null
  }
}

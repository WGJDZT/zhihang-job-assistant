import { portalAreas } from '../shared/portals.mjs'
import { fetch51Jobs, job51SearchUrl } from './job51.mjs'
import { fetchZhaopin, zhaopinSearchUrl } from './zhaopin.mjs'

const providers = {
  '51job': { read: fetch51Jobs, search: job51SearchUrl },
  zhaopin: { read: fetchZhaopin, search: zhaopinSearchUrl },
}

// A verification page pauses that site across cities and dashboard reloads.
// Retrying requires an explicit click. No account cookies are imported.
export function createPortalSearch(sites = providers) {
  const paused = new Set()
  return async ({ keywords, city, signal, retryPortal, page = 1, targets }) => {
    if (retryPortal) paused.delete(retryPortal)
    const tasks = portalAreas(city)
      .filter(({ target }) => !targets || targets.includes(target))
      .map(async ({ portal: key, label, place, target }) => {
        const site = sites[key]
        const meta = {
          portal: key,
          target,
          page,
          name: label + '（' + (place || '全国') + '）',
          city: place || '全国',
          searchUrl: site.search(keywords[0], place, page),
          keyword: keywords[0],
          count: 0,
        }
        const empty = (error, stopped = false) => ({
          jobs: [],
          sources: [{ ...meta, error, paused: stopped }],
        })
        if (paused.has(key))
          return empty(label + '需要登录或验证，已暂停获取，请前往原站查看。', true)
        try {
          const { jobs, sources } = await site.read({
            keywords: [keywords[0]],
            city: place,
            page,
            signal,
          })
          const source = sources[0]
          if (source?.paused) paused.add(key)
          return {
            jobs,
            sources: [
              {
                ...meta,
                count: jobs.length,
                ids: jobs.map((j) => j.id),
                error: source?.error,
                paused: source?.paused,
                moreReason: source?.moreReason,
                hasMore: source?.hasMore === true,
              },
            ],
          }
        } catch {
          return empty(label + '暂时无法连接。')
        }
      })
    const results = await Promise.all(tasks)
    return { jobs: results.flatMap((r) => r.jobs), sources: results.flatMap((r) => r.sources) }
  }
}

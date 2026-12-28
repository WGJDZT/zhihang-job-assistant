import { preferred, priority } from './search-plan.mjs'

export const portals = [
  ['51job', '前程无忧'],
  ['zhaopin', '智联招聘'],
]

export const pageChoices = [1, 2, 3, 4, 5]
export const defaultPages = 3

export function portalAreas(city) {
  return portals.flatMap(([portal, label]) => {
    // 51job silently chooses one city by geolocation on an unscoped page.
    const both = city === preferred || (portal === '51job' && (!city || city === '全国'))
    return (both ? priority : [city]).map((place) => ({
      portal,
      label,
      place,
      target: portal + '@' + (place || '全国'),
    }))
  })
}

export const portalKey = (source) => portals.find(([, name]) => source === name)?.[0]
export function channelLabel(job) {
  if (job.source === 'BOSS 直聘' || portalKey(job.source)) return job.source
  return job.email ? '邮箱直投' : '官网申请'
}

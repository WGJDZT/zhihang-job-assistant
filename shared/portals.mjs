export const portals = [
  ['51job', '前程无忧'],
  ['zhaopin', '智联招聘'],
]

export const portalKey = (source) => portals.find(([, name]) => source === name)?.[0]
export function channelLabel(job) {
  if (job.source === 'BOSS 直聘' || portalKey(job.source)) return job.source
  return job.email ? '邮箱直投' : '官网申请'
}

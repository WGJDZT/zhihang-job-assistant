// The dashboard and browser queue use the same plan. Only the first tier
// searches Guangzhou and Shenzhen, alternating the two for each term.
export const preferred = '广深优先'
export const priority = ['广州', '深圳']
export const moreCities = [
  '佛山',
  '东莞',
  '杭州',
  '上海',
  '北京',
  '珠海',
  '成都',
  '武汉',
  '长沙',
  '南京',
  '苏州',
  '厦门',
  '全国',
]
export const defaults = { maxPages: 3, extraCities: ['佛山', '东莞', '杭州', '全国'] }

export function searchPlan({ city = preferred, words, extraCities = defaults.extraCities }) {
  const tiers =
    city === preferred
      ? [priority, moreCities.filter((c) => extraCities.includes(c))]
      : [[city || '全国']]
  return tiers.flatMap((cities) =>
    words.flatMap((keyword) =>
      cities.map((city) => ({ city, keyword: city === '远程' ? keyword + ' 远程' : keyword })),
    ),
  )
}

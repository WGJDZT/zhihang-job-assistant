// BOSS 直聘城市主页的“热门职位”链接使用 /c{城市编号}/?position=&industry=&query=...
// 生成链接供用户自行打开。这里不读取官网、登录信息或用户浏览器。
const cityCodes = {
  全国: 100010000,
  北京: 101010100,
  天津: 101030100,
  上海: 101020100,
  重庆: 101040100,
  广州: 101280100,
  深圳: 101280600,
  佛山: 101280800,
  东莞: 101281600,
  珠海: 101280700,
  惠州: 101280300,
  中山: 101281700,
  江门: 101281100,
  汕头: 101280500,
  杭州: 101210100,
  宁波: 101210400,
  温州: 101210700,
  成都: 101270100,
  郑州: 101180100,
  武汉: 101200100,
  西安: 101110100,
  南京: 101190100,
  苏州: 101190400,
  无锡: 101190200,
  合肥: 101220100,
  厦门: 101230200,
  福州: 101230100,
  长沙: 101250100,
  青岛: 101120200,
  济南: 101120100,
  南昌: 101240100,
  南宁: 101300100,
  昆明: 101290100,
  贵阳: 101260100,
  沈阳: 101070100,
  大连: 101070200,
  石家庄: 101090100,
  太原: 101100100,
  海口: 101310100,
  兰州: 101160100,
  长春: 101060100,
  哈尔滨: 101050100,
  乌鲁木齐: 101130100,
}

export function bossSearchUrl(keyword = '', city = '') {
  const label = String(city ?? '')
    .trim()
    .replace(/市$/, '')
  const code = Object.hasOwn(cityCodes, label) ? cityCodes[label] : cityCodes.全国
  const term = String(keyword ?? '').trim()
  const url = new URL('https://www.zhipin.com/c' + code + '/')
  if (term && term.length <= 40 && !/[@\r\n]|\d{6}/.test(term)) {
    url.search = new URLSearchParams({ position: '', industry: '', query: term })
  }
  return url.href
}

export async function fetchBossJobs({ keywords = [], city = '', signal } = {}) {
  const source = {
    name: 'BOSS 直聘',
    count: 0,
    error: 'BOSS 直聘要求在官网验证，无法在后台自动获取职位。请打开官网搜索并导入岗位。',
  }
  if (!signal?.aborted) source.searchUrl = bossSearchUrl(keywords[0], city)
  return { jobs: [], sources: [source] }
}

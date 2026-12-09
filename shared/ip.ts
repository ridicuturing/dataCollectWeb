/** 可选的公网 IP 采集频率（分钟） */
export const IP_INTERVAL_OPTIONS = [1, 5, 10, 30, 60] as const

/** 公网 IP 子项目的可配置设置 */
export interface IpSettings {
  collectIntervalMinutes: number
}

/** IP 归属地址信息 */
export interface IpLocation {
  country: string
  region: string
  city: string
  isp: string
}

const COUNTRY_NAMES: Record<string, string> = {
  CN: '中国', HK: '中国香港', TW: '中国台湾', MO: '中国澳门',
  US: '美国', JP: '日本', KR: '韩国', SG: '新加坡', GB: '英国',
  DE: '德国', FR: '法国', CA: '加拿大', AU: '澳大利亚', IN: '印度',
  RU: '俄罗斯', BR: '巴西', NL: '荷兰', IE: '爱尔兰', CH: '瑞士',
}

const REGION_NAMES: Record<string, string> = {
  Guangdong: '广东', Beijing: '北京', Shanghai: '上海', Tianjin: '天津',
  Chongqing: '重庆', Jiangsu: '江苏', Zhejiang: '浙江', Sichuan: '四川',
  Shandong: '山东', Henan: '河南', Hebei: '河北', Hunan: '湖南',
  Hubei: '湖北', Fujian: '福建', Anhui: '安徽', Shaanxi: '陕西',
  Liaoning: '辽宁', Jilin: '吉林', Heilongjiang: '黑龙江',
  Guangxi: '广西', Yunnan: '云南', Guizhou: '贵州', Jiangxi: '江西',
  Shanxi: '山西', Gansu: '甘肃', Hainan: '海南', 'Inner Mongolia': '内蒙古',
  Xinjiang: '新疆', Tibet: '西藏', Ningxia: '宁夏', Qinghai: '青海',
  'Hong Kong': '香港', Macau: '澳门', Taiwan: '台湾',
}

const CITY_NAMES: Record<string, string> = {
  Shenzhen: '深圳', "Bao'an": '宝安', Guangzhou: '广州', Beijing: '北京',
  Shanghai: '上海', Hangzhou: '杭州', Nanjing: '南京', Chengdu: '成都',
  Chongqing: '重庆', Wuhan: '武汉', "Xi'an": '西安', Tianjin: '天津',
  Suzhou: '苏州', Zhengzhou: '郑州', Changsha: '长沙', Qingdao: '青岛',
  Shenyang: '沈阳', Dalian: '大连', Xiamen: '厦门', Foshan: '佛山',
  Dongguan: '东莞', Ningbo: '宁波', Jinan: '济南', Hefei: '合肥',
  Kunming: '昆明', Changchun: '长春', Harbin: '哈尔滨', Shijiazhuang: '石家庄',
  Guiyang: '贵阳', Nanning: '南宁', Lanzhou: '兰州', Haikou: '海口',
}

const ISP_RULES: Array<[RegExp, string]> = [
  [/China Unicom|China Netcom|CNC|CHINA169/i, '中国联通'],
  [/China Telecom|CHINANET/i, '中国电信'],
  [/China Mobile|CMNET/i, '中国移动'],
  [/China Education|CERNET/i, '中国教育网'],
  [/China Railway/i, '中国铁通'],
  [/China Broadnet|China Broadcast/i, '中国广电'],
]

/** 国家/地区代码转中文名，未收录时显示原代码 */
export function countryName(code: string): string {
  return COUNTRY_NAMES[code] ?? code
}

function localizeIsp(value: string): string {
  const clean = value.replace(/^AS\d+\s*/, '')
  for (const [pattern, name] of ISP_RULES) {
    if (pattern.test(clean)) return name
  }
  return clean
}

/** 把地址信息统一转为中文；已是中文的值保持不变 */
export function localizeLocation(location: IpLocation): IpLocation {
  return {
    country: COUNTRY_NAMES[location.country] ?? location.country,
    region: REGION_NAMES[location.region] ?? location.region,
    city: CITY_NAMES[location.city] ?? location.city,
    isp: localizeIsp(location.isp),
  }
}

/** 一条公网 IP 采集记录 */
export interface IpRecord {
  id: number
  ip: string
  recordedAt: string
  location: IpLocation | null
}

/** 某个 IP 的一段连续使用时间；endedAt 为 null 表示仍在使用（至今） */
export interface IpPeriod {
  ip: string
  startedAt: string
  endedAt: string | null
}

/** 一次公网 IP 采集的结果 */
export interface IpCollectResult {
  ok: boolean
  ip?: string
  location?: IpLocation | null
  error?: string
}

/** 公网 IP 查询接口返回的数据 */
export interface IpQueryResult {
  currentIp: string | null
  records: IpRecord[]
  periods: IpPeriod[]
  totalRecords: number
}

/**
 * 按时间顺序把记录合并为各 IP 的连续使用时间段。
 * 只在 IP 变化时落库，所以一段的结束时间取「下一个 IP 首次被观测到的时间」，
 * 最后一段是仍在使用的 IP，其结束时间记为 null，表示“至今”。
 */
export function buildIpPeriods(records: IpRecord[]): IpPeriod[] {
  const sorted = [...records].sort(
    (a, b) => a.recordedAt.localeCompare(b.recordedAt) || a.id - b.id,
  )
  const periods: IpPeriod[] = []
  for (const record of sorted) {
    const last = periods[periods.length - 1]
    if (last && last.ip === record.ip) continue
    // 换 IP 的那一刻即上一段的结束时间，避免只记录变化点时把时长算成 0
    if (last) last.endedAt = record.recordedAt
    periods.push({ ip: record.ip, startedAt: record.recordedAt, endedAt: null })
  }
  return periods
}

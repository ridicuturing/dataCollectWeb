import type { ResourceMaps } from '../../shared/types'
import { log } from './logger'

/** 版本路径随游戏版本变化，可通过环境变量覆盖 */
const RESOURCE_PATH = process.env.ARAMKIT_RESOURCE_PATH ?? '16.22-8a495cc12b20'
const DATA_BASE = `https://data.aramkit.cn/resources/${RESOURCE_PATH}/zh-CN/resources/`
const ASSET_BASE = 'https://data.aramkit.cn/'

type RawResource = Record<string, { name?: string; icon?: string; title?: string }>

type IconMaps = Record<string, { name: string; icon: string; title?: string }>

function toMap(raw: RawResource): IconMaps {
  const map: IconMaps = {}
  for (const [id, value] of Object.entries(raw)) {
    if (value.icon) map[id] = { name: value.name ?? id, icon: ASSET_BASE + value.icon, title: value.title }
  }
  return map
}

let cached: Promise<ResourceMaps> | null = null

async function load(fetchImpl: typeof fetch): Promise<ResourceMaps> {
  const files = ['champions', 'augments', 'items', 'summoner-spells'] as const
  const results = await Promise.all(
    files.map(async (file) => {
      const response = await fetchImpl(`${DATA_BASE}${file}.json`)
      if (!response.ok) throw new Error(`${file}.json HTTP ${response.status}`)
      return toMap((await response.json()) as RawResource)
    }),
  )
  return { champions: results[0], augments: results[1], items: results[2], summoners: results[3] }
}

/** 原站图标资源，失败时返回空映射，不影响页面其他数据 */
export function getResources(fetchImpl: typeof fetch = fetch): Promise<ResourceMaps> {
  if (!cached) {
    cached = load(fetchImpl).catch((error: unknown) => {
      cached = null
      log('warn', '资源加载失败，图标将降级为编号', error)
      return { champions: {}, augments: {}, items: {}, summoners: {} }
    })
  }
  return cached
}

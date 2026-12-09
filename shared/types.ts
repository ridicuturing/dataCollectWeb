/** ARAMKit 隐藏分接口返回结构 */
export interface RatingResponse {
  code: number
  message: string
  data: RatingData | null
}

export interface RatingData {
  gameName: string
  tagLine: string
  platformId: string
  rating: number
  ratingType: number
  marginOfError: number
  remoteLastMatchTime: string
  matches: Match[]
  performanceScore: number
  performanceComment: string[]
}

export interface Match {
  gameCreationTime: string
  /** 0/2/4 胜，1/3/5 负，6 中止 */
  matchResult: number
  championId: number
  durationSeconds: number
  kills: number
  deaths: number
  assists: number
  avgRating: number
  blueAvgRating: number
  redAvgRating: number
  participants: Participant[]
}

export interface Participant {
  gameName: string
  tagLine: string
  championId: number
  teamId: number
  isSelf: boolean
  rating: number
  performanceScore: number
  kills: number
  deaths: number
  assists: number
  goldEarned: number
  totalDamage: number
  totalDamageTaken: number
  killParticipation: number
  item0: number
  item1: number
  item2: number
  item3: number
  item4: number
  item5: number
  augment0: number
  augment1: number
  augment2: number
  augment3: number
  augment4: number
  augment5: number
  spell0: number
  spell1: number
}

/** 隐藏分更新时间的来源：源站结算时间，或本地采集时发现分数变化的时间 */
export type RatingUpdateSource = 'remote' | 'collected'

/** 玩家配置 */
export interface Player {
  id: number
  gameName: string
  tagLine: string
  playerId: string
  enabled: boolean
  createdAt: string
}

export interface TrendPoint {
  collectedAt: string
  rating: number
}

/** 玩家最新隐藏分：只保留查询所需的最小字段 */
export interface RatingSample {
  playerId: string
  rating: number
  collectedAt: string
}

/** 定制隐藏分报表：最新分数、源站隐藏分更新时间与采集时间 */
export interface RatingReport {
  playerId: string
  rating: number
  /** 源站结算对局时间，即隐藏分计算的数据截止时间 */
  remoteLastMatchTime: string
  collectedAt: string
}

/** 从最近一次采集数据派生出的概要统计，不额外请求接口 */
export interface PlayerStats {
  wins: number
  losses: number
  winRate: number
  avgKills: number
  avgDeaths: number
  avgAssists: number
  avgDamage: number
  avgGold: number
  avgMatchRating: number
  topChampions: Array<{ id: number; count: number }>
  topAugments: Array<{ id: number; count: number }>
  recentMatches: Array<{
    result: number
    championId: number
    kills: number
    deaths: number
    assists: number
    performanceScore: number
    durationSeconds: number
    augments: number[]
    items: number[]
    gameCreationTime: string
    /** 全场参与者，用于点击后展开两队详情 */
    participants: Participant[]
    /** 本局平均分与双方平均分，用于展开区的分数明细 */
    avgRating: number
    blueAvgRating: number
    redAvgRating: number
  }>
}

/** 原站资源映射，用于按原站样式展示对局图标 */
export interface ResourceMaps {
  champions: Record<string, { name: string; icon: string; title?: string }>
  augments: Record<string, { name: string; icon: string }>
  items: Record<string, { name: string; icon: string }>
  summoners: Record<string, { name: string; icon: string }>
}

/** 最后一次采集尝试的时间与结果 */
export interface CollectionStatus {
  /** 最后一次尝试时间，用于说明当前成功或失败状态 */
  collectedAt: string
  /** 最后一次采集成功的时间，失败时保留上一次成功时间 */
  lastSuccessAt: string | null
  ok: boolean
  error: string | null
}

export interface PlayerSummary extends Player {
  latestRating: number | null
  latestCollectedAt: string | null
  /** 上一次不同分数的隐藏分，用于与最新分数对比 */
  previousRating: number | null
  /** 最新分数相对上一次不同分数的差异 */
  ratingDelta: number | null
  /** 最后一次采集尝试的时间与结果 */
  lastCollect: CollectionStatus | null
  /** 最新快照对应的源站隐藏分更新时间 */
  latestRemoteLastMatchTime: string | null
  /** 隐藏分的真实更新时间：源站结算时间前进时取源站时间，源站结算时间未变时取检测到分数变化的采集时间 */
  ratingUpdatedAt: string | null
  /** ratingUpdatedAt 的来源，用于在页面上说明该时间的含义 */
  ratingUpdatedFrom: RatingUpdateSource | null
  snapshotCount: number
  /** 最近一场对局时间，用于卡片排序 */
  lastMatchTime: string | null
  platformId: string | null
  performanceScore: number | null
  marginOfError: number | null
  performanceComment: string[]
  /** 最近 20 个不同分数，各取最早采集时间，按时间升序排列，用于卡片趋势图 */
  trend: TrendPoint[]
  /** 由最近一次采集数据计算，未采集到时为 null */
  stats: PlayerStats | null
}

/** 一次采集快照 */
export interface SnapshotRecord {
  id: number
  playerId: string
  collectedAt: string
  rating: number
  ratingType: number
  marginOfError: number
  performanceScore: number
  platformId: string
  remoteLastMatchTime: string
  data: RatingData
}

export interface CollectResult {
  playerId: string
  ok: boolean
  rating?: number
  /** 数据有变化并生成新快照时为 true */
  saved?: boolean
  error?: string
}

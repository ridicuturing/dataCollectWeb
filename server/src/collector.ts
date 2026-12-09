import { parsePlayerId } from '../../shared/player'
import type { CollectResult, RatingData, RatingResponse } from '../../shared/types'
import { recordCollection, saveSnapshot, type DB } from './db'
import { createLoggedFetch } from './http-client'
import { logBusiness } from './logger'
import type { NotificationService } from './notification-service'

export const RATING_API = 'https://api.aramkit.cn/rating'
export const RATING_ORIGIN = 'https://aramkit.cn'

export function buildRatingUrl(gameName: string, tagLine: string, base = RATING_API): string {
  const url = new URL(base)
  url.searchParams.set('gameName', gameName)
  url.searchParams.set('tagLine', tagLine)
  return url.toString()
}

export async function fetchRating(
  gameName: string,
  tagLine: string,
  fetchImpl: typeof fetch = fetch,
): Promise<RatingData> {
  const response = await fetchImpl(buildRatingUrl(gameName, tagLine), {
    headers: {
      Origin: RATING_ORIGIN,
      Referer: `${RATING_ORIGIN}/`,
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36',
      Accept: 'application/json, text/plain, */*',
      'Accept-Language': 'zh-CN,zh;q=0.9',
    },
  })
  if (!response.ok) throw new Error(`请求失败：HTTP ${response.status}`)
  const json = (await response.json()) as RatingResponse
  if (json.code !== 200 || !json.data) throw new Error(json.message || '接口未返回数据')
  return json.data
}

export interface Collector {
  collectOne(playerId: string): Promise<CollectResult>
  collectAll(playerIds: string[]): Promise<CollectResult[]>
}

export function createCollector(
  db: DB,
  fetchImpl: typeof fetch = createLoggedFetch(db, 'aram'),
  notifier?: NotificationService,
): Collector {
  async function collectOne(playerId: string): Promise<CollectResult> {
    const collectedAt = new Date().toISOString()
    try {
      const { gameName, tagLine } = parsePlayerId(playerId)
      const data = await fetchRating(gameName, tagLine, fetchImpl)
      const { saved, ratingChanged, previousRating, ratingDelta } = saveSnapshot(db, playerId, data, collectedAt)
      recordCollection(db, playerId, true, null, collectedAt)
      logBusiness('aram', saved ? `采集成功 ${playerId}，隐藏分 ${data.rating}` : `数据未变化，跳过 ${playerId}`)
      if (ratingChanged) {
        const change = previousRating === null || ratingDelta === null
          ? '首次采集'
          : `${ratingDelta > 0 ? '▲' : '▼'}${Math.abs(ratingDelta)}（上次 ${previousRating}）`
        await notifier?.notify('aram', 'ARAM 隐藏分变化', `${playerId} 最新隐藏分 ${data.rating}，${change}`)
      }
      return { playerId, ok: true, rating: data.rating, saved }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      recordCollection(db, playerId, false, message, collectedAt)
      logBusiness('aram', `采集失败 ${playerId}：${message}`)
      return { playerId, ok: false, error: message }
    }
  }

  async function collectAll(playerIds: string[]): Promise<CollectResult[]> {
    const results: CollectResult[] = []
    for (const playerId of playerIds) results.push(await collectOne(playerId))
    return results
  }

  return { collectOne, collectAll }
}

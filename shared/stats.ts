import { isLoss, isWin } from './player'
import type { Participant, PlayerStats, RatingData } from './types'

function countTop(values: number[]): Array<{ id: number; count: number }> {
  const counts = new Map<number, number>()
  for (const value of values) {
    if (!value) continue
    counts.set(value, (counts.get(value) ?? 0) + 1)
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .slice(0, 3)
    .map(([id, count]) => ({ id, count }))
}

/** 从一次采集结果计算概要统计，不引入新数据源 */
export function computeStats(data: RatingData): PlayerStats {
  const matches = data.matches
  const self = matches
    .map((match) => match.participants.find((participant) => participant.isSelf))
    .filter((participant): participant is Participant => Boolean(participant))
  const avg = (get: (p: Participant) => number) =>
    self.length ? Math.round((self.reduce((sum, p) => sum + get(p), 0) / self.length) * 10) / 10 : 0

  return {
    wins: matches.filter((match) => isWin(match.matchResult)).length,
    losses: matches.filter((match) => isLoss(match.matchResult)).length,
    winRate: matches.length ? Math.round((matches.filter((match) => isWin(match.matchResult)).length / matches.length) * 100) : 0,
    avgKills: avg((p) => p.kills),
    avgDeaths: avg((p) => p.deaths),
    avgAssists: avg((p) => p.assists),
    avgDamage: Math.round(avg((p) => p.totalDamage)),
    avgGold: Math.round(avg((p) => p.goldEarned)),
    avgMatchRating: matches.length
      ? Math.round(matches.reduce((sum, match) => sum + match.avgRating, 0) / matches.length)
      : 0,
    topChampions: countTop(self.map((p) => p.championId)),
    topAugments: countTop(self.flatMap((p) => [p.augment0, p.augment1, p.augment2, p.augment3])),
    // 接口按从旧到新返回，需取最后 5 场并倒序展示
    recentMatches: [...matches].slice(-5).reverse().map((match) => {
      const participant = match.participants.find((p) => p.isSelf)
      return {
        result: match.matchResult,
        championId: participant?.championId ?? 0,
        kills: participant?.kills ?? 0,
        deaths: participant?.deaths ?? 0,
        assists: participant?.assists ?? 0,
        performanceScore: participant?.performanceScore ?? 0,
        durationSeconds: match.durationSeconds,
        augments: participant
          ? [participant.augment0, participant.augment1, participant.augment2, participant.augment3].filter((id) => id > 0)
          : [],
        items: participant
          ? [participant.item0, participant.item1, participant.item2, participant.item3, participant.item4, participant.item5].filter((id) => id > 0)
          : [],
        gameCreationTime: match.gameCreationTime,
        participants: match.participants,
        avgRating: match.avgRating,
        blueAvgRating: match.blueAvgRating,
        redAvgRating: match.redAvgRating,
      }
    }),
  }
}

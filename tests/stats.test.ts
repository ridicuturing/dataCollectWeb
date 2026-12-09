import assert from 'node:assert/strict'
import { it } from 'node:test'
import { computeStats } from '../shared/stats'
import type { Match, Participant, RatingData } from '../shared/types'

function participant(overrides: Partial<Participant> = {}): Participant {
  return {
    gameName: 'p', tagLine: '1', championId: 5, teamId: 100, isSelf: true,
    rating: 1700, performanceScore: 50, kills: 5, deaths: 4, assists: 10,
    goldEarned: 10000, totalDamage: 20000, totalDamageTaken: 10000, killParticipation: 0.5,
    item0: 1, item1: 2, item2: 3, item3: 4, item4: 5, item5: 6,
    augment0: 100, augment1: 200, augment2: 300, augment3: 0, augment4: 0, augment5: 0,
    spell0: 4, spell1: 32,
    ...overrides,
  }
}

function match(result: number, overrides: Partial<Participant> = {}, time = '2026-11-18T00:00:00.000Z'): Match {
  return {
    gameCreationTime: time,
    matchResult: result,
    championId: 5,
    durationSeconds: 900,
    kills: 5, deaths: 4, assists: 10,
    avgRating: 1700, blueAvgRating: 1680, redAvgRating: 1720,
    participants: [participant(overrides), participant({ isSelf: false, gameName: 'other' })],
  }
}

const data: RatingData = {
  gameName: 'p', tagLine: '1', platformId: 'NJ100', rating: 1750, ratingType: 0,
  marginOfError: 50, remoteLastMatchTime: '2026-11-18T00:00:00.000Z',
  matches: [
    match(0, { kills: 5, deaths: 4, assists: 10, championId: 5 }, '2026-11-18T00:00:00.000Z'),
    match(1, { kills: 7, deaths: 6, assists: 20, championId: 37, augment0: 100, totalDamage: 30000 }, '2026-11-19T00:00:00.000Z'),
  ],
  performanceScore: 60, performanceComment: ['表现平稳'],
}

it('从现有数据计算丰富概要，不新增数据源', () => {
  const stats = computeStats(data)
  assert.equal(stats.wins, 1)
  assert.equal(stats.losses, 1)
  assert.equal(stats.winRate, 50)
  assert.deepEqual([stats.avgKills, stats.avgDeaths, stats.avgAssists], [6, 5, 15])
  assert.equal(stats.avgDamage, 25000)
  assert.equal(stats.avgGold, 10000)
  assert.equal(stats.avgMatchRating, 1700)
  assert.deepEqual(stats.topChampions, [{ id: 5, count: 1 }, { id: 37, count: 1 }])
  assert.deepEqual(stats.topAugments[0], { id: 100, count: 2 })
  assert.equal(stats.recentMatches.length, 2)
  assert.equal(stats.recentMatches[0].kills, 7)
  assert.equal(stats.recentMatches[0].durationSeconds, 900)
  assert.equal(stats.recentMatches[0].performanceScore, 50)
  assert.deepEqual(stats.recentMatches[0].augments, [100, 200, 300])
  assert.deepEqual(stats.recentMatches[0].items, [1, 2, 3, 4, 5, 6])
  assert.equal(stats.recentMatches[0].participants.length, 2)
  assert.equal(stats.recentMatches[0].avgRating, 1700)
  assert.equal(stats.recentMatches[0].blueAvgRating, 1680)
  assert.equal(stats.recentMatches[0].redAvgRating, 1720)
})

it('最近对局取最新的 5 场并按从新到旧排列', () => {
  const matches = Array.from({ length: 7 }, (_, index) =>
    match(0, {}, `2026-11-${String(10 + index).padStart(2, '0')}T00:00:00.000Z`),
  )
  const stats = computeStats({ ...data, matches })
  assert.equal(stats.recentMatches.length, 5)
  assert.deepEqual(
    stats.recentMatches.map((match) => match.gameCreationTime),
    [
      '2026-11-16T00:00:00.000Z',
      '2026-11-15T00:00:00.000Z',
      '2026-11-14T00:00:00.000Z',
      '2026-11-13T00:00:00.000Z',
      '2026-11-12T00:00:00.000Z',
    ],
  )
})

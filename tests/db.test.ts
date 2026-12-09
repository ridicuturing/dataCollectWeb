import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { addPlayer, getPlayer, latestSnapshot, listPlayers, listPlayersWithLatest, listSnapshots, openDatabase, recordCollection, removePlayer, renamePlayer, saveSnapshot } from '../server/src/db'
import type { Match, RatingData } from '../shared/types'

const data: RatingData = {
  gameName: '测试玩家',
  tagLine: '12345',
  platformId: 'NJ100',
  rating: 1700,
  ratingType: 0,
  marginOfError: 50,
  remoteLastMatchTime: '2026-11-18T00:00:00.000Z',
  matches: [],
  performanceScore: 60,
  performanceComment: [],
}

describe('数据存储', () => {
  it('新增、列出并删除玩家', () => {
    const db = openDatabase(':memory:')
    const player = addPlayer(db, '测试玩家#12345')
    assert.equal(player.playerId, '测试玩家#12345')
    assert.equal(listPlayers(db).length, 1)
    assert.equal(removePlayer(db, player.id), true)
    assert.equal(listPlayers(db).length, 0)
  })

  it('重复玩家编号报错', () => {
    const db = openDatabase(':memory:')
    addPlayer(db, 'a#1')
    assert.throws(() => addPlayer(db, 'a#1'), /UNIQUE/)
  })

  it('改名后历史快照与趋势迁移到新编号，原有配置保留', () => {
    const db = openDatabase(':memory:')
    const player = addPlayer(db, 'Roxy#59746')
    saveSnapshot(db, 'Roxy#59746', data, '2026-11-18T01:00:00.000Z')
    saveSnapshot(db, 'Roxy#59746', { ...data, rating: 1750 }, '2026-11-18T01:10:00.000Z')
    recordCollection(db, 'Roxy#59746', true, null, '2026-11-18T01:10:00.000Z')
    recordCollection(db, 'Roxy#59746', false, '未找到召唤师', '2026-11-18T01:20:00.000Z')

    const renamed = renamePlayer(db, player.id, 'Zeus#51036')
    assert.equal(renamed?.playerId, 'Zeus#51036')
    assert.equal(renamed?.gameName, 'Zeus')
    assert.equal(renamed?.tagLine, '51036')
    assert.equal(renamed?.enabled, true)
    assert.equal(renamed?.createdAt, player.createdAt)
    assert.equal(listSnapshots(db, 'Zeus#51036').length, 2)
    assert.equal(listSnapshots(db, 'Roxy#59746').length, 0)
    const samples = db.prepare('SELECT player_id, collected_at, rating FROM rating_samples ORDER BY collected_at')
      .all().map((row) => ({ ...row }))
    assert.deepEqual(samples, [
      { player_id: 'Zeus#51036', collected_at: '2026-11-18T01:00:00.000Z', rating: 1700 },
      { player_id: 'Zeus#51036', collected_at: '2026-11-18T01:10:00.000Z', rating: 1750 },
    ])
    const summary = listPlayersWithLatest(db)[0]
    assert.equal(summary.playerId, 'Zeus#51036')
    assert.equal(summary.latestRating, 1750)
    assert.deepEqual(summary.trend.map((point) => point.rating), [1700, 1750])
    assert.deepEqual(summary.lastCollect, {
      collectedAt: '2026-11-18T01:20:00.000Z', lastSuccessAt: '2026-11-18T01:10:00.000Z',
      ok: false, error: '未找到召唤师',
    })
  })

  it('改名目标编号已被占用时报错，不修改原玩家', () => {
    const db = openDatabase(':memory:')
    const source = addPlayer(db, 'a#1')
    addPlayer(db, 'b#2')
    assert.throws(() => renamePlayer(db, source.id, 'b#2'), /玩家已存在/)
    assert.equal(getPlayer(db, source.id)?.playerId, 'a#1')
    assert.equal(listPlayers(db).length, 2)
  })

  it('不存在的玩家改名返回空', () => {
    const db = openDatabase(':memory:')
    assert.equal(renamePlayer(db, 999, 'a#1'), null)
    assert.equal(listPlayers(db).length, 0)
  })

  it('相同数据不重复保存，数据变化才新增快照', () => {
    const db = openDatabase(':memory:')
    addPlayer(db, 'a#1')
    const first = saveSnapshot(db, 'a#1', data, '2026-11-18T01:00:00.000Z')
    assert.equal(first.saved, true)
    assert.equal(first.previousRating, null)
    assert.equal(first.ratingDelta, null)

    const repeated = saveSnapshot(db, 'a#1', data, '2026-11-18T01:10:00.000Z')
    assert.equal(repeated.saved, false)
    assert.equal(repeated.previousRating, 1700)
    assert.equal(repeated.ratingDelta, 0)
    assert.equal(listSnapshots(db, 'a#1').length, 1)
    assert.equal(db.prepare('SELECT count(*) AS n FROM rating_samples').get()?.n, 1)
    assert.equal(listPlayersWithLatest(db)[0].latestRemoteLastMatchTime, data.remoteLastMatchTime)
    // 历史快照缺失更新时间列时，从 payload 回退读取
    db.prepare('UPDATE snapshots SET remote_last_match_time = NULL WHERE player_id = ?').run('a#1')
    assert.equal(listPlayersWithLatest(db)[0].latestRemoteLastMatchTime, data.remoteLastMatchTime)
    // 相同分数只保留最早一次采集，避免趋势图出现重叠点
    assert.deepEqual(listPlayersWithLatest(db)[0].trend, [
      { collectedAt: '2026-11-18T01:00:00.000Z', rating: 1700 },
    ])

    const changed = saveSnapshot(db, 'a#1', { ...data, rating: 1750 }, '2026-11-18T01:20:00.000Z')
    assert.equal(changed.saved, true)
    assert.equal(changed.previousRating, 1700)
    assert.equal(changed.ratingDelta, 50)
    assert.equal(listSnapshots(db, 'a#1').length, 2)
    assert.deepEqual(listPlayersWithLatest(db)[0].trend.map((point) => point.rating), [1700, 1750])
  })

  it('隐藏分更新时间：源站结算时间前进时取源站时间，否则取发现分数变化的采集时间', () => {
    const db = openDatabase(':memory:')
    addPlayer(db, 'a#1')
    // 首次采集：源站结算时间就是数据截止时间
    saveSnapshot(db, 'a#1', data, '2026-11-18T01:00:00.000Z')
    let summary = listPlayersWithLatest(db)[0]
    assert.equal(summary.ratingUpdatedAt, '2026-11-18T00:00:00.000Z')
    assert.equal(summary.ratingUpdatedFrom, 'remote')

    // 分数变化且源站结算时间前进：这次变化由新对局结算而来
    saveSnapshot(db, 'a#1', { ...data, rating: 1750, remoteLastMatchTime: '2026-11-19T00:00:00.000Z' }, '2026-11-19T02:00:00.000Z')
    summary = listPlayersWithLatest(db)[0]
    assert.equal(summary.ratingUpdatedAt, '2026-11-19T00:00:00.000Z')
    assert.equal(summary.ratingUpdatedFrom, 'remote')

    // 源站结算时间没变却掉分：用发现该变化的采集时间
    saveSnapshot(db, 'a#1', { ...data, rating: 1745, remoteLastMatchTime: '2026-11-19T00:00:00.000Z' }, '2026-11-19T03:00:00.000Z')
    summary = listPlayersWithLatest(db)[0]
    assert.equal(summary.ratingUpdatedAt, '2026-11-19T03:00:00.000Z')
    assert.equal(summary.ratingUpdatedFrom, 'collected')

    // 分数没变、只有其他字段变化：更新时间仍是分数实际变化的那次
    saveSnapshot(db, 'a#1', { ...data, rating: 1745, remoteLastMatchTime: '2026-11-19T00:00:00.000Z', performanceScore: 80 }, '2026-11-19T04:00:00.000Z')
    summary = listPlayersWithLatest(db)[0]
    assert.equal(summary.ratingUpdatedAt, '2026-11-19T03:00:00.000Z')
    assert.equal(summary.ratingUpdatedFrom, 'collected')
  })

  it('趋势只取最近 20 个不同分数，每个分数显示最早采集时间', () => {
    const db = openDatabase(':memory:')
    addPlayer(db, 'a#1')
    const stamp = (minute: number) => new Date(Date.UTC(2026, 10, 18, 0, minute)).toISOString()
    for (let i = 0; i < 25; i++) {
      saveSnapshot(db, 'a#1', { ...data, rating: 1700 + i }, stamp(i))
      saveSnapshot(db, 'a#1', { ...data, rating: 1700 + i }, stamp(100 + i))
    }
    const trend = listPlayersWithLatest(db)[0].trend
    assert.deepEqual(trend.map((point) => point.rating), Array.from({ length: 20 }, (_, i) => 1705 + i))
    assert.deepEqual(trend.map((point) => point.collectedAt), Array.from({ length: 20 }, (_, i) => stamp(5 + i)))
  })

  it('玩家按最近对局时间从新到旧排序，无数据者排最后', () => {
    const db = openDatabase(':memory:')
    addPlayer(db, 'old#1')
    addPlayer(db, 'new#2')
    addPlayer(db, 'none#3')
    const matchAt = (time: string): Match => ({
      gameCreationTime: time, matchResult: 0, championId: 1, durationSeconds: 600,
      kills: 1, deaths: 1, assists: 1, avgRating: 1700, blueAvgRating: 1700, redAvgRating: 1700,
      participants: [],
    })
    saveSnapshot(db, 'old#1', { ...data, matches: [matchAt('2026-11-18T00:00:00.000Z')] })
    saveSnapshot(db, 'new#2', { ...data, matches: [matchAt('2026-11-19T00:00:00.000Z')] })

    const players = listPlayersWithLatest(db)
    assert.deepEqual(players.map((player) => player.playerId), ['new#2', 'old#1', 'none#3'])
    assert.equal(players[0].lastMatchTime, '2026-11-19T00:00:00.000Z')
  })

  it('保存并读取采集快照', () => {
    const db = openDatabase(':memory:')
    addPlayer(db, 'a#1')
    saveSnapshot(db, 'a#1', data, '2026-11-18T01:00:00.000Z')
    saveSnapshot(db, 'a#1', { ...data, rating: 1750 }, '2026-11-19T01:00:00.000Z')

    const snapshots = listSnapshots(db, 'a#1')
    assert.equal(snapshots.length, 2)
    assert.equal(snapshots[0].rating, 1750)
    assert.equal(snapshots[0].data.gameName, '测试玩家')
    assert.equal(latestSnapshot(db, 'a#1')?.rating, 1750)

    const summary = listPlayersWithLatest(db)[0]
    assert.equal(summary.latestRating, 1750)
    assert.equal(summary.snapshotCount, 2)
    assert.deepEqual(summary.trend.map((point) => point.rating), [1700, 1750])
    assert.equal(summary.platformId, 'NJ100')
    assert.equal(summary.performanceScore, 60)
    assert.deepEqual(summary.performanceComment, [])
    assert.ok(summary.stats)
    assert.equal(summary.stats.winRate, 0)
    assert.deepEqual(summary.stats.recentMatches, [])
  })

  it('列表返回与上次分数的差异及最后采集状态', () => {
    const db = openDatabase(':memory:')
    addPlayer(db, 'a#1')
    saveSnapshot(db, 'a#1', data, '2026-11-18T01:00:00.000Z')
    recordCollection(db, 'a#1', true, null, '2026-11-18T01:00:00.000Z')
    let summary = listPlayersWithLatest(db)[0]
    assert.equal(summary.previousRating, null)
    assert.equal(summary.ratingDelta, null)
    assert.deepEqual(summary.lastCollect, {
      collectedAt: '2026-11-18T01:00:00.000Z', lastSuccessAt: '2026-11-18T01:00:00.000Z',
      ok: true, error: null,
    })

    saveSnapshot(db, 'a#1', { ...data, rating: 1750 }, '2026-11-18T01:10:00.000Z')
    recordCollection(db, 'a#1', false, '未找到召唤师', '2026-11-18T01:10:00.000Z')
    summary = listPlayersWithLatest(db)[0]
    assert.equal(summary.previousRating, 1700)
    assert.equal(summary.ratingDelta, 50)
    assert.deepEqual(summary.lastCollect, {
      collectedAt: '2026-11-18T01:10:00.000Z', lastSuccessAt: '2026-11-18T01:00:00.000Z',
      ok: false, error: '未找到召唤师',
    })
  })

  it('差异分与上一次不同分数比较，不受重复采样影响', () => {
    const db = openDatabase(':memory:')
    addPlayer(db, 'a#1')
    saveSnapshot(db, 'a#1', { ...data, rating: 1700 }, '2026-11-18T01:00:00.000Z')
    saveSnapshot(db, 'a#1', { ...data, rating: 1750 }, '2026-11-18T01:10:00.000Z')
    saveSnapshot(db, 'a#1', { ...data, rating: 1750 }, '2026-11-18T01:20:00.000Z')

    const summary = listPlayersWithLatest(db)[0]
    assert.equal(summary.latestRating, 1750)
    assert.equal(summary.previousRating, 1700)
    assert.equal(summary.ratingDelta, 50)
  })

  it('已有数据库补齐采集状态字段并回填最后成功采集时间', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dataCollect-db-'))
    const file = join(dir, 'old.db')
    const raw = new DatabaseSync(file)
    raw.exec(`
      CREATE TABLE players (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        game_name TEXT NOT NULL,
        tag_line TEXT NOT NULL,
        player_id TEXT NOT NULL UNIQUE,
        enabled INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL
      );
      CREATE TABLE rating_samples (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        player_id TEXT NOT NULL,
        collected_at TEXT NOT NULL,
        rating INTEGER NOT NULL
      );
      INSERT INTO players (game_name, tag_line, player_id, enabled, created_at)
        VALUES ('a', '1', 'a#1', 1, '2026-11-18T00:00:00.000Z');
      INSERT INTO rating_samples (player_id, collected_at, rating)
        VALUES ('a#1', '2026-11-18T01:00:00.000Z', 1700);
    `)
    raw.close()
    let db: ReturnType<typeof openDatabase> | null = null
    try {
      db = openDatabase(file)
      recordCollection(db, 'a#1', false, '未找到召唤师', '2026-11-18T01:10:00.000Z')
      assert.deepEqual(listPlayersWithLatest(db)[0].lastCollect, {
        collectedAt: '2026-11-18T01:10:00.000Z', lastSuccessAt: '2026-11-18T01:00:00.000Z',
        ok: false, error: '未找到召唤师',
      })
    } finally {
      db?.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('对局只存最新一份，历史快照不重复整包对局', () => {
    const db = openDatabase(':memory:')
    addPlayer(db, 'a#1')
    const match = {
      gameCreationTime: '2026-11-18T02:00:00.000Z', matchResult: 0, championId: 1,
      durationSeconds: 600, kills: 2, deaths: 1, assists: 3, avgRating: 1700,
      blueAvgRating: 1700, redAvgRating: 1700, participants: [],
    }
    saveSnapshot(db, 'a#1', { ...data, matches: [match] })
    saveSnapshot(db, 'a#1', { ...data, rating: 1750, matches: [match] })

    const snapshots = listSnapshots(db, 'a#1')
    assert.equal(snapshots.length, 2)
    assert.deepEqual(snapshots[0].data.matches, [])
    const summary = listPlayersWithLatest(db)[0]
    assert.equal(summary.latestRating, 1750)
    assert.equal(summary.stats?.wins, 1)
    assert.equal(summary.stats?.recentMatches.length, 1)
  })
})

import { DatabaseSync } from 'node:sqlite'
import { parsePlayerId } from '../../shared/player'
import { computeStats } from '../../shared/stats'
import type { Player, PlayerSummary, RatingData, RatingReport, RatingSample, RatingUpdateSource, SnapshotRecord, TrendPoint } from '../../shared/types'

export type DB = DatabaseSync

type Row = Record<string, unknown>

export function openDatabase(file: string): DB {
  const db = new DatabaseSync(file)
  db.exec(`
    CREATE TABLE IF NOT EXISTS players (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      game_name TEXT NOT NULL,
      tag_line TEXT NOT NULL,
      player_id TEXT NOT NULL UNIQUE,
      enabled INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      last_collect_at TEXT,
      last_collect_ok INTEGER,
      last_collect_error TEXT,
      last_success_at TEXT
    );
    CREATE TABLE IF NOT EXISTS player_matches (
      player_id TEXT PRIMARY KEY,
      payload TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      player_id TEXT NOT NULL,
      collected_at TEXT NOT NULL,
      rating INTEGER,
      rating_type INTEGER,
      margin_of_error INTEGER,
      performance_score INTEGER,
      platform_id TEXT,
      remote_last_match_time TEXT,
      payload TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_snapshots_player
      ON snapshots(player_id, collected_at DESC);
    CREATE TABLE IF NOT EXISTS rating_samples (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      player_id TEXT NOT NULL,
      collected_at TEXT NOT NULL,
      rating INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_samples_player
      ON rating_samples(player_id, collected_at DESC);
    CREATE TABLE IF NOT EXISTS ip_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ip TEXT NOT NULL,
      recorded_at TEXT NOT NULL,
      country TEXT,
      region TEXT,
      city TEXT,
      isp TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_ip_records_time ON ip_records(recorded_at, id);
    CREATE TABLE IF NOT EXISTS ip_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS http_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project TEXT NOT NULL,
      method TEXT NOT NULL,
      url TEXT NOT NULL,
      request_headers TEXT,
      request_body TEXT,
      status_code INTEGER,
      response_headers TEXT,
      response_body TEXT,
      response_body_bytes INTEGER NOT NULL DEFAULT 0,
      response_body_hash TEXT,
      duration_ms INTEGER NOT NULL DEFAULT 0,
      error TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_http_logs_time ON http_logs(created_at DESC);
    CREATE TABLE IF NOT EXISTS logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project TEXT NOT NULL,
      category TEXT NOT NULL,
      level TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_logs_time ON logs(created_at DESC);
    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      sent INTEGER NOT NULL DEFAULT 0,
      error TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_notifications_time ON notifications(created_at DESC);
    CREATE TABLE IF NOT EXISTS notification_settings (
      project TEXT PRIMARY KEY,
      enabled INTEGER NOT NULL DEFAULT 1
    );
  `)

  // 已有玩家的对局数据从最新快照迁移到独立表，历史快照不再重复保存
  const playersWithoutMatches = db.prepare(`
    SELECT p.player_id FROM players p
    LEFT JOIN player_matches m ON m.player_id = p.player_id
    WHERE m.player_id IS NULL
  `).all() as Array<{ player_id: string }>
  for (const { player_id } of playersWithoutMatches) {
    const row = db.prepare(`
      SELECT payload FROM snapshots WHERE player_id = ?
      ORDER BY collected_at DESC, id DESC LIMIT 1
    `).get(player_id) as Row | undefined
    if (!row) continue
    const parsed = JSON.parse(String(row.payload)) as Partial<RatingData>
    db.prepare('INSERT INTO player_matches (player_id, payload) VALUES (?, ?)')
      .run(player_id, JSON.stringify(parsed.matches ?? []))
  }

  // 已有数据库的 http_logs 补齐响应摘要字段
  const httpColumns = new Set(
    (db.prepare('PRAGMA table_info(http_logs)').all() as Array<{ name: string }>).map((column) => column.name),
  )
  for (const [column, declaration] of [
    ['response_body_bytes', 'INTEGER NOT NULL DEFAULT 0'],
    ['response_body_hash', 'TEXT'],
  ]) {
    if (!httpColumns.has(column)) db.exec(`ALTER TABLE http_logs ADD COLUMN ${column} ${declaration}`)
  }

  // 已有数据库的 ip_records 补齐地址字段
  const ipColumns = new Set(
    (db.prepare('PRAGMA table_info(ip_records)').all() as Array<{ name: string }>).map((column) => column.name),
  )
  for (const column of ['country', 'region', 'city', 'isp']) {
    if (!ipColumns.has(column)) db.exec(`ALTER TABLE ip_records ADD COLUMN ${column} TEXT`)
  }

  // 已有数据库的 players 补齐采集状态字段
  const playerColumns = new Set(
    (db.prepare('PRAGMA table_info(players)').all() as Array<{ name: string }>).map((column) => column.name),
  )
  for (const [column, type] of [
    ['last_collect_at', 'TEXT'],
    ['last_collect_ok', 'INTEGER'],
    ['last_collect_error', 'TEXT'],
    ['last_success_at', 'TEXT'],
  ]) {
    if (!playerColumns.has(column)) db.exec(`ALTER TABLE players ADD COLUMN ${column} ${type}`)
  }

  // 已有数据库回填历史采样点，保证趋势不丢失
  const existing = db.prepare('SELECT COUNT(*) AS count FROM rating_samples').get() as Row
  if (Number(existing.count) === 0) {
    db.exec(`
      INSERT INTO rating_samples (player_id, collected_at, rating)
      SELECT player_id, collected_at, rating FROM snapshots ORDER BY collected_at, id
    `)
  }

  // 已有数据库用历史采样回填最后一次成功采集时间
  db.exec(`
    UPDATE players SET last_success_at = (
      SELECT MAX(collected_at) FROM rating_samples WHERE player_id = players.player_id
    ) WHERE last_success_at IS NULL
  `)
  return db
}

function mapPlayer(row: Row): Player {
  return {
    id: Number(row.id),
    gameName: String(row.game_name),
    tagLine: String(row.tag_line),
    playerId: String(row.player_id),
    enabled: Boolean(row.enabled),
    createdAt: String(row.created_at),
  }
}

export function getPlayer(db: DB, id: number): Player | null {
  const row = db.prepare('SELECT * FROM players WHERE id = ?').get(id) as Row | undefined
  return row ? mapPlayer(row) : null
}

export function addPlayer(db: DB, playerId: string): Player {
  const { gameName, tagLine } = parsePlayerId(playerId)
  db.prepare('INSERT INTO players (game_name, tag_line, player_id, created_at) VALUES (?, ?, ?, ?)')
    .run(gameName, tagLine, playerId, new Date().toISOString())
  const row = db.prepare('SELECT * FROM players WHERE player_id = ?').get(playerId) as Row
  return mapPlayer(row)
}

/** 玩家改名：历史采样与快照一并迁移到新编号，保留趋势与统计 */
export function renamePlayer(db: DB, id: number, newPlayerId: string): Player | null {
  const player = getPlayer(db, id)
  if (!player) return null
  if (player.playerId === newPlayerId) return player
  if (db.prepare('SELECT id FROM players WHERE player_id = ?').get(newPlayerId)) {
    throw new Error('玩家已存在')
  }

  const { gameName, tagLine } = parsePlayerId(newPlayerId)
  db.exec('BEGIN')
  try {
    db.prepare('UPDATE players SET game_name = ?, tag_line = ?, player_id = ? WHERE id = ?')
      .run(gameName, tagLine, newPlayerId, id)
    for (const table of ['snapshots', 'rating_samples', 'player_matches']) {
      db.prepare(`UPDATE ${table} SET player_id = ? WHERE player_id = ?`).run(newPlayerId, player.playerId)
    }
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
  return getPlayer(db, id)!
}

export function listPlayers(db: DB): Player[] {
  const rows = db.prepare('SELECT * FROM players ORDER BY id').all() as Row[]
  return rows.map(mapPlayer)
}

/** 快照行的源站结算时间：列缺失时回退到 payload，兼容历史数据 */
function rowRemoteLastMatchTime(row: Row): string | null {
  const stored = row.remote_last_match_time == null ? '' : String(row.remote_last_match_time)
  if (stored) return stored
  try {
    const parsed = JSON.parse(String(row.payload)) as Partial<RatingData>
    return parsed.remoteLastMatchTime ?? null
  } catch {
    return null
  }
}

export interface RatingUpdate {
  /** 隐藏分的真实更新时间，没有快照时为 null */
  at: string | null
  from: RatingUpdateSource | null
}

/**
 * 隐藏分的真实更新时间：以当前分数最早出现的那次快照为准。
 * 源站结算时间相比上一个分数前进了，说明这次变化由新对局结算而来，取源站结算时间；
 * 源站结算时间没变却出现分数变化，说明是本平台采集时发现的，取该次采集时间。
 * 中间分数没变、只有其他字段变化的快照不参与计算。
 */
export function resolveRatingUpdate(db: DB, playerId: string, latestRating: number | null): RatingUpdate {
  const recent = db.prepare(`
    SELECT collected_at, rating, remote_last_match_time, payload FROM snapshots
    WHERE player_id = ? ORDER BY collected_at DESC, id DESC LIMIT 20
  `).all(playerId) as Row[]
  if (recent.length === 0) return { at: null, from: null }

  let index = 0
  while (index + 1 < recent.length && Number(recent[index + 1].rating) === latestRating) index++
  const appeared = recent[index]
  const appearedAt = String(appeared.collected_at)
  const appearedRemote = rowRemoteLastMatchTime(appeared)
  const previous = recent[index + 1]
  // 没有更早的分数：首次采集，源站结算时间就是隐藏分数据的截止时间
  if (!previous) {
    return appearedRemote ? { at: appearedRemote, from: 'remote' } : { at: appearedAt, from: 'collected' }
  }
  const previousRemote = rowRemoteLastMatchTime(previous)
  if (appearedRemote && previousRemote && appearedRemote !== previousRemote) {
    return { at: appearedRemote, from: 'remote' }
  }
  return { at: appearedAt, from: 'collected' }
}

export function listPlayersWithLatest(db: DB): PlayerSummary[] {
  const rows = db.prepare(`
    WITH latest_samples AS (
      SELECT player_id, rating,
        ROW_NUMBER() OVER (PARTITION BY player_id ORDER BY collected_at DESC, id DESC) AS rn
      FROM rating_samples
    )
    SELECT p.*,
      (SELECT s.rating FROM rating_samples s
        WHERE s.player_id = p.player_id
          AND s.rating <> (SELECT rating FROM latest_samples WHERE player_id = p.player_id AND rn = 1)
        ORDER BY s.collected_at DESC, s.id DESC LIMIT 1) AS previous_rating,
      (SELECT rating FROM snapshots s WHERE s.player_id = p.player_id
        ORDER BY s.collected_at DESC, s.id DESC LIMIT 1) AS latest_rating,
      (SELECT collected_at FROM snapshots s WHERE s.player_id = p.player_id
        ORDER BY s.collected_at DESC, s.id DESC LIMIT 1) AS latest_collected_at,
      (SELECT remote_last_match_time FROM snapshots s WHERE s.player_id = p.player_id
        ORDER BY s.collected_at DESC, s.id DESC LIMIT 1) AS latest_remote_last_match_time,
      (SELECT payload FROM snapshots s WHERE s.player_id = p.player_id
        ORDER BY s.collected_at DESC, s.id DESC LIMIT 1) AS latest_payload,
      (SELECT payload FROM player_matches m WHERE m.player_id = p.player_id) AS latest_matches,
      (SELECT COUNT(*) FROM snapshots s WHERE s.player_id = p.player_id) AS snapshot_count
    FROM players p ORDER BY p.id
  `).all() as Row[]

  // 取最近 20 个不同分数，每个分数显示其在全部历史中的最早采集时间
  const trendRows = db.prepare(`
    WITH latest_per_rating AS (
      SELECT player_id, rating, MAX(collected_at) AS last_at
      FROM rating_samples
      GROUP BY player_id, rating
    ),
    recent AS (
      SELECT player_id, rating,
        ROW_NUMBER() OVER (PARTITION BY player_id ORDER BY last_at DESC, rating) AS rn
      FROM latest_per_rating
    )
    SELECT s.player_id, s.rating, MIN(s.collected_at) AS first_at
    FROM rating_samples s
    JOIN recent r ON r.player_id = s.player_id AND r.rating = s.rating
    WHERE r.rn <= 20
    GROUP BY s.player_id, s.rating
    ORDER BY s.player_id, first_at
  `).all() as Row[]
  const trends = new Map<string, TrendPoint[]>()
  for (const row of trendRows) {
    const id = String(row.player_id)
    const points = trends.get(id) ?? []
    points.push({ collectedAt: String(row.first_at), rating: Number(row.rating) })
    trends.set(id, points)
  }

  return rows.map((row) => {
    const data = row.latest_payload == null ? null : (JSON.parse(String(row.latest_payload)) as RatingData)
    if (data) {
      data.matches = row.latest_matches == null
        ? []
        : JSON.parse(String(row.latest_matches)) as RatingData['matches']
    }
    const rawRemoteTime = row.latest_remote_last_match_time == null ? '' : String(row.latest_remote_last_match_time)
    const remoteLastMatchTime = rawRemoteTime || data?.remoteLastMatchTime || null
    const lastMatchTime = data?.matches.length
      ? data.matches.reduce((latest, match) => (match.gameCreationTime > latest ? match.gameCreationTime : latest), data.matches[0].gameCreationTime)
      : null
    const latestRating = row.latest_rating == null ? null : Number(row.latest_rating)
    const previousRating = row.previous_rating == null ? null : Number(row.previous_rating)
    const latestCollectedAt = row.latest_collected_at == null ? null : String(row.latest_collected_at)
    const ratingUpdate = resolveRatingUpdate(db, String(row.player_id), latestRating)
    return {
      ...mapPlayer(row),
      latestRating,
      latestCollectedAt,
      previousRating,
      ratingDelta: latestRating === null || previousRating === null ? null : latestRating - previousRating,
      lastCollect: row.last_collect_at == null ? null : {
        collectedAt: String(row.last_collect_at),
        lastSuccessAt: row.last_success_at == null ? null : String(row.last_success_at),
        ok: Boolean(row.last_collect_ok),
        error: row.last_collect_error == null ? null : String(row.last_collect_error),
      },
      latestRemoteLastMatchTime: remoteLastMatchTime,
      ratingUpdatedAt: ratingUpdate.at,
      ratingUpdatedFrom: ratingUpdate.from,
      snapshotCount: Number(row.snapshot_count),
      lastMatchTime,
      platformId: data?.platformId ?? null,
      performanceScore: data?.performanceScore ?? null,
      marginOfError: data?.marginOfError ?? null,
      performanceComment: data?.performanceComment ?? [],
      trend: trends.get(String(row.player_id)) ?? [],
      stats: data ? computeStats(data) : null,
    }
  }).sort((a, b) => {
    // 最近有对局的玩家排前面；都没数据时保持添加顺序
    if (!a.lastMatchTime && !b.lastMatchTime) return a.id - b.id
    if (!a.lastMatchTime) return 1
    if (!b.lastMatchTime) return -1
    return b.lastMatchTime.localeCompare(a.lastMatchTime)
  })
}

export function removePlayer(db: DB, id: number): boolean {
  const playerIds = 'SELECT player_id FROM players WHERE id = ?'
  db.prepare(`DELETE FROM snapshots WHERE player_id IN (${playerIds})`).run(id)
  db.prepare(`DELETE FROM rating_samples WHERE player_id IN (${playerIds})`).run(id)
  db.prepare(`DELETE FROM player_matches WHERE player_id IN (${playerIds})`).run(id)
  return db.prepare('DELETE FROM players WHERE id = ?').run(id).changes > 0
}

export function setPlayerEnabled(db: DB, id: number, enabled: boolean): boolean {
  return db.prepare('UPDATE players SET enabled = ? WHERE id = ?').run(enabled ? 1 : 0, id).changes > 0
}

/** 记录最后一次采集尝试的时间与结果；失败时保留上一次成功时间，用于定位改名等问题 */
export function recordCollection(
  db: DB,
  playerId: string,
  ok: boolean,
  error: string | null = null,
  collectedAt = new Date().toISOString(),
): void {
  db.prepare(`
    UPDATE players SET last_collect_at = ?, last_collect_ok = ?, last_collect_error = ?,
      last_success_at = COALESCE(?, last_success_at)
    WHERE player_id = ?
  `).run(collectedAt, ok ? 1 : 0, error, ok ? collectedAt : null, playerId)
}

export interface SaveSnapshotResult {
  saved: boolean
  id?: number
  /** 隐藏分数值相比上一次采集是否变化（首次采集视为变化） */
  ratingChanged: boolean
  /** 上一次采样的隐藏分，首次采集为 null */
  previousRating: number | null
  /** 最新分数相对上一次采样的差异，首次采集为 null */
  ratingDelta: number | null
}

/** 数据变化时才记录采样点与快照；完全相同的数据直接跳过，不重复落库 */
export function saveSnapshot(
  db: DB,
  playerId: string,
  data: RatingData,
  collectedAt = new Date().toISOString(),
): SaveSnapshotResult {
  const previous = db.prepare(`
    SELECT rating FROM rating_samples WHERE player_id = ?
    ORDER BY collected_at DESC, id DESC LIMIT 1
  `).get(playerId) as Row | undefined
  const previousRating = previous ? Number(previous.rating) : null
  const ratingDelta = previousRating === null ? null : data.rating - previousRating
  const ratingChanged = previousRating === null || previousRating !== data.rating

  const matchesPayload = JSON.stringify(data.matches ?? [])
  // 对局单独按玩家保存最新一份，历史快照不再重复整包对局
  const payload = JSON.stringify({ ...data, matches: [] })

  const storedMatches = db.prepare('SELECT payload FROM player_matches WHERE player_id = ?')
    .get(playerId) as Row | undefined
  if (!storedMatches || String(storedMatches.payload) !== matchesPayload) {
    db.prepare(`
      INSERT INTO player_matches (player_id, payload) VALUES (?, ?)
      ON CONFLICT(player_id) DO UPDATE SET payload = excluded.payload
    `).run(playerId, matchesPayload)
  }

  const last = db.prepare(`
    SELECT payload FROM snapshots WHERE player_id = ?
    ORDER BY collected_at DESC, id DESC LIMIT 1
  `).get(playerId) as Row | undefined
  if (last && String(last.payload) === payload) {
    return { saved: false, ratingChanged, previousRating, ratingDelta }
  }

  // 数据未变化时不写任何采样点，避免重复数据落库
  db.prepare('INSERT INTO rating_samples (player_id, collected_at, rating) VALUES (?, ?, ?)')
    .run(playerId, collectedAt, data.rating)

  const result = db.prepare(`
    INSERT INTO snapshots (player_id, collected_at, rating, rating_type, margin_of_error,
      performance_score, platform_id, remote_last_match_time, payload)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    playerId,
    collectedAt,
    data.rating,
    data.ratingType,
    data.marginOfError,
    data.performanceScore,
    data.platformId,
    data.remoteLastMatchTime,
    payload,
  )
  return { saved: true, id: Number(result.lastInsertRowid), ratingChanged, previousRating, ratingDelta }
}

function mapSnapshot(row: Row): SnapshotRecord {
  return {
    id: Number(row.id),
    playerId: String(row.player_id),
    collectedAt: String(row.collected_at),
    rating: Number(row.rating),
    ratingType: Number(row.rating_type),
    marginOfError: Number(row.margin_of_error),
    performanceScore: Number(row.performance_score),
    platformId: String(row.platform_id),
    remoteLastMatchTime: String(row.remote_last_match_time),
    data: (() => {
      const parsed = JSON.parse(String(row.payload)) as RatingData
      return { ...parsed, matches: parsed.matches ?? [] }
    })(),
  }
}

export function listSnapshots(db: DB, playerId: string, limit = 20): SnapshotRecord[] {
  const rows = db.prepare(`
    SELECT * FROM snapshots WHERE player_id = ?
    ORDER BY collected_at DESC, id DESC LIMIT ?
  `).all(playerId, limit) as Row[]
  return rows.map(mapSnapshot)
}

export function latestSnapshot(db: DB, playerId: string): SnapshotRecord | null {
  const row = db.prepare(`
    SELECT * FROM snapshots WHERE player_id = ?
    ORDER BY collected_at DESC, id DESC LIMIT 1
  `).get(playerId) as Row | undefined
  return row ? mapSnapshot(row) : null
}

/** 每个玩家的最新隐藏分：只取三个字段，每玩家一条 */
export function listLatestRatings(db: DB): RatingSample[] {
  const rows = db.prepare(`
    SELECT player_id, rating, collected_at FROM (
      SELECT player_id, rating, collected_at,
        ROW_NUMBER() OVER (PARTITION BY player_id ORDER BY collected_at DESC, id DESC) AS rn
      FROM rating_samples
    ) WHERE rn = 1 ORDER BY player_id
  `).all() as Row[]
  return rows.map((row) => ({
    playerId: String(row.player_id),
    rating: Number(row.rating),
    collectedAt: String(row.collected_at),
  }))
}

/** 每个玩家的最新分数、源站隐藏分更新时间与采集时间，源站时间取最新一次采集的快照 */
export function listLatestRatingReports(db: DB): RatingReport[] {
  const rows = db.prepare(`
    SELECT r.player_id, r.rating, r.collected_at, s.remote_last_match_time
    FROM (
      SELECT player_id, rating, collected_at,
        ROW_NUMBER() OVER (PARTITION BY player_id ORDER BY collected_at DESC, id DESC) AS rn
      FROM rating_samples
    ) r
    LEFT JOIN snapshots s ON s.id = (
      SELECT id FROM snapshots WHERE player_id = r.player_id
      ORDER BY collected_at DESC, id DESC LIMIT 1
    )
    WHERE r.rn = 1 ORDER BY r.player_id
  `).all() as Row[]
  return rows.map((row) => ({
    playerId: String(row.player_id),
    rating: Number(row.rating),
    remoteLastMatchTime: String(row.remote_last_match_time ?? ''),
    collectedAt: String(row.collected_at),
  }))
}

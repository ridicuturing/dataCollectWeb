import { buildIpPeriods, localizeLocation } from '../../shared/ip'
import type { IpLocation, IpPeriod, IpQueryResult, IpRecord } from '../../shared/ip'
import { IP_COLLECT_INTERVAL_MINUTES } from './config'
import type { DB } from './db'

type Row = Record<string, unknown>

const INTERVAL_KEY = 'collect_interval_minutes'

function mapLocation(row: Row): IpLocation | null {
  if (!row.country && !row.region && !row.city && !row.isp) return null
  return {
    country: String(row.country ?? ''),
    region: String(row.region ?? ''),
    city: String(row.city ?? ''),
    isp: String(row.isp ?? ''),
  }
}

function mapRecord(row: Row): IpRecord {
  return {
    id: Number(row.id),
    ip: String(row.ip),
    recordedAt: String(row.recorded_at),
    location: mapLocation(row),
  }
}

/** 保存一条 IP 变化记录；相同 IP 不重复落库，时段由变化点合并 */
export function saveIpRecord(
  db: DB,
  ip: string,
  recordedAt = new Date().toISOString(),
  location: IpLocation | null = null,
): IpRecord {
  const result = db.prepare(`
    INSERT INTO ip_records (ip, recorded_at, country, region, city, isp)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    ip, recordedAt,
    location?.country ?? null,
    location?.region ?? null,
    location?.city ?? null,
    location?.isp ?? null,
  )
  return { id: Number(result.lastInsertRowid), ip, recordedAt, location }
}

/** 为同一 IP 的历史记录补齐地址信息，避免历史空着 */
export function fillLocationForIp(db: DB, ip: string, location: IpLocation): void {
  db.prepare(`
    UPDATE ip_records SET country = ?, region = ?, city = ?, isp = ?
    WHERE ip = ? AND country IS NULL
  `).run(location.country, location.region, location.city, location.isp, ip)
}

export function listIpRecords(db: DB): IpRecord[] {
  const rows = db.prepare('SELECT * FROM ip_records ORDER BY recorded_at, id').all() as Row[]
  return rows.map(mapRecord)
}

export function queryIpData(db: DB): IpQueryResult {
  const records = listIpRecords(db)
  const current = records.length > 0 ? records[records.length - 1] : null
  return {
    currentIp: current?.ip ?? null,
    records,
    periods: buildIpPeriods(records),
    totalRecords: records.length,
  }
}

/**
 * 时段由数据库聚合全部历史得出，只返回各段起止时间，不把全量记录读到应用层。
 * 只在 IP 变化时落库，因此一段的结束时间取下一段的开始时间；最后一段结束时间为 null。
 */
export function queryIpPeriods(db: DB): IpPeriod[] {
  const rows = db.prepare(`
    WITH ordered AS (
      SELECT id, ip, recorded_at,
        LAG(ip) OVER (ORDER BY recorded_at, id) AS prev_ip
      FROM ip_records
    ),
    islands AS (
      SELECT ip, recorded_at,
        SUM(CASE WHEN prev_ip IS NULL OR prev_ip <> ip THEN 1 ELSE 0 END)
          OVER (ORDER BY recorded_at, id) AS grp
      FROM ordered
    ),
    grouped AS (
      SELECT ip, MIN(recorded_at) AS started_at
      FROM islands
      GROUP BY grp, ip
    )
    SELECT ip, started_at,
      LEAD(started_at) OVER (ORDER BY started_at) AS ended_at
    FROM grouped
    ORDER BY started_at
  `).all() as Row[]
  return rows.map((row) => ({
    ip: String(row.ip),
    startedAt: String(row.started_at),
    endedAt: row.ended_at == null ? null : String(row.ended_at),
  }))
}

/** 限量查询：records 只取最近 limit 条，当前 IP、总数与时段各自独立查询，避免一次读取全量记录 */
export function queryIpPage(db: DB, limit: number): IpQueryResult {
  const totalRecords = (db.prepare('SELECT COUNT(*) AS count FROM ip_records').get() as { count: number }).count
  const current = db.prepare('SELECT ip FROM ip_records ORDER BY recorded_at DESC, id DESC LIMIT 1').get() as Row | undefined
  const rows = db.prepare(`
    SELECT * FROM (
      SELECT * FROM ip_records ORDER BY recorded_at DESC, id DESC LIMIT ?
    ) ORDER BY recorded_at, id
  `).all(limit) as Row[]
  return {
    currentIp: current ? String(current.ip) : null,
    records: rows.map(mapRecord),
    periods: queryIpPeriods(db),
    totalRecords,
  }
}

/** 启动时把已有记录的地址转为中文，返回更新的 IP 数 */
export function localizeIpRecords(db: DB): number {
  const rows = db.prepare('SELECT DISTINCT ip, country, region, city, isp FROM ip_records').all() as Row[]
  let updated = 0
  for (const row of rows) {
    const original = mapLocation(row)
    if (!original) continue
    const localized = localizeLocation(original)
    if (original.country === localized.country && original.region === localized.region
      && original.city === localized.city && original.isp === localized.isp) continue
    db.prepare('UPDATE ip_records SET country = ?, region = ?, city = ?, isp = ? WHERE ip = ?')
      .run(localized.country, localized.region, localized.city, localized.isp, String(row.ip))
    updated++
  }
  return updated
}

/** 采集间隔：数据库未设置时回退到环境变量默认值 */
export function getIpInterval(db: DB): number {
  const row = db.prepare('SELECT value FROM ip_settings WHERE key = ?').get(INTERVAL_KEY) as Row | undefined
  return row ? Number(row.value) : IP_COLLECT_INTERVAL_MINUTES
}

/** 持久化采集间隔，返回保存后的值 */
export function setIpInterval(db: DB, minutes: number): number {
  db.prepare(`
    INSERT INTO ip_settings (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(INTERVAL_KEY, String(minutes))
  return minutes
}

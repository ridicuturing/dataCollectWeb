import { readFileSync } from 'node:fs'
import { Client } from 'pg'
import type { DB } from '../db'

interface TableSpec {
  name: string
  columns: string[]
}

/** 与 SQLite 表结构一一对应；时间字段在两边都存 ISO 字符串 */
const TABLES: TableSpec[] = [
  { name: 'players', columns: ['id', 'game_name', 'tag_line', 'player_id', 'enabled', 'created_at', 'last_collect_at', 'last_collect_ok', 'last_collect_error', 'last_success_at'] },
  { name: 'player_matches', columns: ['player_id', 'payload'] },
  { name: 'snapshots', columns: ['id', 'player_id', 'collected_at', 'rating', 'rating_type', 'margin_of_error', 'performance_score', 'platform_id', 'remote_last_match_time', 'payload'] },
  { name: 'rating_samples', columns: ['id', 'player_id', 'collected_at', 'rating'] },
  { name: 'ip_records', columns: ['id', 'ip', 'recorded_at', 'country', 'region', 'city', 'isp'] },
  { name: 'ip_settings', columns: ['key', 'value'] },
  { name: 'http_logs', columns: ['id', 'project', 'method', 'url', 'request_headers', 'request_body', 'status_code', 'response_headers', 'response_body', 'response_body_bytes', 'response_body_hash', 'duration_ms', 'error', 'created_at'] },
  { name: 'logs', columns: ['id', 'project', 'category', 'level', 'message', 'created_at'] },
  { name: 'notifications', columns: ['id', 'project', 'title', 'message', 'sent', 'error', 'created_at'] },
  { name: 'notification_settings', columns: ['project', 'enabled'] },
]

const SCHEMA_PATH = new URL('../../sql/supabase.sql', import.meta.url)

function normalize(value: unknown): string | number | null {
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'bigint') return Number(value)
  if (value === null || value === undefined) return null
  return value as string | number
}

function placeholders(start: number, count: number): string {
  return Array.from({ length: count }, (_, index) => `$${start + index + 1}`).join(', ')
}

export function createPostgresClient(connectionString: string): Client {
  return new Client({ connectionString, ssl: { rejectUnauthorized: false } })
}

/** 幂等建表与权限策略；重复执行不会覆盖已有数据 */
export async function ensureSchema(client: Client): Promise<void> {
  const sql = readFileSync(SCHEMA_PATH, 'utf8')
  await client.query(sql)
}

/** 每次运行从云端拉全量数据到临时 SQLite，复用本地采集逻辑 */
export async function hydrateFromPostgres(db: DB, client: Client): Promise<void> {
  for (const table of TABLES) {
    db.prepare(`DELETE FROM ${table.name}`).run()
    const result = await client.query(`SELECT ${table.columns.join(', ')} FROM ${table.name}`)
    if (result.rows.length === 0) continue
    const statement = db.prepare(`
      INSERT INTO ${table.name} (${table.columns.join(', ')})
      VALUES (${table.columns.map(() => '?').join(', ')})
    `)
    for (const row of result.rows) {
      statement.run(...table.columns.map((column) => normalize(row[column])))
    }
  }
}

/** 采集完成后把临时 SQLite 全量写回云端；单写入者模型，先删后插 */
export async function pushToPostgres(db: DB, client: Client): Promise<void> {
  await client.query('BEGIN')
  try {
    for (const table of TABLES) {
      await client.query(`DELETE FROM ${table.name}`)
      const rows = db.prepare(`SELECT ${table.columns.join(', ')} FROM ${table.name}`).all() as Array<Record<string, unknown>>
      if (rows.length === 0) continue
      // 控制单次查询参数数量，避免大表触发 Postgres 65535 参数上限
      const chunkSize = Math.max(1, Math.floor(1000 / table.columns.length))
      for (let offset = 0; offset < rows.length; offset += chunkSize) {
        const chunk = rows.slice(offset, offset + chunkSize)
        const text = `INSERT INTO ${table.name} (${table.columns.join(', ')}) VALUES ${chunk.map((_, rowIndex) => `(${placeholders(rowIndex * table.columns.length, table.columns.length)})`).join(', ')}`
        const values = chunk.flatMap((row) => table.columns.map((column) => normalize(row[column])))
        await client.query(text, values)
      }
    }
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  }
}

/** 写入前端快照与心跳，心跳用于避免 Supabase 免费项目因一周无活动被暂停 */
export async function writeSnapshot(client: Client, snapshot: unknown): Promise<string> {
  const generatedAt = new Date().toISOString()
  const payload = typeof snapshot === 'string' ? snapshot : JSON.stringify(snapshot)
  await client.query(`
    INSERT INTO web_snapshot (id, payload, generated_at) VALUES (1, $1, $2)
    ON CONFLICT (id) DO UPDATE SET payload = excluded.payload, generated_at = excluded.generated_at
  `, [payload, generatedAt])
  await client.query(`
    INSERT INTO cloud_heartbeat (id, last_run_at) VALUES (1, $1)
    ON CONFLICT (id) DO UPDATE SET last_run_at = excluded.last_run_at
  `, [generatedAt])
  return generatedAt
}

/** 把本地 data.db 的数据一次性导入云端，供首次迁移使用 */
export async function importLocalDatabase(db: DB, client: Client): Promise<void> {
  await ensureSchema(client)
  await pushToPostgres(db, client)
}

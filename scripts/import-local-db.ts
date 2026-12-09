import { DB_PATH } from '../server/src/config'
import { createPostgresClient, importLocalDatabase } from '../server/src/cloud/postgres-sync'
import { openDatabase } from '../server/src/db'

/** 首次上云时使用：把本地 data.db 的历史数据全量导入 Supabase */
async function main(): Promise<void> {
  const db = openDatabase(DB_PATH)
  const client = createPostgresClient(process.env.DATABASE_URL ?? '')
  if (!process.env.DATABASE_URL) throw new Error('缺少环境变量 DATABASE_URL')
  await client.connect()
  try {
    await importLocalDatabase(db, client)
    console.log(`本地数据已导入云端：${DB_PATH}`)
  } finally {
    await client.end()
    db.close()
  }
}

main().catch((error: unknown) => {
  console.error('[import] 导入失败', error)
  process.exit(1)
})

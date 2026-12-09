import { buildApp } from './app'
import {
  COLLECT_INTERVAL_MINUTES,
  DB_PATH,
  DEFAULT_PLAYER_ID,
  HOST,
  PORT,
  PUBLIC_HOST,
  RETENTION_INTERVAL_MINUTES,
} from './config'
import { createCollector } from './collector'
import { addPlayer, listPlayers, openDatabase } from './db'
import { createIpCollector } from './ip-collector'
import { localizeIpRecords } from './ip-db'
import { createIpScheduler } from './ip-scheduler'
import { bindLogger, log } from './logger'
import { createNotificationService } from './notification-service'
import { cleanupExpiredData } from './retention'

async function main(): Promise<void> {
  const db = openDatabase(DB_PATH)
  localizeIpRecords(db)
  bindLogger(db)

  function cleanExpiredData(): void {
    try {
      const result = cleanupExpiredData(db)
      log('info', '过期数据清理完成', JSON.stringify(result))
    } catch (error) {
      log('error', '过期数据清理失败', error)
    }
  }
  cleanExpiredData()
  setInterval(cleanExpiredData, RETENTION_INTERVAL_MINUTES * 60 * 1000).unref()

  const notifier = createNotificationService(db)
  const collector = createCollector(db, undefined, notifier)
  const ipCollector = createIpCollector(db, undefined, notifier)
  const ipScheduler = createIpScheduler(db, ipCollector)

  if (DEFAULT_PLAYER_ID) {
    try {
      addPlayer(db, DEFAULT_PLAYER_ID)
    } catch {
      // 默认玩家已存在
    }
  }

  const app = await buildApp({ db, collector, ipCollector, ipScheduler, notifier })
  await app.listen({ port: PORT, host: HOST })
  log('info', `服务已启动，监听 ${HOST}:${PORT}`)
  log('info', `Agent 查询入口：http://${PUBLIC_HOST}:${PORT}/api/agent`)
  log('info', `MCP 端点：http://${PUBLIC_HOST}:${PORT}/mcp`)

  async function collectAll(): Promise<void> {
    const ids = listPlayers(db).filter((player) => player.enabled).map((player) => player.playerId)
    await collector.collectAll(ids)
  }

  await collectAll()
  setInterval(() => void collectAll(), COLLECT_INTERVAL_MINUTES * 60 * 1000).unref()

  ipScheduler.start()
}

main().catch((error: unknown) => {
  log('error', '服务启动失败', error)
  process.exit(1)
})

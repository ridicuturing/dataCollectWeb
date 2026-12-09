import { isValidPlayerId } from '../shared/player'
import type { CloudSnapshot } from '../shared/cloud'
import { createPostgresClient, ensureSchema, hydrateFromPostgres, pushToPostgres, writeSnapshot } from '../server/src/cloud/postgres-sync'
import { createCollector } from '../server/src/collector'
import { addPlayer, listPlayers, listPlayersWithLatest, listLatestRatings, listLatestRatingReports, listSnapshots, openDatabase } from '../server/src/db'
import { createLoggedFetch } from '../server/src/http-client'
import { createIpCollector } from '../server/src/ip-collector'
import { getIpInterval, queryIpPage } from '../server/src/ip-db'
import { getNotificationSettings, listNotifications } from '../server/src/notification-db'
import { createNotificationService } from '../server/src/notification-service'
import { getOverview } from '../server/src/query-service'
import { cleanupExpiredData } from '../server/src/retention'
import { getResources } from '../server/src/resources'
import { bindLogger, log, logBusiness } from '../server/src/logger'
import { listHttpLogs } from '../server/src/http-db'
import { listLogs } from '../server/src/log-db'

function required(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`缺少环境变量 ${name}`)
  return value
}

function configuredPlayers(): string[] {
  const raw = process.env.PLAYER_IDS ?? ''
  const ids = raw.split(/[\n,]+/).map((item) => item.trim()).filter(Boolean)
  const valid = ids.filter((id) => {
    if (isValidPlayerId(id)) return true
    log('error', `PLAYER_IDS 中的玩家编号无效：${id}`)
    return false
  })
  return [...new Set(valid)]
}

function cloudSender(): (title: string, message: string, url: string) => Promise<void> {
  const webhook = process.env.NOTIFY_WEBHOOK
  if (!webhook) {
    return async () => { throw new Error('云端未配置 NOTIFY_WEBHOOK') }
  }
  return async (title, message, url) => {
    const response = await fetch(webhook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, message, url }),
    })
    if (!response.ok) throw new Error(`通知接口 HTTP ${response.status}`)
  }
}

async function main(): Promise<void> {
  const db = openDatabase(':memory:')
  bindLogger(db)

  const client = createPostgresClient(required('DATABASE_URL'))
  await client.connect()
  try {
    await ensureSchema(client)
    await hydrateFromPostgres(db, client)

    cleanupExpiredData(db)

    for (const playerId of configuredPlayers()) {
      try {
        addPlayer(db, playerId)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        if (!message.includes('UNIQUE constraint failed')) throw error
      }
    }

    const notifier = createNotificationService(db, cloudSender())
    const loggedFetch = createLoggedFetch(db, 'aram')
    const collector = createCollector(db, loggedFetch, notifier)
    const ipCollector = createIpCollector(db, undefined, notifier)

    const ids = listPlayers(db).filter((player) => player.enabled).map((player) => player.playerId)
    const results = await collector.collectAll(ids)
    logBusiness('aram', `云端采集完成：成功 ${results.filter((item) => item.ok).length}/${results.length}`)

    if (process.env.CLOUD_IP_COLLECT !== 'false') {
      const ipResult = await ipCollector.collect()
      logBusiness('ip', ipResult.ok
        ? `云端 IP 记录完成：${ipResult.ip}（采集任务的出口 IP）`
        : `云端 IP 记录失败：${ipResult.error}`)
    }

    const snapshot: CloudSnapshot = {
      generatedAt: new Date().toISOString(),
      players: listPlayersWithLatest(db),
      ip: queryIpPage(db, 200),
      logs: listLogs(db, undefined, undefined, 100),
      httpLogs: listHttpLogs(db, undefined, 50),
      notifications: listNotifications(db, 100),
      notificationSettings: getNotificationSettings(db),
      ipSettings: { collectIntervalMinutes: getIpInterval(db) },
      ratings: listLatestRatings(db),
      ratingReports: listLatestRatingReports(db),
      resources: await getResources(loggedFetch),
      overview: getOverview(db),
      snapshots: Object.fromEntries(
        listPlayers(db).map((player) => [player.playerId, listSnapshots(db, player.playerId, 20)]),
      ),
    }

    await pushToPostgres(db, client)
    const generatedAt = await writeSnapshot(client, snapshot)
    log('info', `云端数据已同步，前端快照生成于 ${generatedAt}`)
  } finally {
    await client.end()
    db.close()
  }
}

main().catch((error: unknown) => {
  console.error('[cloud] 采集失败', error)
  process.exit(1)
})

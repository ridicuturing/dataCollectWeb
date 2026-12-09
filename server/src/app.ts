import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import fastifyStatic from '@fastify/static'
import cors from '@fastify/cors'
import Fastify, { type FastifyInstance } from 'fastify'
import { IP_INTERVAL_OPTIONS } from '../../shared/ip'
import { isNotificationProject } from '../../shared/notifications'
import { isValidPlayerId } from '../../shared/player'
import type { Collector } from './collector'
import { PORT, PUBLIC_HOST, WEB_ROOT } from './config'
import { addPlayer, getPlayer, listPlayers, listPlayersWithLatest, listSnapshots, removePlayer, renamePlayer, type DB } from './db'
import { listHttpLogs } from './http-db'
import { createIpCollector, type IpCollector } from './ip-collector'
import { queryIpData } from './ip-db'
import { listLogs } from './log-db'
import { getNotificationSettings, listNotifications, setNotificationEnabled } from './notification-db'
import { createNotificationService, type NotificationService } from './notification-service'
import { createIpScheduler, type IpScheduler } from './ip-scheduler'
import { getResources } from './resources'
import { registerAgentApi } from './agent-api'
import { registerMcp } from './mcp-server'

const SERVICE_ID = 'd937530a-8570-47ff-a73a-8646b73fc1a8'
const START_SCRIPT = resolve(dirname(fileURLToPath(import.meta.url)), '../../scripts/start.bat')

export interface AppOptions {
  db: DB
  collector: Collector
  ipCollector?: IpCollector
  ipScheduler?: IpScheduler
  notifier?: NotificationService
  webRoot?: string
}

function playerIdParam(params: unknown): number {
  return Number((params as { id: string }).id)
}

export async function buildApp({
  db,
  collector,
  ipCollector = createIpCollector(db),
  ipScheduler = createIpScheduler(db, ipCollector),
  notifier = createNotificationService(db),
  webRoot = WEB_ROOT,
}: AppOptions): Promise<FastifyInstance> {
  const app = Fastify()
  await app.register(cors, { origin: true })

  // 无 body 的请求可能仍带 application/json 头，按空对象处理
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_request, body, done) => {
    const text = typeof body === 'string' ? body.trim() : ''
    if (!text) return done(null, {})
    try {
      done(null, JSON.parse(text))
    } catch (error) {
      done(error as Error, undefined)
    }
  })

  app.get('/health', async () => ({
    id: SERVICE_ID,
    name: 'aram-rating-collector',
    description: '采集并展示 ARAMKit 玩家隐藏分数据',
    project: 'dataCollect',
    homepage: `http://${PUBLIC_HOST}:${PORT}/`,
    start_script: START_SCRIPT,
  }))

  app.get('/api/players', async () => listPlayersWithLatest(db))

  app.get('/api/resources', async () => getResources())

  // agent 查询入口：纯 HTTP 自描述接口与远程 MCP 端点
  registerAgentApi(app, db)
  registerMcp(app, db)

  app.get('/api/logs', async (request) => {
    const query = request.query as { category?: string; project?: string; limit?: string }
    const category = query.category === 'technical' || query.category === 'business' ? query.category : undefined
    const limit = Math.min(500, Math.max(1, Number(query.limit) || 100))
    return listLogs(db, category, query.project, limit)
  })

  app.get('/api/notifications', async (request) => {
    const query = request.query as { limit?: string }
    const limit = Math.min(500, Math.max(1, Number(query.limit) || 100))
    return listNotifications(db, limit)
  })

  app.get('/api/notifications/settings', async () => getNotificationSettings(db))

  app.put('/api/notifications/settings', async (request, reply) => {
    const body = request.body as { project?: unknown; enabled?: unknown }
    if (!isNotificationProject(body?.project) || typeof body?.enabled !== 'boolean') {
      return reply.code(400).send({ error: '参数无效' })
    }
    return setNotificationEnabled(db, body.project, body.enabled)
  })

  app.post('/api/notifications/test', async () => {
    const record = await notifier.notify('aram', '测试通知', 'dataCollect 通知测试')
    return { sent: record?.sent ?? false, error: record?.error ?? null }
  })

  app.get('/api/http-logs', async (request) => {
    const query = request.query as { project?: string; limit?: string }
    const limit = Math.min(500, Math.max(1, Number(query.limit) || 50))
    return listHttpLogs(db, query.project, limit)
  })

  app.get('/api/ip/records', async () => queryIpData(db))

  app.get('/api/ip/settings', async () => ({ collectIntervalMinutes: ipScheduler.getIntervalMinutes() }))

  app.put('/api/ip/settings', async (request, reply) => {
    const body = request.body as { collectIntervalMinutes?: unknown }
    const value = Number(body?.collectIntervalMinutes)
    if (!IP_INTERVAL_OPTIONS.some((option) => option === value)) {
      return reply.code(400).send({ error: '不支持的采集频率' })
    }
    return { collectIntervalMinutes: ipScheduler.setIntervalMinutes(value) }
  })

  app.post('/api/ip/collect', async () => ipCollector.collect())

  app.post('/api/players', async (request, reply) => {
    const body = request.body as { playerId?: unknown }
    const playerId = typeof body?.playerId === 'string' ? body.playerId.trim() : ''
    if (!isValidPlayerId(playerId)) {
      return reply.code(400).send({ error: '玩家编号格式为「名称#Tag」' })
    }
    try {
      const player = addPlayer(db, playerId)
      const collect = await collector.collectOne(playerId)
      return reply.code(201).send({ player, collect })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (message.includes('UNIQUE constraint failed')) {
        return reply.code(409).send({ error: '玩家已存在' })
      }
      throw error
    }
  })

  app.put('/api/players/:id', async (request, reply) => {
    const body = request.body as { playerId?: unknown }
    const playerId = typeof body?.playerId === 'string' ? body.playerId.trim() : ''
    if (!isValidPlayerId(playerId)) {
      return reply.code(400).send({ error: '玩家编号格式为「名称#Tag」' })
    }
    try {
      const player = renamePlayer(db, playerIdParam(request.params), playerId)
      if (!player) return reply.code(404).send({ error: '玩家不存在' })
      return { player }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (message === '玩家已存在') return reply.code(409).send({ error: message })
      throw error
    }
  })

  app.delete('/api/players/:id', async (request, reply) => {
    const removed = removePlayer(db, playerIdParam(request.params))
    if (!removed) return reply.code(404).send({ error: '玩家不存在' })
    return { ok: true }
  })

  app.post('/api/players/:id/collect', async (request, reply) => {
    const player = getPlayer(db, playerIdParam(request.params))
    if (!player) return reply.code(404).send({ error: '玩家不存在' })
    return { result: await collector.collectOne(player.playerId) }
  })

  app.post('/api/collect/all', async () => {
    const ids = listPlayers(db).filter((player) => player.enabled).map((player) => player.playerId)
    return { results: await collector.collectAll(ids) }
  })

  app.get('/api/players/:id/snapshots', async (request, reply) => {
    const player = getPlayer(db, playerIdParam(request.params))
    if (!player) return reply.code(404).send({ error: '玩家不存在' })
    const query = request.query as { limit?: string }
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 20))
    return listSnapshots(db, player.playerId, limit)
  })

  // 后端直接托管前端构建产物；未构建时仍可独立提供 API
  if (existsSync(webRoot)) {
    await app.register(fastifyStatic, { root: webRoot })
  }

  return app
}

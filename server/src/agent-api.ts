import type { FastifyInstance } from 'fastify'
import { PORT, PUBLIC_HOST } from './config'
import type { DB } from './db'
import type { LogCategory } from './log-db'
import { getOverview, queryHttpLogs, queryIp, queryLogs, queryPlayers, queryRatingReports, queryRatings, querySnapshots } from './query-service'

const BASE_URL = `http://${PUBLIC_HOST}:${PORT}`

interface AgentQuery {
  q?: string
  playerId?: string
  limit?: string
  category?: string
  project?: string
}

/** 纯 HTTP 查询入口：只返回自描述清单与轻量概览，数据按需查询 */
export function registerAgentApi(app: FastifyInstance, db: DB): void {
  app.get('/api/agent', async () => ({
    meta: {
      service: 'dataCollect',
      description: '数据收集平台的 agent 查询入口',
      generatedAt: new Date().toISOString(),
      usage: 'overview 为各数据集条数；按 resources 中的 url 按需查询，所有查询均支持 limit',
      baseUrl: BASE_URL,
      mcpUrl: `${BASE_URL}/mcp`,
      resources: [
        {
          name: 'players',
          description: '玩家列表、最新隐藏分、趋势与统计',
          url: `${BASE_URL}/api/agent/query?q=players`,
        },
        {
          name: 'ratings',
          description: '所有玩家的最新隐藏分，每个玩家一条，只含玩家编号、分数与采集时间',
          url: `${BASE_URL}/api/agent/query?q=ratings`,
        },
        {
          name: 'rating-report',
          description: '所有玩家的最新分数、第三方隐藏分更新时间（源站结算对局时间，即隐藏分计算的数据截止时间）与采集时间，每个玩家一条',
          url: `${BASE_URL}/api/agent/query?q=rating-report`,
        },
        {
          name: 'snapshots',
          description: '指定玩家的采集快照',
          url: `${BASE_URL}/api/agent/query?q=snapshots&playerId=<玩家编号>&limit=20`,
          params: { playerId: '玩家编号，见 players 返回的 playerId（必填）', limit: '默认 20，上限 100' },
        },
        {
          name: 'ip',
          description: '公网 IP 使用时间段、当前 IP 与最近记录；时段基于全量计算',
          url: `${BASE_URL}/api/agent/query?q=ip&limit=100`,
          params: { limit: 'records 返回条数，默认 100，上限 5000；totalRecords 为全量总数' },
        },
        {
          name: 'logs',
          description: '技术日志与业务日志',
          url: `${BASE_URL}/api/agent/query?q=logs&category=business&limit=100`,
          params: { category: 'technical 或 business，可选', project: '子项目名，可选', limit: '默认 100，上限 500' },
        },
        {
          name: 'http-logs',
          description: '外部 HTTP 请求与响应记录',
          url: `${BASE_URL}/api/agent/query?q=http-logs&limit=50`,
          params: { project: '子项目名，可选', limit: '默认 50，上限 500' },
        },
      ],
    },
    overview: getOverview(db),
  }))

  app.get('/api/agent/query', async (request, reply) => {
    const query = request.query as AgentQuery
    switch (query.q) {
      case 'players':
        return queryPlayers(db)
      case 'ratings':
        return queryRatings(db)
      case 'rating-report':
        return queryRatingReports(db)
      case 'snapshots':
        if (!query.playerId) return reply.code(400).send({ error: '缺少 playerId' })
        return querySnapshots(db, query.playerId, query.limit)
      case 'ip':
        return queryIp(db, query.limit)
      case 'logs': {
        const category: LogCategory | undefined =
          query.category === 'technical' || query.category === 'business' ? query.category : undefined
        return queryLogs(db, category, query.project, query.limit)
      }
      case 'http-logs':
        return queryHttpLogs(db, query.project, query.limit)
      default:
        return reply.code(400).send({ error: '不支持的 q' })
    }
  })
}

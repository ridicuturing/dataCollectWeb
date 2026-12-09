import { hostHeaderValidation } from '@modelcontextprotocol/fastify'
import { toNodeHandler } from '@modelcontextprotocol/node'
import { createMcpHandler, McpServer, type CallToolResult } from '@modelcontextprotocol/server'
import type { FastifyInstance } from 'fastify'
import * as z from 'zod/v4'
import { PUBLIC_HOST } from './config'
import type { DB } from './db'
import { getOverview, queryHttpLogs, queryIp, queryLogs, queryPlayers, queryRatingReports, queryRatings, querySnapshots } from './query-service'

function textResult(data: unknown): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] }
}

/** 每次请求都构造新的 server 实例，符合 SDK v2 的 per-request 约束 */
export function createDataMcpHandler(db: DB) {
  return createMcpHandler(() => {
    const server = new McpServer({ name: 'dataCollect', version: '1.0.0' })

    server.registerTool('get_overview', {
      description: '各数据集条数的轻量概览，具体数据请用其他工具按需查询',
    }, async () => textResult(getOverview(db)))

    server.registerTool('list_players', {
      description: '玩家列表，含最新隐藏分、趋势、统计与最近对局',
    }, async () => textResult(queryPlayers(db)))

    server.registerTool('query_ratings', {
      description: '所有玩家的最新隐藏分，每个玩家一条，只含玩家编号、分数与采集时间',
    }, async () => textResult(queryRatings(db)))

    server.registerTool('query_rating_report', {
      description: '所有玩家的最新分数、第三方隐藏分更新时间（源站结算对局时间，即隐藏分计算的数据截止时间）与采集时间，每个玩家一条',
    }, async () => textResult(queryRatingReports(db)))

    server.registerTool('get_snapshots', {
      description: '指定玩家的采集快照',
      inputSchema: z.object({
        playerId: z.string().describe('玩家编号，见 list_players 返回的 playerId'),
        limit: z.number().int().min(1).max(100).default(20).describe('最多返回条数'),
      }),
    }, async ({ playerId, limit }) => textResult(querySnapshots(db, playerId, limit)))

    server.registerTool('query_ip', {
      description: '公网 IP 使用时间段、当前 IP 与最近记录；时段基于全量计算',
      inputSchema: z.object({
        limit: z.number().int().min(1).max(5000).default(100).describe('records 返回条数，totalRecords 为全量总数'),
      }),
    }, async ({ limit }) => textResult(queryIp(db, limit)))

    server.registerTool('query_logs', {
      description: '技术日志与业务日志',
      inputSchema: z.object({
        category: z.enum(['technical', 'business']).optional().describe('日志类型，不传则查全部'),
        project: z.string().optional().describe('子项目名'),
        limit: z.number().int().min(1).max(500).default(100).describe('最多返回条数'),
      }),
    }, async ({ category, project, limit }) => textResult(queryLogs(db, category, project, limit)))

    server.registerTool('query_http_logs', {
      description: '外部 HTTP 请求与响应记录',
      inputSchema: z.object({
        project: z.string().optional().describe('子项目名'),
        limit: z.number().int().min(1).max(500).default(50).describe('最多返回条数'),
      }),
    }, async ({ project, limit }) => textResult(queryHttpLogs(db, project, limit)))

    return server
  })
}

/** 挂载 Streamable HTTP 端点，仅对 MCP 路由做 Host 校验防 DNS rebinding */
export function registerMcp(app: FastifyInstance, db: DB): void {
  const nodeHandler = toNodeHandler(createDataMcpHandler(db))
  app.register(async (mcpApp) => {
    mcpApp.addHook('onRequest', hostHeaderValidation(['localhost', '127.0.0.1', '[::1]', PUBLIC_HOST]))
    mcpApp.all('/mcp', (request, reply) => nodeHandler(request.raw, reply.raw, request.body))
  })
}

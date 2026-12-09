import type { DB } from './db'
import { saveLog, type LogLevel } from './log-db'

export type { LogCategory, LogLevel } from './log-db'

export type Level = LogLevel

let boundDb: DB | null = null

/** 绑定数据库后，日志同时写入 logs 表 */
export function bindLogger(db: DB): void {
  boundDb = db
}

function format(message: string, args: unknown[]): string {
  return args.length ? `${message} ${args.map((arg) => String(arg)).join(' ')}` : message
}

function output(level: Level, message: string, args: unknown[]): void {
  const print = level === 'error' ? console.error : level === 'warn' ? console.warn : console.log
  print(`[${new Date().toISOString()}] [${level}] ${message}`, ...args)
}

/** 技术日志 */
export function log(level: Level, message: string, ...args: unknown[]): void {
  output(level, message, args)
  if (boundDb) saveLog(boundDb, { project: 'system', category: 'technical', level, message: format(message, args) })
}

/** 业务日志，标明所属子项目 */
export function logBusiness(project: string, message: string, ...args: unknown[]): void {
  output('info', message, args)
  if (boundDb) saveLog(boundDb, { project, category: 'business', level: 'info', message: format(message, args) })
}

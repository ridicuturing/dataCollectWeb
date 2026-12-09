/// <reference types="vite/client" />
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { CloudSnapshot } from '../../../shared/cloud'

// Node 测试直接导入该模块时没有 Vite 注入的 env，做安全降级
const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env
const url = env?.VITE_SUPABASE_URL
const anonKey = env?.VITE_SUPABASE_ANON_KEY

/** 配置了两项环境变量时进入云端只读模式；否则保持原来的本地 API */
export const isCloud = Boolean(url && anonKey)

const KEY_STORAGE = 'datacollect_access_key'
let client: SupabaseClient | null = null
let clientKey: string | null = null

export function getAccessKey(): string {
  try {
    return localStorage.getItem(KEY_STORAGE) ?? ''
  } catch {
    return ''
  }
}

export function setAccessKey(key: string): void {
  try {
    localStorage.setItem(KEY_STORAGE, key.trim())
  } catch {
    // 隐私模式下无法持久化，当前页面仍然可用
  }
  client = null
  clientKey = null
  clearSnapshotCache()
}

export function clearAccessKey(): void {
  try {
    localStorage.removeItem(KEY_STORAGE)
  } catch {
    // 忽略
  }
  client = null
  clientKey = null
  clearSnapshotCache()
}

export function hasAccessKey(): boolean {
  return Boolean(getAccessKey())
}

/** 每次密钥变化时重建客户端，把 x-api-key 作为全局请求头带上 */
function getClient(): SupabaseClient | null {
  if (!isCloud) return null
  const key = getAccessKey()
  if (!key) return null
  if (client && clientKey === key) return client
  client = createClient(url!, anonKey!, {
    global: { headers: { 'x-api-key': key } },
    auth: { persistSession: false },
  })
  clientKey = key
  return client
}

let pending: Promise<CloudSnapshot> | null = null
let loadedAt = 0
const CACHE_MS = 30_000

export async function requireAccess(): Promise<void> {
  if (!isCloud) throw new Error('当前为本地模式，无需密钥')
  if (!getAccessKey()) throw new Error('请先输入访问密钥')
}

/** 快照由 RLS 保护：密钥无效时一行都拿不到 */
export async function getSnapshot(): Promise<CloudSnapshot> {
  await requireAccess()
  const now = Date.now()
  if (pending && now - loadedAt < CACHE_MS) return pending
  pending = (async () => {
    const current = getClient()!
    const { data, error } = await current.from('web_snapshot').select('payload').eq('id', 1).single()
    if (error) throw new Error(error.code === 'PGRST116' ? '访问密钥无效或已过期' : error.message)
    return JSON.parse((data as { payload: string }).payload) as CloudSnapshot
  })().catch((error: unknown) => {
    pending = null
    throw error
  })
  loadedAt = now
  return pending
}

export function clearSnapshotCache(): void {
  pending = null
  loadedAt = 0
}

/** 云端写操作统一收口：数据由仓库定时任务生成，前端只读 */
export function cloudReadOnly(action: string): never {
  throw new Error(`${action}在云端只读，请通过仓库 Secrets 或 Workflow 修改`)
}

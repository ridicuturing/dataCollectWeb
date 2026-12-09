import type { IpQueryResult } from '../../../shared/ip'
import type { PlayerSummary } from '../../../shared/types'
import { getSnapshot, isCloud } from '../ui/cloud-api'
import { request } from '../ui/request'

export { request }

export const homeApi = {
  ipRecords: () => isCloud ? getSnapshot().then((snapshot) => snapshot.ip) : request<IpQueryResult>('/ip/records'),
  players: () => isCloud ? getSnapshot().then((snapshot) => snapshot.players) : request<PlayerSummary[]>('/players'),
}

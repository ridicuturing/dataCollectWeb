import type { Player, PlayerSummary } from '../../../shared/types'
import { cloudReadOnly, getSnapshot, isCloud } from '../ui/cloud-api'
import { request } from '../ui/request'

export const lolApi = {
  listPlayers: () => isCloud
    ? getSnapshot().then((snapshot) => snapshot.players)
    : request<PlayerSummary[]>('/players'),
  addPlayer: (playerId: string): Promise<{ player: Player }> => isCloud
    ? cloudReadOnly('新增玩家')
    : request<{ player: Player }>('/players', { method: 'POST', body: JSON.stringify({ playerId }) }),
  renamePlayer: (id: number, playerId: string): Promise<{ player: Player }> => isCloud
    ? cloudReadOnly('修改玩家')
    : request<{ player: Player }>(`/players/${id}`, { method: 'PUT', body: JSON.stringify({ playerId }) }),
  removePlayer: (id: number): Promise<{ ok: boolean }> => isCloud
    ? cloudReadOnly('删除玩家')
    : request<{ ok: boolean }>(`/players/${id}`, { method: 'DELETE' }),
}

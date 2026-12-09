/** 玩家编号：名称#Tag（以第一个 # 分隔） */
export function parsePlayerId(playerId: string): { gameName: string; tagLine: string } {
  const trimmed = playerId.trim()
  const index = trimmed.indexOf('#')
  if (index <= 0 || index === trimmed.length - 1) {
    throw new Error('玩家编号格式为「名称#Tag」')
  }
  return { gameName: trimmed.slice(0, index), tagLine: trimmed.slice(index + 1) }
}

/** 源站玩家页面，用于从名称编号跳转 */
export const ARAMKIT_RATING_PAGE = 'https://aramkit.cn/zh-CN/rating'

export function buildPlayerPageUrl(gameName: string, tagLine: string): string {
  const url = new URL(ARAMKIT_RATING_PAGE)
  url.searchParams.set('gameName', gameName)
  url.searchParams.set('tagLine', tagLine)
  return url.toString()
}

export function isValidPlayerId(playerId: string): boolean {
  try {
    parsePlayerId(playerId)
    return true
  } catch {
    return false
  }
}

/** 结果码：0/2/4 胜，1/3/5 负，6 中止 */
export function isWin(matchResult: number): boolean {
  return matchResult === 0 || matchResult === 2 || matchResult === 4
}

export function isLoss(matchResult: number): boolean {
  return matchResult === 1 || matchResult === 3 || matchResult === 5
}

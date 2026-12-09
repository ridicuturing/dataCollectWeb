/** 将日志 URL 中的百分号编码还原为可读中文；畸形编码保留原样 */
export function decodeUrlForDisplay(url: string): string {
  try {
    return decodeURI(url)
  } catch {
    return url
  }
}

import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

/** 自定义 AUMID：让 Windows 把通知归到 dataCollect 而不是 Windows PowerShell */
export const NOTIFICATION_AUMID = 'dataCollect.Notify'
export const NOTIFICATION_APP_NAME = 'dataCollect'

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

/** 生成 Toast XML：正文与按钮都通过协议激活打开 url，并署名 dataCollect */
export function buildToastXml(title: string, message: string, url: string): string {
  return `<toast launch="${escapeXml(url)}" activationType="protocol">
  <visual>
    <binding template="ToastGeneric">
      <text>${escapeXml(title)}</text>
      <text>${escapeXml(message)}</text>
      <text placement="attribution">${NOTIFICATION_APP_NAME}</text>
    </binding>
  </visual>
  <actions>
    <action content="查看详情" arguments="${escapeXml(url)}" activationType="protocol" />
  </actions>
</toast>`
}

/** 通过 PowerShell 调用 Windows 原生 Toast 通知，无需额外依赖 */
export async function sendWindowsNotification(title: string, message: string, url: string): Promise<void> {
  if (process.platform !== 'win32') throw new Error('Windows 通知仅支持 Windows 平台')

  const xmlB64 = Buffer.from(buildToastXml(title, message, url), 'utf8').toString('base64')
  const script = `
$ErrorActionPreference = 'Stop'
[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
[Windows.UI.Notifications.ToastNotification, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom, ContentType = WindowsRuntime] | Out-Null
$key = 'HKCU:\\SOFTWARE\\Classes\\AppUserModelId\\${NOTIFICATION_AUMID}'
if (-not (Test-Path $key)) { New-Item -Path $key -Force | Out-Null }
Set-ItemProperty -Path $key -Name 'DisplayName' -Value '${NOTIFICATION_APP_NAME}'
$xml = New-Object Windows.Data.Xml.Dom.XmlDocument
$xml.LoadXml([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${xmlB64}')))
$toast = [Windows.UI.Notifications.ToastNotification]::new($xml)
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('${NOTIFICATION_AUMID}').Show($toast)
`
  const encoded = Buffer.from(script, 'utf16le').toString('base64')
  await execFileAsync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], {
    timeout: 8000,
    windowsHide: true,
  })
}

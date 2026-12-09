import assert from 'node:assert/strict'
import { it } from 'node:test'
import { COLLECT_INTERVAL_MINUTES, PORT } from '../server/src/config'

it('自动采集间隔默认 1 小时，可由环境变量配置', () => {
  assert.equal(COLLECT_INTERVAL_MINUTES, Number(process.env.COLLECT_INTERVAL_MINUTES ?? 60))
})

it('后端端口是不常用的 5 位数，可由环境变量配置', () => {
  assert.ok(PORT >= 10000 && PORT <= 99999)
  assert.equal(PORT, Number(process.env.PORT ?? 47381))
})

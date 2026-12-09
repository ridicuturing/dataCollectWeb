import { useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { TrendPoint } from '../../../shared/types'
import './trend.css'

function fullTime(value: string): string {
  return new Date(value).toLocaleString('zh-CN', { hour12: false })
}

function shortTime(value: string): string {
  const date = new Date(value)
  const pad = (number: number) => String(number).padStart(2, '0')
  return `${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export default function TrendChart({ points, compact = false }: { points: TrendPoint[]; compact?: boolean }) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null)

  if (points.length === 0) return <p className="trend-empty">暂无趋势数据</p>

  const width = 600
  const height = compact ? 96 : 150
  const pad = compact ? 8 : 16
  const ratings = points.map((point) => point.rating)
  const min = Math.min(...ratings)
  const max = Math.max(...ratings)
  const span = Math.max(1, max - min)
  const x = (index: number) => (points.length === 1 ? width / 2 : pad + (index * (width - 2 * pad)) / (points.length - 1))
  const y = (value: number) => (min === max ? height / 2 : height - pad - ((value - min) / span) * (height - 2 * pad))

  // 鼠标横向位置吸附到最近的点，不必精确命中圆点
  const handleMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    const cursorX = ((event.clientX - rect.left) / rect.width) * width
    let nearest = 0
    let distance = Infinity
    points.forEach((_, index) => {
      const gap = Math.abs(x(index) - cursorX)
      if (gap < distance) {
        distance = gap
        nearest = index
      }
    })
    setActiveIndex(nearest)
  }

  const active = activeIndex === null ? null : points[activeIndex]
  const tipLeft = active && activeIndex !== null ? Math.min(88, Math.max(12, (x(activeIndex) / width) * 100)) : 0
  const tipTop = active ? y(active.rating) : 0
  const tipBelow = tipTop < (compact ? 40 : 56)

  return (
    <div className={compact ? 'trend-chart compact' : 'trend-chart'}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        role="img"
        aria-label="隐藏分趋势"
        onPointerMove={handleMove}
        onPointerLeave={() => setActiveIndex(null)}
      >
        {points.length > 1 && (
          <polyline
            points={points.map((point, index) => `${x(index).toFixed(1)},${y(point.rating).toFixed(1)}`).join(' ')}
            fill="none"
            stroke="var(--accent)"
            strokeWidth={2.5}
            strokeLinejoin="round"
          />
        )}
        {activeIndex !== null && points.length > 1 && (
          <line x1={x(activeIndex)} y1={pad} x2={x(activeIndex)} y2={height - pad} stroke="var(--accent)" strokeOpacity={0.4} strokeDasharray="3 3" />
        )}
        {points.map((point, index) => (
          <circle
            key={point.rating}
            cx={x(index)}
            cy={y(point.rating)}
            r={activeIndex === index ? (compact ? 4 : 5) : (compact ? 2.5 : 3)}
            fill="var(--accent)"
            stroke={activeIndex === index ? 'var(--surface)' : 'none'}
            strokeWidth={activeIndex === index ? 2 : 0}
          />
        ))}
      </svg>
      {active && (
        <div
          className="trend-tip"
          style={{
            left: `${tipLeft}%`,
            top: `${tipTop}px`,
            transform: tipBelow ? 'translate(-50%, 12px)' : 'translate(-50%, calc(-100% - 12px))',
          }}
        >
          <strong>{active.rating}</strong>
          <span>{fullTime(active.collectedAt)}</span>
        </div>
      )}
      <div className="trend-axis">
        <span>{shortTime(points[0].collectedAt)}</span>
        {points.length > 1 && <span>{shortTime(points[points.length - 1].collectedAt)}</span>}
      </div>
    </div>
  )
}

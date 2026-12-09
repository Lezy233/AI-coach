import { useId } from 'react'
import {
  TAG_SLICE_LIMIT,
  topTagSlices,
  type DifficultyBucket,
  type TagSlice,
} from '../domain/stats-view'
import type { TagDistribution } from '../domain/stats'

/**
 * 手写 SVG 图表。
 *
 * 不引入图表库：这里只有「一排柱子」和「一个环」两种形状，
 * 引入依赖换来的只是几十 KB 的包体与一层我们控制不了的默认样式。
 */

const BAR_VIEW_WIDTH = 680
const BAR_VIEW_HEIGHT = 220
const BAR_PAD_LEFT = 40
const BAR_PAD_RIGHT = 8
const BAR_PAD_TOP = 12
const BAR_PAD_BOTTOM = 26

/** 把最大值向上取整到「好看」的刻度，避免 y 轴出现 137 这种数字 */
function niceCeiling(max: number): number {
  if (max <= 4) {
    return 4
  }

  const magnitude = 10 ** Math.floor(Math.log10(max))
  const normalized = max / magnitude
  const step = normalized <= 2 ? 0.25 : normalized <= 5 ? 0.5 : 1

  return Math.ceil(max / (magnitude * step)) * magnitude * step
}

type DifficultyBarsProps = {
  buckets: readonly DifficultyBucket[]
  /** 桶的语义说明，如「按 rating，每 100 一档」 */
  caption: string
}

export function DifficultyBars({ buckets, caption }: DifficultyBarsProps) {
  const titleId = useId()
  const descId = useId()

  if (buckets.length === 0) {
    return null
  }

  const plotWidth = BAR_VIEW_WIDTH - BAR_PAD_LEFT - BAR_PAD_RIGHT
  const plotHeight = BAR_VIEW_HEIGHT - BAR_PAD_TOP - BAR_PAD_BOTTOM
  const slot = plotWidth / buckets.length
  const barWidth = Math.max(2, Math.min(slot * 0.7, 30))
  const maxCount = Math.max(...buckets.map((bucket) => bucket.count), 1)
  const ceiling = niceCeiling(maxCount)
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => Math.round(ceiling * ratio))
  // 桶多时隔几个才标一次 x 轴，否则标签会互相压住
  const labelEvery = Math.max(1, Math.ceil(buckets.length / 14))

  return (
    <svg
      className="stats-chart"
      viewBox={`0 0 ${BAR_VIEW_WIDTH} ${BAR_VIEW_HEIGHT}`}
      role="img"
      aria-labelledby={`${titleId} ${descId}`}
    >
      <title id={titleId}>难度分布</title>
      <desc id={descId}>
        {`${caption}。共 ${buckets.length} 档，最多的一档 ${maxCount} 题。`}
      </desc>

      {ticks.map((tick) => {
        const y = BAR_PAD_TOP + plotHeight - (tick / ceiling) * plotHeight

        return (
          <g key={tick}>
            <line
              x1={BAR_PAD_LEFT}
              x2={BAR_VIEW_WIDTH - BAR_PAD_RIGHT}
              y1={y}
              y2={y}
              className="stats-chart-grid"
            />
            <text x={BAR_PAD_LEFT - 6} y={y} className="stats-chart-tick" textAnchor="end" dominantBaseline="central">
              {tick}
            </text>
          </g>
        )
      })}

      {buckets.map((bucket, index) => {
        const height = (bucket.count / ceiling) * plotHeight
        const x = BAR_PAD_LEFT + slot * index + (slot - barWidth) / 2
        const y = BAR_PAD_TOP + plotHeight - height

        return (
          <g key={bucket.from}>
            <rect
              x={x}
              y={y}
              width={barWidth}
              height={Math.max(height, bucket.count > 0 ? 1 : 0)}
              className="stats-chart-bar"
            >
              <title>{`${bucket.label}：${bucket.count} 题`}</title>
            </rect>
            {index % labelEvery === 0 && (
              <text
                x={x + barWidth / 2}
                y={BAR_PAD_TOP + plotHeight + 14}
                className="stats-chart-tick"
                textAnchor="middle"
              >
                {bucket.label}
              </text>
            )}
          </g>
        )
      })}
    </svg>
  )
}

const DONUT_SIZE = 160
const DONUT_RADIUS = 58
const DONUT_STROKE = 26
const DONUT_CIRCUMFERENCE = 2 * Math.PI * DONUT_RADIUS

type TagDonutProps = {
  distribution: TagDistribution
}

export function TagDonut({ distribution }: TagDonutProps) {
  const titleId = useId()
  const descId = useId()
  const slices: TagSlice[] = topTagSlices(distribution)
  const total = slices.reduce((sum, slice) => sum + slice.count, 0)

  if (total === 0) {
    return null
  }

  const lengths = slices.map((slice) => (slice.count / total) * DONUT_CIRCUMFERENCE)
  const starts = lengths.map((_, index) =>
    lengths.slice(0, index).reduce((sum, length) => sum + length, 0),
  )

  const segments = slices.map((slice, index) => ({
    slice,
    // 留 1px 间隙让相邻扇区在暗色下也分得开
    dashArray: `${Math.max(lengths[index] - 1, 0.5)} ${DONUT_CIRCUMFERENCE}`,
    dashOffset: -starts[index],
    colorIndex: slice.isOther ? TAG_SLICE_LIMIT + 1 : (index % TAG_SLICE_LIMIT) + 1,
  }))

  return (
    <div className="stats-tag">
      <svg
        className="stats-donut"
        viewBox={`0 0 ${DONUT_SIZE} ${DONUT_SIZE}`}
        role="img"
        aria-labelledby={`${titleId} ${descId}`}
      >
        <title id={titleId}>标签分布</title>
        <desc id={descId}>
          {`按标签出现次数统计，共 ${total} 次；最多的是 ${slices[0].tag}（${slices[0].count} 次）。`}
        </desc>

        <g transform={`rotate(-90 ${DONUT_SIZE / 2} ${DONUT_SIZE / 2})`} fill="none" strokeWidth={DONUT_STROKE}>
          {segments.map((segment) => (
            <circle
              key={segment.slice.tag}
              cx={DONUT_SIZE / 2}
              cy={DONUT_SIZE / 2}
              r={DONUT_RADIUS}
              stroke={`var(--chart-${segment.colorIndex})`}
              strokeDasharray={segment.dashArray}
              strokeDashoffset={segment.dashOffset}
            >
              <title>{`${segment.slice.tag}：${segment.slice.count} 次`}</title>
            </circle>
          ))}
        </g>
      </svg>

      <ul className="stats-tag-legend">
        {segments.map((segment) => (
          <li key={segment.slice.tag}>
            <i
              className="stats-tag-swatch"
              style={{ background: `var(--chart-${segment.colorIndex})` }}
              aria-hidden="true"
            />
            <span className="stats-tag-name">{segment.slice.tag}</span>
            <span className="stats-tag-count">{segment.slice.count}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

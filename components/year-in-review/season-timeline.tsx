/**
 * The season timeline for the year in review page, drawn from `buildTimeline`.
 * One `role="img"` SVG; the bars carry a title each for pointer users. The
 * SVG scales to the width of its container (720 on the sheet).
 */
import { DISTANCE_INK, MAP_COLOURS } from '@/lib/year-in-review/colours'
import type { TimelineModel } from '@/lib/year-in-review/timeline'

const GRID = '#e6e9ed'
const SANS = "var(--font-sans, 'Noto Sans'), system-ui, sans-serif"

export function SeasonTimelineSvg({ model }: { model: TimelineModel }) {
  const { width: W, height: H, top, plot } = model
  const halo = {
    stroke: '#ffffff',
    strokeWidth: 4,
    paintOrder: 'stroke' as const,
    strokeLinejoin: 'round' as const,
  }
  return (
    <svg
      role="img"
      aria-label={model.label}
      viewBox={`0 ${top} ${W} ${H - top}`}
      width={W}
      height={H - top}
      className="block h-auto w-full"
    >
      {model.gridlines.map((g) => (
        <g key={g.y}>
          <line x1={plot.x0} y1={g.y} x2={plot.x1} y2={g.y} stroke={GRID} strokeWidth={1} />
          {g.label && (
            <text
              x={plot.x0 - 8}
              y={g.y + 4}
              textAnchor="end"
              fontSize={12}
              fill={MAP_COLOURS.muted}
              style={{ fontFamily: SANS }}
            >
              {g.label}
            </text>
          )}
        </g>
      ))}
      {model.months.map((m) => (
        <g key={m.label}>
          <line
            x1={m.x}
            y1={plot.yBottom}
            x2={m.x}
            y2={plot.yBottom + 4}
            stroke={GRID}
            strokeWidth={1}
          />
          <text
            x={m.labelX}
            y={plot.yBottom + 17}
            fontSize={12}
            letterSpacing="0.025em"
            fill={MAP_COLOURS.muted}
            style={{ fontFamily: SANS }}
          >
            {m.label}
          </text>
        </g>
      ))}
      {model.bars.map((b, i) => (
        <rect
          key={i}
          x={b.x}
          y={b.y}
          width={model.barWidth}
          height={b.height}
          rx={1}
          fill={DISTANCE_INK[b.cls]}
          stroke="#ffffff"
          strokeWidth={0.75}
        >
          <title>{b.title}</title>
        </rect>
      ))}
      {model.annotations.map((a) => (
        <g key={a.kind}>
          {a.bracket && <path d={a.bracket} fill="none" stroke={MAP_COLOURS.ink} strokeWidth={1} />}
          <text
            x={a.x}
            y={a.y}
            textAnchor="middle"
            fontSize={12}
            fontWeight={500}
            fill={MAP_COLOURS.ink}
            style={{ fontFamily: SANS }}
            {...halo}
          >
            {a.text}
          </text>
        </g>
      ))}
    </svg>
  )
}

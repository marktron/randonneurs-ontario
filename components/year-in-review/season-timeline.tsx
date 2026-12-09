/**
 * The season timeline for the year in review page, drawn from `buildTimeline`.
 * One `role="img"` SVG; the bars carry a title each for pointer users.
 *
 * The drawing is cropped to the plot: its left and right edges are January 1
 * and December 31, so on the sheet they meet the page's left and right
 * content edges. The distance labels sit inside the plot, just above their
 * gridlines at the left. The SVG scales to its container; text sizes are set
 * so they print at the sheet's secondary body size when the drawing is the
 * content width.
 */
import { DISTANCE_INK, MAP_COLOURS } from '@/lib/year-in-review/colours'
import { CONTENT_WIDTH } from '@/lib/year-in-review/layout'
import type { TimelineModel } from '@/lib/year-in-review/timeline'
import { META_SIZE_PT, PX_PER_PT } from './typography'

/** Gridlines: hairlines, light enough to sit well behind the bars. */
const GRID = '#eceef1'
/** The zero line, a step darker so the bars stand on something. */
const BASELINE = '#c3c8cf'
const SANS = "var(--font-sans, 'Noto Sans'), system-ui, sans-serif"

export function SeasonTimelineSvg({ model }: { model: TimelineModel }) {
  const { plot } = model
  const width = plot.x1 - plot.x0
  /** Drawing units per CSS px when the drawing spans the sheet's content width. */
  const unit = width / CONTENT_WIDTH
  const fontSize = Number((META_SIZE_PT * PX_PER_PT * unit).toFixed(2))
  const ascent = fontSize * 0.8
  const topGrid = model.gridlines[0]?.y ?? plot.yTop
  // Crop to the highest text: the top gridline's label or an annotation.
  const top = Math.floor(
    Math.min(topGrid - 3 - ascent, ...model.annotations.map((a) => a.y - ascent)) - 1
  )
  const monthBaseline = plot.yBottom + 4 + fontSize
  const bottom = Math.ceil(monthBaseline + fontSize * 0.3)
  const height = bottom - top
  const text = { fontSize, fill: MAP_COLOURS.muted, style: { fontFamily: SANS } }
  const halo = {
    stroke: '#ffffff',
    strokeWidth: 3,
    paintOrder: 'stroke' as const,
    strokeLinejoin: 'round' as const,
  }
  const hairline = { strokeWidth: 0.5, vectorEffect: 'non-scaling-stroke' as const }
  return (
    <svg
      role="img"
      aria-label={model.label}
      viewBox={`${plot.x0} ${top} ${width} ${height}`}
      width={width}
      height={height}
      overflow="visible"
      className="block h-auto w-full"
    >
      {model.gridlines.map((g) => (
        <line
          key={g.y}
          data-gridline={g.label ? 'grid' : 'baseline'}
          x1={plot.x0}
          y1={g.y}
          x2={plot.x1}
          y2={g.y}
          stroke={g.label ? GRID : BASELINE}
          {...hairline}
        />
      ))}
      {model.months.map((m) => (
        <g key={m.label}>
          <line
            x1={m.x}
            y1={plot.yBottom}
            x2={m.x}
            y2={plot.yBottom + 4}
            stroke={BASELINE}
            {...hairline}
          />
          <text data-month={m.label} x={m.labelX} y={monthBaseline} {...text}>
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
          rx={0.75}
          fill={DISTANCE_INK[b.cls]}
          stroke="#ffffff"
          strokeWidth={0.75}
        >
          <title>{b.title}</title>
        </rect>
      ))}
      {/* Distance labels after the bars, with a halo, so an early-season bar never hides one. */}
      {model.gridlines
        .filter((g) => g.label)
        .map((g) => (
          <text key={g.y} data-grid-label={g.label} x={plot.x0} y={g.y - 3} {...text} {...halo}>
            {g.label}
          </text>
        ))}
      {model.annotations.map((a) => (
        <g key={a.kind}>
          {a.bracket && (
            <path d={a.bracket} fill="none" stroke={MAP_COLOURS.muted} strokeWidth={0.75} />
          )}
          <text data-annotation={a.kind} x={a.x} y={a.y} textAnchor="middle" {...text} {...halo}>
            {a.text}
          </text>
        </g>
      ))}
    </svg>
  )
}

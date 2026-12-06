/**
 * The small route outline in the year in review list and overview, drawn from
 * `buildRouteGlyph`: the route north up and scaled to fit with its start dot,
 * the dashed arrow for a flèche, or a dashed loop when the route line is
 * missing. Decorative: the row beside it names the ride.
 */
import { DISTANCE_INK, MAP_COLOURS } from '@/lib/year-in-review/colours'
import { buildRouteGlyph, type GlyphRide } from '@/lib/year-in-review/glyph'

const STROKE = 1.4

interface RouteGlyphProps {
  ride: GlyphRide
  width: number
  height: number
}

export function RouteGlyph({ ride, width, height }: RouteGlyphProps) {
  const g = buildRouteGlyph(ride, width, height)
  return (
    <svg
      aria-hidden="true"
      data-glyph={g.kind}
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      className="block"
    >
      {g.kind === 'route' && (
        <>
          {g.paths.map((d, i) => (
            <path
              key={i}
              d={d}
              fill="none"
              stroke={DISTANCE_INK[g.cls]}
              strokeWidth={STROKE}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ))}
          <circle
            cx={g.start.x}
            cy={g.start.y}
            r={2.25}
            fill="#ffffff"
            stroke={MAP_COLOURS.ink}
            strokeWidth={1.25}
          />
        </>
      )}
      {g.kind === 'fleche' && (
        <>
          <path
            d={g.shaft}
            fill="none"
            stroke={MAP_COLOURS.muted}
            strokeWidth={STROKE}
            strokeDasharray="4 4"
            strokeLinecap="round"
          />
          <path
            d={g.head}
            fill="none"
            stroke={MAP_COLOURS.muted}
            strokeWidth={STROKE}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      )}
      {g.kind === 'placeholder' && (
        <circle
          cx={g.cx}
          cy={g.cy}
          r={g.r}
          fill="none"
          stroke={MAP_COLOURS.muted}
          strokeWidth={STROKE}
          strokeDasharray="3 3"
        />
      )}
    </svg>
  )
}

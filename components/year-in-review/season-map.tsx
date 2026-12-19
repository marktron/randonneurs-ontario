/**
 * The season map for the year in review page and postcard: inline SVG drawn
 * from `buildSeasonMap`, plus the legend row that sits under it on the page.
 * Markup, sizes and colours follow the reference boards in
 * docs/plans/year-in-review-reference/boards/. Pixel values are inline styles
 * because the page is laid out to the board at fixed sizes for print.
 */
import { useId } from 'react'
import { DISTANCE_INK, LEGEND_CLASSES, MAP_COLOURS } from '@/lib/year-in-review/colours'
import {
  buildSeasonMap,
  type LegendClass,
  type SeasonMapModel,
  type SeasonMapOptions,
} from '@/lib/year-in-review/map'
import { RELIEF_PATH } from '@/lib/year-in-review/relief'
import type { ReviewRide } from '@/lib/year-in-review/types'

const SERIF = "var(--font-serif, 'Noto Serif'), Georgia, serif"
const SANS = "var(--font-sans, 'Noto Sans'), system-ui, sans-serif"

function listNames(names: string[]): string {
  if (names.length <= 1) return names.join('')
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

/** Accessible name for the map: what it shows and the towns it names. */
export function seasonMapLabel(model: SeasonMapModel): string {
  if (model.empty) return 'Map of southern Ontario. There are no routes to draw for this season.'
  const towns = model.townLabels.map((t) => t.text)
  const base = 'Map with every route of the season drawn'
  return towns.length ? `${base}, starting from ${listNames(towns)}` : base
}

interface SeasonMapSvgProps {
  model: SeasonMapModel
  /** Accessible name; defaults to `seasonMapLabel(model)`. */
  label?: string
  /** Drawn size. Defaults to the model's size; the postcard draws 468 x 250 at 936 x 500. */
  width?: number
  height?: number
}

/**
 * The map alone, as one `role="img"` SVG. Its text is part of the image, not read out.
 *
 * Town label halos differ from the reference on purpose. The reference strokes
 * each label in one colour, land or water, taken from the middle of the label,
 * so a label across a shoreline shows a patch of the wrong colour. Here the
 * halo is drawn in the land colour and again in the water colour clipped to
 * the lakes, so it always matches what is underneath.
 */
export function SeasonMapSvg({ model, label, width, height }: SeasonMapSvgProps) {
  const { width: W, height: H } = model
  const clipId = `${useId().replace(/[^a-zA-Z0-9_-]/g, '')}-season-map-water`
  const hasWater = model.water.length > 0
  const townText = (t: SeasonMapModel['townLabels'][number]) => ({
    x: t.x,
    y: t.y,
    textAnchor: t.anchor,
    fontSize: model.labelSize,
    fontWeight: model.labelWeight,
    style: { fontFamily: SANS },
  })
  const halo = { fill: 'none', strokeWidth: model.haloWidth, strokeLinejoin: 'round' as const }
  return (
    <svg
      role="img"
      aria-label={label ?? seasonMapLabel(model)}
      viewBox={`0 0 ${W} ${H}`}
      width={width ?? W}
      height={height ?? H}
      style={{ display: 'block' }}
    >
      {hasWater && (
        <defs>
          <clipPath id={clipId}>
            {model.water.map((w) => (
              <path key={w.name} d={w.d} clipRule="evenodd" />
            ))}
          </clipPath>
        </defs>
      )}
      <rect x={0} y={0} width={W} height={H} fill={MAP_COLOURS.land} />
      {/* Shaded relief: the land colour with its slopes shaded, over the plain land. */}
      {model.relief.map((r) => (
        <image
          key={r.file}
          data-relief={r.file}
          href={`${RELIEF_PATH}/${r.file}`}
          x={r.x}
          y={r.y}
          width={r.width}
          height={r.height}
          preserveAspectRatio="none"
        />
      ))}
      {/*
        Shorelines first, then the water over them. Neighbouring pieces of water
        (Lake Huron and Georgian Bay, say) are separate outlines, and stroking
        each one drew a line across the open water where they meet. Drawn this
        way each fill covers the inner half of every stroke, its neighbour's
        included, so only the half on land shows: hence twice the width.
      */}
      {model.water.map((w) => (
        <path
          key={`shore-${w.name}`}
          data-shore={w.name}
          d={w.d}
          fill="none"
          stroke={MAP_COLOURS.shoreline}
          strokeWidth={2 * model.shoreWidth}
          strokeLinejoin="round"
        />
      ))}
      {/*
        River banks go under the water too, so a river that runs into a lake has
        no bank drawn across its mouth. Minor rivers are this line alone; a major
        river gets its water over the top, after the lakes, which also opens the
        lake's own shoreline where the river meets it.
      */}
      {model.rivers.map((r) => (
        <path
          key={`bank-${r.name}`}
          data-river={r.name}
          d={r.d}
          fill="none"
          stroke={MAP_COLOURS.shoreline}
          strokeWidth={r.major ? model.riverWidth + 2 * model.shoreWidth : model.shoreWidth}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      ))}
      {model.water.map((w) => (
        <path
          key={w.name}
          data-water={w.name}
          d={w.d}
          fill={MAP_COLOURS.water}
          fillRule="evenodd"
        />
      ))}
      {model.rivers
        .filter((r) => r.major)
        .map((r) => (
          <path
            key={`water-${r.name}`}
            data-river={r.name}
            d={r.d}
            fill="none"
            stroke={MAP_COLOURS.water}
            strokeWidth={model.riverWidth}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        ))}
      {model.lakeLabels.map((l) => (
        <text
          key={l.text}
          x={l.x}
          y={l.y}
          textAnchor="middle"
          fontSize={13}
          fill={MAP_COLOURS.lakeName}
          letterSpacing="0.08em"
          style={{ fontFamily: SERIF, fontStyle: 'italic' }}
        >
          {l.text}
        </text>
      ))}
      {model.routes.map((r, i) => (
        <path
          key={i}
          d={r.d}
          fill="none"
          stroke={DISTANCE_INK[r.cls]}
          strokeWidth={r.strokeWidth}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      ))}
      {model.townLabels.map(
        (t) =>
          t.leader && (
            <line
              key={t.text}
              data-leader={t.text}
              {...t.leader}
              stroke={MAP_COLOURS.ink}
              strokeWidth={0.75}
              strokeLinecap="round"
            />
          )
      )}
      {model.dots.map((d, i) => (
        <circle
          key={i}
          cx={d.x}
          cy={d.y}
          r={2.5}
          fill={MAP_COLOURS.land}
          stroke={MAP_COLOURS.ink}
          strokeWidth={1}
        />
      ))}
      {model.townLabels.map((t) => (
        <g key={t.text}>
          <text {...townText(t)} {...halo} stroke={MAP_COLOURS.land}>
            {t.text}
          </text>
          {hasWater && (
            <text
              {...townText(t)}
              {...halo}
              stroke={MAP_COLOURS.water}
              clipPath={`url(#${clipId})`}
            >
              {t.text}
            </text>
          )}
          <text {...townText(t)} fill={MAP_COLOURS.ink}>
            {t.text}
          </text>
        </g>
      ))}
    </svg>
  )
}

/**
 * The row of distance colours under the page map. Spreads out when five or
 * more show. `className` sets the type and the space above it (the sheet
 * passes its secondary body style), and layout such as wrapping on a phone.
 */
export function SeasonMapLegend({
  classes,
  className,
}: {
  classes: LegendClass[]
  className?: string
}) {
  if (classes.length === 0) return null
  const wide = classes.length >= 5
  return (
    <div
      role="group"
      aria-label="Route colours by distance"
      className={className}
      style={{
        display: 'flex',
        justifyContent: wide ? 'space-between' : 'flex-start',
        columnGap: wide ? '4pt' : '12pt',
        whiteSpace: 'nowrap',
      }}
    >
      {LEGEND_CLASSES.filter((l) => classes.includes(l.cls)).map((l) => (
        <div key={l.cls} style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <span
            aria-hidden="true"
            style={{
              flexShrink: 0,
              width: 12,
              height: 0,
              borderTop: `2px solid ${DISTANCE_INK[l.cls]}`,
            }}
          />
          <span>{l.label}</span>
        </div>
      ))}
    </div>
  )
}

interface SeasonMapProps {
  rides: readonly ReviewRide[]
  /** Map size and postcard options; the page defaults apply when left out. */
  options?: Partial<SeasonMapOptions>
  /** Accessible name; defaults to `seasonMapLabel`. */
  label?: string
  /** Show the legend row under the map. The postcard has none. */
  legend?: boolean
}

/** The page map: the map in a rounded frame with the legend row under it. */
export function SeasonMap({ rides, options, label, legend = true }: SeasonMapProps) {
  const model = buildSeasonMap(rides, options)
  return (
    <div style={{ flexShrink: 0, width: model.width }}>
      <figure
        style={{
          position: 'relative',
          margin: 0,
          width: model.width,
          height: model.height,
          borderRadius: 2,
          overflow: 'hidden',
        }}
      >
        <SeasonMapSvg model={model} label={label} />
      </figure>
      {legend && (
        <SeasonMapLegend classes={model.legend} className="mt-2 text-xs text-muted-foreground" />
      )}
    </div>
  )
}

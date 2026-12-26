/**
 * The year in review postcard as a tree for `ImageResponse` (next/og), which
 * draws it with Satori and Resvg. See docs/year-in-review.md ("Postcard").
 *
 * Satori takes a subset of CSS: every element with more than one child is a
 * flex box, and there are no classes, so styles are inline. It also passes an
 * inline <svg> to Resvg as an image with no fonts loaded, so text inside the
 * SVG would not be drawn. The map is therefore built in four layers: the land
 * and lakes as one SVG, lake names as Satori text, the routes and start dots
 * as a second SVG, and town labels as Satori text on top. That keeps the
 * page's drawing order (lake names under the routes) and sets every word in
 * the site's fonts. No hooks here: Satori calls these functions directly.
 */
import type { CSSProperties, ReactNode } from 'react'
import { DISTANCE_INK, MAP_COLOURS } from '@/lib/year-in-review/colours'
import { buildSeasonMap, POSTCARD_MAP_OPTIONS, type SeasonMapModel } from '@/lib/year-in-review/map'
import {
  AWARD_SEPARATOR,
  AWARD_SEPARATOR_GAP,
  AWARD_SIZE,
  awardColour,
  awardRows,
  CARD_COLOURS,
  CARD_HEIGHT,
  CARD_PADDING,
  CARD_WIDTH,
  CONTENT_WIDTH,
  fitPostcardName,
  LOGO_HEIGHT,
  LOGO_WIDTH,
  NAME_LINE_HEIGHT,
  NAME_TRACKING_EM,
  postcardFigures,
  postcardSpacing,
  scalePath,
} from '@/lib/year-in-review/postcard'
import type { SeasonReview } from '@/lib/year-in-review/types'

/** Font family names as registered with ImageResponse (see the postcard route). */
export const POSTCARD_SERIF = 'Noto Serif'
export const POSTCARD_SANS = 'Noto Sans'

/** The map is drawn at twice its model size: 468 x 250 at 936 x 500. */
const MAP_SCALE = 2
const MAP_HEIGHT = POSTCARD_MAP_OPTIONS.height * MAP_SCALE

/**
 * Where the baseline sits below the top of a line box whose height equals the
 * font size, as a share of the size. Noto Sans and Noto Serif share their
 * vertical metrics (ascent 1069, descent 293 per 1000), and the line box
 * centres them: 1.069 - (1.362 - 1) / 2.
 */
const BASELINE = 0.888

/**
 * The image renderer sets a unit below its figure's baseline when the two
 * differ in size (measured: 8 px under the headline, 4 px under the three
 * figures). These lift the unit back onto the baseline.
 */
const HEADLINE_UNIT_LIFT = -8
const FIGURE_UNIT_LIFT = -4

/** The club's address, set small at the foot of the card. */
export const POSTCARD_SITE_URL = 'randonneursontario.ca'
/** Distance from the card's bottom edge to the address's line box. */
const SITE_URL_BOTTOM = 36
/** Heads the awards rows, in the figure labels' style. */
export const POSTCARD_AWARDS_LABEL = 'Awards'
const AWARDS_LABEL_GAP = 4

/** Wide enough for any town or lake name; the text is aligned inside it. */
const LABEL_BOX = 600

const eyebrow: CSSProperties = {
  margin: 0,
  fontFamily: POSTCARD_SANS,
  fontSize: 22,
  lineHeight: '28px',
  fontWeight: 500,
  letterSpacing: 22 * 0.22,
  textTransform: 'uppercase',
  color: CARD_COLOURS.muted,
}

interface MapTextProps {
  text: string
  /** Anchor point in card pixels, the baseline at `y`. */
  x: number
  y: number
  anchor: 'start' | 'middle' | 'end'
  size: number
  style: CSSProperties
}

/** One line of text placed like an SVG <text>: anchored at x, baseline at y. */
function mapText({ text, x, y, anchor, size, style }: MapTextProps, key: string) {
  const left = anchor === 'start' ? x : anchor === 'middle' ? x - LABEL_BOX / 2 : x - LABEL_BOX
  const justify = anchor === 'start' ? 'flex-start' : anchor === 'middle' ? 'center' : 'flex-end'
  return (
    <div
      key={key}
      style={{
        position: 'absolute',
        left,
        top: y - size * BASELINE,
        width: LABEL_BOX,
        height: size,
        display: 'flex',
        justifyContent: justify,
        fontSize: size,
        lineHeight: `${size}px`,
        whiteSpace: 'nowrap',
        ...style,
      }}
    >
      {text}
    </div>
  )
}

function layer(children: ReactNode, style: CSSProperties = {}) {
  return (
    <div
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        width: CONTENT_WIDTH,
        height: MAP_HEIGHT,
        display: 'flex',
        ...style,
      }}
    >
      {children}
    </div>
  )
}

/**
 * The season map at 936 x 500, in layers (see the file comment). `relief`
 * maps a relief file name to an image source the renderer can load (a data
 * URI); a file with no source is skipped and its land stays plain.
 */
export function postcardMap(model: SeasonMapModel, relief: Readonly<Record<string, string>> = {}) {
  const { width: W, height: H } = model
  const svgProps = { viewBox: `0 0 ${W} ${H}`, width: CONTENT_WIDTH, height: MAP_HEIGHT }
  const k = MAP_SCALE
  const labelSize = model.labelSize * k
  const townStyle: CSSProperties = { fontFamily: POSTCARD_SANS, fontWeight: model.labelWeight }
  const halo = (colour: string): CSSProperties => ({
    ...townStyle,
    color: colour,
    WebkitTextStrokeWidth: model.haloWidth * k,
    WebkitTextStrokeColor: colour,
  })
  const town = (t: SeasonMapModel['townLabels'][number]) => ({
    text: t.text,
    x: t.x * k,
    y: t.y * k,
    anchor: t.anchor,
    size: labelSize,
  })
  // The lakes as one even-odd path in card pixels, to clip the water halos to.
  const waterClip = model.water.map((w) => scalePath(w.d, k)).join(' ')

  return (
    <div
      style={{
        position: 'relative',
        width: CONTENT_WIDTH,
        height: MAP_HEIGHT,
        display: 'flex',
        flexShrink: 0,
        borderRadius: 4,
        overflow: 'hidden',
      }}
    >
      {layer(
        model.relief
          .filter((r) => relief[r.file])
          .map((r) => (
            // eslint-disable-next-line @next/next/no-img-element -- drawn by Satori, not the browser
            <img
              key={r.file}
              src={relief[r.file]}
              alt=""
              width={Math.round(r.width * k)}
              height={Math.round(r.height * k)}
              style={{
                position: 'absolute',
                left: Math.round(r.x * k),
                top: Math.round(r.y * k),
                width: Math.round(r.width * k),
                height: Math.round(r.height * k),
              }}
            />
          )),
        { background: MAP_COLOURS.land }
      )}
      {layer(
        <svg {...svgProps}>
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
                d={r.d}
                fill="none"
                stroke={MAP_COLOURS.water}
                strokeWidth={model.riverWidth}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            ))}
        </svg>
      )}
      {model.lakeLabels.length > 0 &&
        layer(
          model.lakeLabels.map((l) =>
            mapText(
              {
                text: l.text,
                x: l.x * k,
                y: l.y * k,
                anchor: 'middle',
                size: 13 * k,
                style: {
                  fontFamily: POSTCARD_SERIF,
                  fontStyle: 'italic',
                  color: MAP_COLOURS.lakeName,
                  letterSpacing: 13 * k * 0.08,
                },
              },
              `lake-${l.text}`
            )
          )
        )}
      {layer(
        <svg {...svgProps}>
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
        </svg>
      )}
      {/* Town label halos: land colour everywhere, then water colour clipped to the lakes. */}
      {model.townLabels.length > 0 &&
        layer(
          model.townLabels.map((t) =>
            mapText({ ...town(t), style: halo(MAP_COLOURS.land) }, `land-${t.text}`)
          )
        )}
      {model.townLabels.length > 0 &&
        waterClip &&
        layer(
          model.townLabels.map((t) =>
            mapText({ ...town(t), style: halo(MAP_COLOURS.water) }, `water-${t.text}`)
          ),
          { clipPath: `path(evenodd, '${waterClip}')` }
        )}
      {model.townLabels.length > 0 &&
        layer(
          model.townLabels.map((t) =>
            mapText(
              { ...town(t), style: { ...townStyle, color: MAP_COLOURS.ink } },
              `ink-${t.text}`
            )
          )
        )}
    </div>
  )
}

interface PostcardCardProps {
  review: SeasonReview
  /** The club logo as a data URI (public/logo.svg). */
  logoSrc: string
  /** Relief images as data URIs, by file name (see postcardReliefFiles). */
  relief?: Readonly<Record<string, string>>
}

/** The relief files the card's map draws, for the caller to load. */
export function postcardReliefFiles(review: SeasonReview): string[] {
  return buildSeasonMap(review.rides, POSTCARD_MAP_OPTIONS).relief.map((r) => r.file)
}

/**
 * The whole card, 1080 x 1350. Returns null for a season with no finished
 * ride; the route answers that with a 404.
 */
export function postcardCard({ review, logoSrc, relief }: PostcardCardProps) {
  const numbers = postcardFigures(review)
  if (!numbers) return null
  const name = fitPostcardName(review.rider.name)
  const rows = awardRows(review.awards)
  const space = postcardSpacing(name.lines.length, rows.length)
  const model = buildSeasonMap(review.rides, POSTCARD_MAP_OPTIONS)

  return (
    <div
      style={{
        width: CARD_WIDTH,
        height: CARD_HEIGHT,
        padding: CARD_PADDING,
        display: 'flex',
        flexDirection: 'column',
        background: CARD_COLOURS.background,
        color: CARD_COLOURS.ink,
        fontFamily: POSTCARD_SANS,
        position: 'relative',
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- drawn by Satori, not the browser */}
      <img
        src={logoSrc}
        alt=""
        width={LOGO_WIDTH}
        height={LOGO_HEIGHT}
        style={{ position: 'absolute', top: CARD_PADDING, right: CARD_PADDING }}
      />
      {/* Centred at the foot of the card, below the lowest awards row. */}
      <p
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: SITE_URL_BOTTOM,
          margin: 0,
          display: 'flex',
          justifyContent: 'center',
          fontSize: 22,
          lineHeight: '28px',
          fontWeight: 500,
          letterSpacing: 22 * 0.04,
          color: CARD_COLOURS.muted,
        }}
      >
        {POSTCARD_SITE_URL}
      </p>
      <div style={{ height: 64, display: 'flex', alignItems: 'center' }}>
        <p style={eyebrow}>Randonneurs Ontario</p>
      </div>
      <div style={{ marginTop: -6, display: 'flex', flexDirection: 'column' }}>
        {name.lines.map((line) => (
          <p
            key={line}
            style={{
              margin: 0,
              fontFamily: POSTCARD_SERIF,
              fontSize: name.size,
              lineHeight: NAME_LINE_HEIGHT,
              fontWeight: 400,
              letterSpacing: name.size * NAME_TRACKING_EM,
              whiteSpace: 'nowrap',
            }}
          >
            {line}
          </p>
        ))}
      </div>
      <p style={{ ...eyebrow, marginTop: 18 }}>{review.year} season</p>
      <div
        style={{
          marginTop: space.headline,
          display: 'flex',
          alignItems: 'baseline',
          fontFamily: POSTCARD_SERIF,
          whiteSpace: 'nowrap',
        }}
      >
        <span style={{ fontSize: 196, lineHeight: 0.9, letterSpacing: 196 * -0.035 }}>
          {numbers.totalKm}
        </span>
        <span
          style={{
            fontSize: 64,
            lineHeight: 0.9,
            marginLeft: 16,
            position: 'relative',
            top: HEADLINE_UNIT_LIFT,
          }}
        >
          km
        </span>
      </div>
      <div style={{ marginTop: space.map, display: 'flex' }}>{postcardMap(model, relief)}</div>
      <div style={{ marginTop: space.footer, display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          {numbers.figures.map((f) => (
            <div key={f.label} style={{ display: 'flex', flexDirection: 'column' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'baseline',
                  fontFamily: POSTCARD_SERIF,
                  whiteSpace: 'nowrap',
                }}
              >
                <span style={{ fontSize: 68, lineHeight: 1, letterSpacing: 68 * -0.02 }}>
                  {f.value}
                </span>
                {f.unit && (
                  <span
                    style={{
                      fontSize: 32,
                      lineHeight: 1,
                      marginLeft: f.unit === 'h' ? 2 : 8,
                      position: 'relative',
                      top: FIGURE_UNIT_LIFT,
                    }}
                  >
                    {f.unit}
                  </span>
                )}
              </div>
              <p style={{ ...eyebrow, marginTop: 12 }}>{f.label}</p>
            </div>
          ))}
        </div>
        {rows.length > 0 && (
          <div style={{ marginTop: space.awards, display: 'flex', flexDirection: 'column' }}>
            <p style={{ ...eyebrow, lineHeight: '22px', marginBottom: AWARDS_LABEL_GAP }}>
              {POSTCARD_AWARDS_LABEL}
            </p>
            {rows.map((row) => (
              <div
                key={row.join('|')}
                style={{
                  display: 'flex',
                  fontSize: AWARD_SIZE,
                  lineHeight: '32px',
                  fontWeight: 500,
                  whiteSpace: 'nowrap',
                }}
              >
                {row.map((award, i) => (
                  <div key={award} style={{ display: 'flex' }}>
                    {i > 0 && (
                      <span
                        style={{
                          color: CARD_COLOURS.muted,
                          marginLeft: AWARD_SEPARATOR_GAP,
                          marginRight: AWARD_SEPARATOR_GAP,
                        }}
                      >
                        {AWARD_SEPARATOR}
                      </span>
                    )}
                    <span style={{ color: awardColour(award) }}>{award}</span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

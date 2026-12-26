/**
 * Shared types for the finish validator. Pure data, no I/O: everything here
 * is safe to import from server code, client components and scripts.
 * See docs/finish-validator.md.
 */
import type { NominalDistance } from '@/lib/brmTimes'

/** One recorded position. `t` is epoch milliseconds (UTC), null when the file carries no time. */
export interface TrackPoint {
  lat: number
  lng: number
  t: number | null
  /** Elevation in metres, when the file has it. */
  ele?: number | null
}

export type TrackFormat = 'gpx' | 'tcx' | 'fit'

/** A rider's file after parsing, before any judgement. */
export interface ParsedTrack {
  format: TrackFormat
  /**
   * 'track' is a recording of a ride. 'route' is a planned line (GPX <rte>,
   * or a track with no timestamps at all): it proves nothing about a ride.
   */
  kind: 'track' | 'route'
  /** Points in file order, invalid coordinates already dropped. */
  points: TrackPoint[]
  /** Name the file gives the activity, if any. */
  name: string | null
  /** Device or app that wrote the file, if the file says. */
  creator: string | null
  /** Things the parser noticed that a person may want to know. Plain sentences. */
  warnings: string[]
}

/** A point of the route line with its distance from the start of the ride. */
export interface RoutePoint {
  lat: number
  lng: number
  km: number
}

/** A control in ride order (already reversed / re-based for an alternate start). */
export interface ValidatorControl {
  /** `event_controls.id` when the control comes from the database. */
  id?: string
  name: string
  /** Distance from the ride's start, km. */
  km: number
  lat: number | null
  lng: number | null
  /** How close the track must come to count as being at the control. */
  radiusM: number
}

/** Everything the validator needs to know about the ride being claimed. */
export interface RideSpec {
  /** Official start, epoch ms. The clock runs from here even if the rider left late. */
  startAt: number
  nominalKm: NominalDistance
  /** Length of the route line, km. */
  routeKm: number
  /** The route in ride order: reversed and rotated for an alternate start already. */
  route: RoutePoint[]
  /** Controls in ride order. The first is the start, the last the finish. */
  controls: ValidatorControl[]
  /**
   * How far the stored line may sit from the true road, metres. 0 for a full
   * RideWithGPS track; 400 for the simplified `route_geometries` line.
   */
  routePrecisionM?: number
  /** Elapsed time the rider typed with their result, minutes. Compared, never trusted. */
  submittedElapsedMin?: number | null
  /**
   * False when nobody knows this ride's controls (the route marks none and
   * none are saved): the ride is then never validated, because a brevet is
   * not judged on its start, finish and road alone. Left out, the control
   * list is taken as it is given.
   */
  controlsKnown?: boolean
  /**
   * Overall time limit in minutes, replacing the ACP limit for `nominalKm`
   * and the closing time of the finish. For rides the ACP table does not
   * cover (under 200 km), once the club has set their limit. Intermediate
   * controls never close later than this.
   */
  limitMinOverride?: number
}

/** Club-tunable limits. Every default is in `DEFAULT_OPTIONS` (validate.ts). */
export interface ValidatorOptions {
  /** Distance from the route line still counted as on the route, metres. */
  corridorM: number
  /** Longest single stretch of route that may go unridden or unrecorded, km. */
  maxGapKm: number
  /** Most of the route that may go unridden or unrecorded in total, km. */
  maxTotalGapKm: number
  /** Two consecutive points further apart than this prove nothing about the road between, metres. */
  maxHopM: number
  /** Minutes before the official start a rider may be seen leaving (clock rounding). */
  earlyStartToleranceMin: number
  /** Minutes of grace on a control's closing time. */
  controlCloseGraceMin: number
  /** Whether intermediate control closing times are enforced (the finish always is). */
  enforceIntermediateClose: boolean
  /** Typed and tracked finish times further apart than this need a person, minutes. */
  submittedTimeToleranceMin: number
  /** Average speed over `vehicleWindowMin` above which the ride is flagged as motorised, km/h. */
  vehicleSpeedKmh: number
  vehicleWindowMin: number
  /** Track start further than this from the official start means the wrong ride or a wrong clock, minutes. */
  maxStartOffsetMin: number
  /** Minutes after the official start at which the start control closes (default 60). */
  startCloseMin?: number
  /** Minutes before a control opens that a rider may be seen leaving it (default 1). */
  controlOpenGraceMin?: number
  /**
   * Second, longer vehicle test (default 40 km/h over 30 min): flagged only
   * when the stretch is also `vehicleLongFactor` (default 1.5) times faster
   * than this rider moves over the whole ride, so a fast group is not a car.
   */
  vehicleLongSpeedKmh?: number
  vehicleLongWindowMin?: number
  vehicleLongFactor?: number
  /**
   * Points further apart than this are "sparse" (default 250 m): route
   * distance between them beyond the straight line counts as unproven and
   * is added to the short gaps held to `maxTotalGapKm`.
   */
  sparseHopM?: number
  /**
   * Third vehicle test (default 38 km/h): the speed the rider moves at over
   * the whole ride, stops left out. Above this it is not a bicycle, however
   * evenly the speed is held (a car driven at 44 km/h all day).
   */
  vehicleMovingSpeedKmh?: number
}

export type Verdict =
  /** Every check passed: the ride can be made final without a person. */
  | 'validated'
  /** At least one exception needs an organizer. Each one carries its reason. */
  | 'review'
  /** The file could not be used at all (no points, no times, not a recording). */
  | 'unreadable'

export type ExceptionCode =
  | 'no_points'
  | 'no_timestamps'
  | 'route_not_recording'
  | 'clock_irregular'
  | 'wrong_day'
  | 'clock_shift'
  | 'not_on_route'
  | 'start_not_recorded'
  | 'early_start'
  | 'late_start'
  | 'control_missed'
  | 'control_early'
  | 'control_late'
  | 'controls_out_of_order'
  | 'route_gap_unrecorded'
  | 'route_gap_shortcut'
  | 'route_gap_detour'
  | 'route_gaps_total'
  | 'wrong_direction'
  | 'finish_not_reached'
  | 'over_time_limit'
  | 'submitted_time_differs'
  | 'vehicle_speed'
  | 'control_location_off_route'
  | 'small_gaps'
  | 'late_departure'
  | 'coarse_route_line'
  | 'gps_glitch'
  | 'unsupported_event'
  /** The speed is too even to be a ride: a planned route with invented times. */
  | 'synthetic_track'
  /** Points too far apart to show which roads were ridden. */
  | 'sparse_recording'
  /** The parser reports the file damaged or altered (checksum, broken data). */
  | 'file_damaged'
  /** Something else the parser noticed, passed on as a note. */
  | 'file_warning'
  /** Road ridden, but not in the order of the route (ahead first, back for the rest later). */
  | 'route_out_of_order'
  /** `RideSpec.controlsKnown` is false: there is no control list to judge the ride on. */
  | 'controls_unknown'
  /** The route line jumps from one place to another (an alternate start on a route that is not a loop). */
  | 'route_line_broken'
  /** The ride as given contradicts itself (a control with no distance, a route far from the declared length, the wrong time-limit band). */
  | 'ride_data_inconsistent'

export interface ValidationException {
  code: ExceptionCode
  /** 'blocker' stops automatic validation; 'note' is shown but does not. */
  severity: 'blocker' | 'note'
  /** One plain sentence an organizer can agree or disagree with. */
  message: string
  /** Where on the route it happened, km from the ride's start. */
  km?: number
  /** When it happened, epoch ms. */
  at?: number
  /**
   * Index into `ValidationResult.passages` when the exception is about one
   * control. Not an index into the caller's `RideSpec.controls`: the engine
   * sorts controls by distance and adds a start or finish that is missing.
   * Use the passage's `sourceIndex` or `id` to get back to the caller's list.
   */
  controlIndex?: number
}

export type PassageStatus =
  /** Seen at the control inside its window. */
  | 'ok'
  /** Left before the control opened. */
  | 'early'
  /** Arrived after the control closed. */
  | 'late'
  /** The track never shows the rider there. */
  | 'missed'

export interface ControlPassage {
  name: string
  km: number
  /** Window, epoch ms. */
  openAt: number
  closeAt: number
  /** First and last moment the track shows the rider at the control, epoch ms. */
  arrivedAt: number | null
  departedAt: number | null
  /** The time credited on the card: departure for the start, arrival elsewhere. */
  passageAt: number | null
  status: PassageStatus
  /** Closest the track came to the control's coordinates, metres. Null without coordinates. */
  closestM: number | null
  /** 'at_control': seen within the radius. 'on_route': time taken from passing its distance on the route. */
  basis: 'at_control' | 'on_route' | null
  /**
   * Where this control sits in the caller's `RideSpec.controls`; null for a
   * start or finish the engine added because the list had none. Passages are
   * in ride order, which need not be the caller's order.
   */
  sourceIndex?: number | null
  /** The control's `id` (`event_controls.id`) when the caller gave one. */
  id?: string
}

export interface ValidationStats {
  /** Points in the file / points with a time. */
  points: number
  timedPoints: number
  /** Distance of the recording, km. */
  trackKm: number
  /** Kilometres of route the track provably covers. */
  coveredKm: number
  routeKm: number
  /** Furthest the rider strayed from the route line, metres. */
  maxOffRouteM: number
  /** Longest silence between two points, minutes. */
  longestSilenceMin: number
  firstPointAt: number | null
  lastPointAt: number | null
}

export interface ValidationResult {
  verdict: Verdict
  /** One line for a list view, e.g. "Validated: 203.4 km in 10:26, 5 of 5 controls in their windows". */
  summary: string
  /** Elapsed minutes from the official start to arrival at the finish, when a finish was seen. */
  elapsedMin: number | null
  finishAt: number | null
  /** ACP limit for this ride, minutes. */
  limitMin: number
  passages: ControlPassage[]
  /** Blockers first, then notes, each in route order. */
  exceptions: ValidationException[]
  stats: ValidationStats
  /** Bumped whenever the rules change, so stored verdicts can be told apart. */
  validatorVersion: string
}

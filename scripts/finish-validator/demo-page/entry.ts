/**
 * Everything the standalone try-it page needs from the validator, bundled
 * into one browser script by build.mjs. The page runs the same code as the
 * site: nothing here is reimplemented.
 */
export {
  createTorontoDate,
  formatControlTime,
  getNominalDistanceForRouteLength,
  overallLimitMinutes,
} from '@/lib/brmTimes'
export { transformControlsForRide } from '@/lib/controlPoints'
export { haversineMeters } from '@/lib/geo'
export { parseTrackFile, mergeTracks } from '@/lib/finish-validator/parse-track'
export {
  buildRouteLine,
  pointAtKm,
  routeForRide,
  routeLengthKm,
  RouteIndex,
} from '@/lib/finish-validator/route'
export {
  controlsAlong,
  makeLoopRoute,
  makeOutAndBackRoute,
  simulateRide,
  toGpx,
} from '@/lib/finish-validator/simulate'
export {
  DEFAULT_OPTIONS,
  VALIDATOR_VERSION,
  formatDuration,
  validateRide,
} from '@/lib/finish-validator/validate'

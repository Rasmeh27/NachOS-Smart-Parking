import { wrapAngle } from './geometry2d'
import { VEHICLE, type PathPoint } from './pathPlanner'

export interface TimedPoint extends PathPoint {
  t: number
  /** Distancia recorrida con signo (reversa resta). */
  travel: number
  speed: number
  steer: number
}

export interface TimedPath {
  points: TimedPoint[]
  duration: number
}

export interface SpeedLimits {
  cruise: number
  turn: number
  reverse: number
  accel: number
  gearPause: number
}

export const DEFAULT_SPEED: SpeedLimits = { cruise: 7.5, turn: 4.2, reverse: 2.6, accel: 4.2, gearPause: 0.22 }

/** Perfil de velocidad con frenado previo a curvas, cambios de marcha y parada final. */
export function timePath(path: PathPoint[], limits: SpeedLimits = DEFAULT_SPEED): TimedPath {
  if (path.length < 2) return { points: [], duration: 0 }
  const n = path.length
  const gaps = path.map((p, i) => (i === 0 ? 0 : Math.hypot(p.x - path[i - 1]!.x, p.y - path[i - 1]!.y)))
  const cap = path.map((p, i) => {
    if (i === 0 || i === n - 1 || path[i + 1]!.gear !== p.gear) return 0
    if (p.gear === -1) return limits.reverse
    const sharpness = Math.min(1, Math.abs(p.curvature) * VEHICLE.minRadius)
    return limits.cruise + (limits.turn - limits.cruise) * sharpness
  })
  const speed = [...cap]
  for (let i = 1; i < n; i++) speed[i] = Math.min(speed[i]!, Math.sqrt(speed[i - 1]! ** 2 + 2 * limits.accel * gaps[i]!))
  for (let i = n - 2; i >= 0; i--) {
    speed[i] = Math.min(speed[i]!, Math.sqrt(speed[i + 1]! ** 2 + 2 * limits.accel * 0.85 * gaps[i + 1]!))
  }

  const points: TimedPoint[] = []
  let t = 0
  let travel = 0
  for (let i = 0; i < n; i++) {
    const p = path[i]!
    if (i > 0) {
      const mean = Math.max(0.12, (speed[i]! + speed[i - 1]!) / 2)
      t += gaps[i]! / mean
      travel += gaps[i]! * p.gear
    }
    points.push({ ...p, t, travel, speed: speed[i]! * p.gear, steer: 0 })
    if (i < n - 1 && i > 0 && path[i + 1]!.gear !== p.gear) {
      t += limits.gearPause
      points.push({ ...p, gear: path[i + 1]!.gear, curvature: path[i + 1]!.curvature, t, travel, speed: 0, steer: 0 })
    }
  }
  // El volante no salta de tope a tope: se suaviza la direccion en el tiempo
  const raw = points.map((p) => Math.atan(p.curvature * VEHICLE.wheelbase))
  const window = 0.22
  points.forEach((p, i) => {
    let sum = 0
    let weight = 0
    for (let j = i; j >= 0 && p.t - points[j]!.t <= window; j--) {
      sum += raw[j]!
      weight++
    }
    for (let j = i + 1; j < points.length && points[j]!.t - p.t <= window; j++) {
      sum += raw[j]!
      weight++
    }
    p.steer = sum / weight
  })
  return { points, duration: t }
}

/** Ajusta la duracion sin cambiar la forma: la usa la demo guionizada. */
export function fitDuration(path: TimedPath, seconds: number): TimedPath {
  if (path.duration === 0) return path
  const k = seconds / path.duration
  return { duration: seconds, points: path.points.map((p) => ({ ...p, t: p.t * k, speed: p.speed / k })) }
}

export function sampleTimed(path: TimedPath, t: number): TimedPoint {
  const { points } = path
  const last = points[points.length - 1]!
  if (t <= 0) return points[0]!
  if (t >= path.duration) return last
  let low = 0
  let high = points.length - 1
  while (high - low > 1) {
    const mid = (low + high) >> 1
    if (points[mid]!.t <= t) low = mid
    else high = mid
  }
  const a = points[low]!
  const b = points[high]!
  const span = b.t - a.t
  const k = span < 1e-6 ? 1 : (t - a.t) / span
  const mix = (from: number, to: number) => from + (to - from) * k
  return {
    x: mix(a.x, b.x),
    y: mix(a.y, b.y),
    heading: a.heading + wrapAngle(b.heading - a.heading) * k,
    gear: b.gear,
    curvature: b.curvature,
    t,
    travel: mix(a.travel, b.travel),
    speed: mix(a.speed, b.speed),
    steer: mix(a.steer, b.steer),
  }
}

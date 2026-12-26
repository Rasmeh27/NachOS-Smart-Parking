import { describe, expect, it } from 'vitest'
import { site } from '@/config/site'
import { wrapAngle } from './geometry2d'
import { collides, VEHICLE, type PathPoint } from './pathPlanner'
import { timePath, sampleTimed } from './timedPath'
import { spotPose, TrafficPlanner } from './trafficPlanner'

const planner = new TrafficPlanner(site)

function expectDrivable(path: PathPoint[], parked: ReturnType<typeof spotPose>[]) {
  const world = planner.world(parked)
  const gate = site.traffic.entry[0]
  for (let i = 0; i < path.length; i++) {
    const p = path[i]!
    // El tramo recto del portal queda fuera del recinto por diseno
    if (p.x > gate) expect(collides(p, world, 0), `choque en ${p.x.toFixed(2)}, ${p.y.toFixed(2)}`).toBe(false)
    if (i === 0) continue
    const q = path[i - 1]!
    const step = Math.hypot(p.x - q.x, p.y - q.y)
    expect(step).toBeLessThan(0.75)
    if (step > 0.05) expect(Math.abs(wrapAngle(p.heading - q.heading)) / step).toBeLessThan(1 / VEHICLE.minRadius + 0.05)
  }
}

describe.each(site.spots.map((spot) => [spot.id, spot] as const))('maniobras de %s con el resto ocupado', (_, spot) => {
  const others = site.spots.filter((other) => other !== spot).map((other) => spotPose(other))

  it('entra sin chocar y queda centrado', () => {
    const goal = spotPose(spot)
    const maneuver = planner.arrival(goal, others)
    expect(maneuver).not.toBeNull()
    const { path, reversed } = maneuver!
    expectDrivable(path, others)
    const last = path[path.length - 1]!
    expect(Math.hypot(last.x - goal.x, last.y - goal.y)).toBeLessThan(0.06)
    expect(Math.abs(wrapAngle(last.heading - goal.heading - (reversed ? Math.PI : 0)))).toBeLessThan(0.02)
    expect(last.gear).toBe(reversed ? -1 : 1)
    const gearChanges = path.filter((p, i) => i > 0 && p.gear !== path[i - 1]!.gear).length
    expect(gearChanges).toBeLessThanOrEqual(4)
    console.info(`${spot.id}: ${reversed ? 'reversa' : 'frente'}, ${gearChanges} cambios, ${timePath(path).duration.toFixed(1)} s`)
  })

  it('sale hacia la calle sin chocar, empezando en reversa', () => {
    const path = planner.departure(spotPose(spot), others)
    expect(path).not.toBeNull()
    expectDrivable(path!, others)
    expect(path![1]!.gear).toBe(-1)
    expect(path![path!.length - 1]!.x).toBeLessThan(site.traffic.exit[0] - 7)
  })
})

it('el perfil de tiempo es creciente y termina detenido', () => {
  const timed = timePath(planner.arrival(spotPose(site.spots[2]!), [])!.path)
  for (let i = 1; i < timed.points.length; i++) expect(timed.points[i]!.t).toBeGreaterThanOrEqual(timed.points[i - 1]!.t)
  expect(timed.duration).toBeGreaterThan(5)
  expect(timed.duration).toBeLessThan(12)
  expect(sampleTimed(timed, timed.duration + 1).speed).toBeCloseTo(0)
})

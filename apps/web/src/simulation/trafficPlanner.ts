import type { SiteConfig, SpotConfig } from '@/types/site'
import { compassToHeading, wrapAngle, type Box2, type OrientedRect, type Pose } from './geometry2d'
import { obstaclesFromBoxes, planPath, vehicleRect, type PathPoint, type Plan, type World } from './pathPlanner'

const toBox = (rect: { x: [number, number]; z: [number, number] }): Box2 => ({
  minX: rect.x[0],
  maxX: rect.x[1],
  minY: rect.z[0],
  maxY: rect.z[1],
})

export function spotPose(spot: SpotConfig, options: { reversed?: boolean; lateral?: number; skewDeg?: number } = {}): Pose {
  const base = compassToHeading(spot.rotationDeg)
  const heading = base + (options.reversed ? Math.PI : 0) + ((options.skewDeg ?? 0) * Math.PI) / 180
  const lateral = options.lateral ?? 0
  return { x: spot.position[0] - Math.sin(base) * lateral, y: spot.position[1] + Math.cos(base) * lateral, heading }
}

export class TrafficPlanner {
  private readonly fixed: OrientedRect[]
  private readonly drivable: Box2[]
  private readonly cache = new Map<string, Plan | null>()

  constructor(private readonly site: SiteConfig) {
    this.drivable = site.traffic.drivable.map(toBox)
    const lamps = site.props.lamps.map(({ position: [x, z] }) => ({ minX: x - 0.15, maxX: x + 0.15, minY: z - 0.15, maxY: z + 0.15 }))
    this.fixed = obstaclesFromBoxes([
      ...site.buildings.map((building) => toBox(building.footprint)),
      ...site.ground.sidewalks.map(toBox),
      ...site.ground.planters.map(toBox),
      ...lamps,
    ])
  }

  world(parked: Pose[]): World {
    return { drivable: this.drivable, obstacles: [...this.fixed, ...parked.map((pose) => vehicleRect(pose))] }
  }

  get entry(): Pose {
    const [x, y, deg] = this.site.traffic.entry
    return { x, y, heading: compassToHeading(deg) }
  }

  get exit(): Pose {
    const [x, y, deg] = this.site.traffic.exit
    return { x, y, heading: compassToHeading(deg) }
  }

  private plan(from: Pose, to: Pose, parked: Pose[], finalStraight: number, finalGear: 1 | -1): Plan | null {
    const key = JSON.stringify([from, to, parked, finalStraight, finalGear], (_, value) =>
      typeof value === 'number' ? Math.round(value * 100) : value,
    )
    const known = this.cache.get(key)
    if (known !== undefined) return known
    const plan = planPath(from, to, this.world(parked), { finalStraight, finalGear })
    this.cache.set(key, plan)
    return plan
  }

  /** Compara entrar de frente y en reversa; la reversa solo gana si ahorra maniobras. */
  private park(from: Pose, spot: Pose, parked: Pose[]): Maneuver | null {
    const turned = { ...spot, heading: wrapAngle(spot.heading + Math.PI) }
    const front = this.plan(from, spot, parked, 1.1, 1)
    const back = this.plan(from, turned, parked, 1.1, -1)
    if (front && (!back || front.cost <= back.cost + 3)) return { path: front.path, reversed: false }
    return back && { path: back.path, reversed: true }
  }

  /** Ruta desde la calle, incluido el tramo recto del portal. */
  arrival(spot: Pose, parked: Pose[]): Maneuver | null {
    const maneuver = this.park(this.entry, spot, parked)
    return maneuver && { ...maneuver, path: [...straight(this.entry, -6, 0), ...maneuver.path] }
  }

  relocation(from: Pose, spot: Pose, parked: Pose[]): Maneuver | null {
    return this.park(from, spot, parked)
  }

  departure(from: Pose, parked: Pose[]): PathPoint[] | null {
    const plan = this.plan(from, this.exit, parked, 0, 1)
    return plan && [...plan.path, ...straight(this.exit, 0, 8).slice(1)]
  }
}

export interface Maneuver {
  path: PathPoint[]
  /** El vehiculo queda con la nariz hacia el patio. */
  reversed: boolean
}

function straight(pose: Pose, from: number, to: number): PathPoint[] {
  const steps = Math.round(Math.abs(to - from) / 0.5)
  return Array.from({ length: steps + (to === 0 ? 0 : 1) }, (_, i) => {
    const d = from + ((to - from) * i) / steps
    return { x: pose.x + Math.cos(pose.heading) * d, y: pose.y + Math.sin(pose.heading) * d, heading: pose.heading, gear: 1, curvature: 0 }
  })
}

import { boxToRect, rectsOverlap, wrapAngle, type Box2, type OrientedRect, type Pose } from './geometry2d'

/** Vehiculo de referencia, algo mayor que los modelos para dejar holgura. */
export const VEHICLE = {
  length: 4.75,
  width: 1.92,
  wheelbase: 2.7,
  /** Distancia del eje trasero al centro geometrico. */
  rearToCenter: 1.36,
  minRadius: 4.4,
}

export interface PathPoint extends Pose {
  /** 1 = avance, -1 = reversa. */
  gear: 1 | -1
  /** Curvatura con signo en 1/m. */
  curvature: number
}

export interface World {
  drivable: Box2[]
  obstacles: OrientedRect[]
}

/** Obstaculo con la trigonometria resuelta: la comprobacion se repite cientos de miles de veces. */
interface Block {
  x: number
  y: number
  c: number
  s: number
  l: number
  w: number
  reach: number
}

const blockCache = new WeakMap<OrientedRect[], Block[]>()
function blocksOf(obstacles: OrientedRect[]): Block[] {
  let blocks = blockCache.get(obstacles)
  if (!blocks) {
    blocks = obstacles.map((o) => ({
      x: o.x,
      y: o.y,
      c: Math.cos(o.heading),
      s: Math.sin(o.heading),
      l: o.length / 2,
      w: o.width / 2,
      reach: Math.hypot(o.length, o.width) / 2,
    }))
    blockCache.set(obstacles, blocks)
  }
  return blocks
}

const STEP = 0.25
const PRIMITIVE = 0.75
const CELL = 0.45
const HEADINGS = 64
const KAPPA = 1 / VEHICLE.minRadius
const STEERS = [-KAPPA, -KAPPA / 2, 0, KAPPA / 2, KAPPA]
const MAX_EXPANSIONS = 70000
/** Prioriza llegar pronto a una maniobra buena frente a demostrar que es la optima. */
const GREED = 1.35

/** La referencia cinematica es el eje trasero; hacia fuera se usa el centro del vehiculo. */
const toRear = (center: Pose): Pose => ({
  x: center.x - Math.cos(center.heading) * VEHICLE.rearToCenter,
  y: center.y - Math.sin(center.heading) * VEHICLE.rearToCenter,
  heading: center.heading,
})
const toCenter = <T extends Pose>(rear: T): T => ({
  ...rear,
  x: rear.x + Math.cos(rear.heading) * VEHICLE.rearToCenter,
  y: rear.y + Math.sin(rear.heading) * VEHICLE.rearToCenter,
})

export function vehicleRect(center: Pose, margin = 0): OrientedRect {
  return { ...center, length: VEHICLE.length + margin * 2, width: VEHICLE.width + margin * 2 }
}

export function collides(center: Pose, world: World, margin = 0.05): boolean {
  const c = Math.cos(center.heading)
  const s = Math.sin(center.heading)
  const l = VEHICLE.length / 2 + margin
  const w = VEHICLE.width / 2 + margin
  for (let i = 0; i < 4; i++) {
    const a = i < 2 ? l : -l
    const b = i % 2 === 0 ? w : -w
    const x = center.x + c * a - s * b
    const y = center.y + s * a + c * b
    let inside = false
    for (const box of world.drivable) {
      if (x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY) {
        inside = true
        break
      }
    }
    if (!inside) return true
  }
  const reach = Math.hypot(l, w)
  for (const block of blocksOf(world.obstacles)) {
    const dx = block.x - center.x
    const dy = block.y - center.y
    const far = reach + block.reach
    if (dx * dx + dy * dy > far * far) continue
    // Ejes separadores de ambos rectangulos
    const cc = Math.abs(c * block.c + s * block.s)
    const cs = Math.abs(c * block.s - s * block.c)
    if (Math.abs(dx * c + dy * s) > l + block.l * cc + block.w * cs) continue
    if (Math.abs(dy * c - dx * s) > w + block.l * cs + block.w * cc) continue
    if (Math.abs(dx * block.c + dy * block.s) > block.l + l * cc + w * cs) continue
    if (Math.abs(dy * block.c - dx * block.s) > block.w + l * cs + w * cc) continue
    return true
  }
  return false
}

function advance(pose: Pose, curvature: number, distance: number): Pose {
  if (Math.abs(curvature) < 1e-6) {
    return { x: pose.x + Math.cos(pose.heading) * distance, y: pose.y + Math.sin(pose.heading) * distance, heading: pose.heading }
  }
  const heading = pose.heading + curvature * distance
  return {
    x: pose.x + (Math.sin(heading) - Math.sin(pose.heading)) / curvature,
    y: pose.y - (Math.cos(heading) - Math.cos(pose.heading)) / curvature,
    heading: wrapAngle(heading),
  }
}

/** Recorre un arco en pasos cortos; devuelve null si choca. */
function trace(from: Pose, curvature: number, gear: 1 | -1, length: number, world: World): PathPoint[] | null {
  const points: PathPoint[] = []
  const steps = Math.max(1, Math.ceil(length / STEP))
  for (let i = 1; i <= steps; i++) {
    const pose = advance(from, curvature, (gear * length * i) / steps)
    if (collides(toCenter(pose), world)) return null
    points.push({ ...pose, gear, curvature })
  }
  return points
}

const mod2pi = (angle: number) => {
  const a = angle % (Math.PI * 2)
  return a < 0 ? a + Math.PI * 2 : a
}

/** Curva de Dubins mas corta (solo avance) que conecta dos poses sin chocar. */
function dubins(from: Pose, to: Pose, world: World): PathPoint[] | null {
  const radius = VEHICLE.minRadius
  const dx = (to.x - from.x) / radius
  const dy = (to.y - from.y) / radius
  const d = Math.hypot(dx, dy)
  const theta = Math.atan2(dy, dx)
  const a = mod2pi(from.heading - theta)
  const b = mod2pi(to.heading - theta)
  const sa = Math.sin(a)
  const sb = Math.sin(b)
  const ca = Math.cos(a)
  const cb = Math.cos(b)
  const cab = Math.cos(a - b)
  type Word = { kinds: [number, number, number]; lengths: [number, number, number] }
  const words: Word[] = []

  const lsl = 2 + d * d - 2 * cab + 2 * d * (sa - sb)
  if (lsl >= 0) {
    const t = Math.atan2(cb - ca, d + sa - sb)
    words.push({ kinds: [1, 0, 1], lengths: [mod2pi(-a + t), Math.sqrt(lsl), mod2pi(b - t)] })
  }
  const rsr = 2 + d * d - 2 * cab + 2 * d * (sb - sa)
  if (rsr >= 0) {
    const t = Math.atan2(ca - cb, d - sa + sb)
    words.push({ kinds: [-1, 0, -1], lengths: [mod2pi(a - t), Math.sqrt(rsr), mod2pi(-b + t)] })
  }
  const lsr = -2 + d * d + 2 * cab + 2 * d * (sa + sb)
  if (lsr >= 0) {
    const p = Math.sqrt(lsr)
    const t = Math.atan2(-ca - cb, d + sa + sb) - Math.atan2(-2, p)
    words.push({ kinds: [1, 0, -1], lengths: [mod2pi(-a + t), p, mod2pi(-mod2pi(b) + t)] })
  }
  const rsl = d * d - 2 + 2 * cab - 2 * d * (sa + sb)
  if (rsl >= 0) {
    const p = Math.sqrt(rsl)
    const t = Math.atan2(ca + cb, d - sa - sb) - Math.atan2(2, p)
    words.push({ kinds: [-1, 0, 1], lengths: [mod2pi(a - t), p, mod2pi(b - t)] })
  }
  words.sort((m, n) => m.lengths.reduce((s, v) => s + v, 0) - n.lengths.reduce((s, v) => s + v, 0))

  for (const word of words) {
    if (word.lengths[0] > Math.PI * 1.2 || word.lengths[2] > Math.PI * 1.2) continue
    const points: PathPoint[] = []
    let pose = from
    let valid = true
    for (let i = 0; i < 3; i++) {
      const length = word.lengths[i]! * radius
      if (length < 1e-4) continue
      const curvature = word.kinds[i]! / radius
      const segment = trace(pose, curvature, 1, length, world)
      if (!segment) {
        valid = false
        break
      }
      points.push(...segment)
      pose = advance(pose, curvature, length)
    }
    if (valid && Math.hypot(pose.x - to.x, pose.y - to.y) < 0.05) return points
  }
  return null
}

/** Distancia libre de obstaculos a la meta (Dijkstra en rejilla), como heuristica. */
function distanceField(goal: Pose, world: World) {
  const minX = Math.min(...world.drivable.map((box) => box.minX))
  const maxX = Math.max(...world.drivable.map((box) => box.maxX))
  const minY = Math.min(...world.drivable.map((box) => box.minY))
  const maxY = Math.max(...world.drivable.map((box) => box.maxY))
  const cols = Math.ceil((maxX - minX) / CELL) + 1
  const rows = Math.ceil((maxY - minY) / CELL) + 1
  const field = new Float32Array(cols * rows).fill(Infinity)
  const blocked = new Uint8Array(cols * rows)
  const probe = 0.9
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = minX + c * CELL
      const y = minY + r * CELL
      const free = world.drivable.some((box) => x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY)
      const point: OrientedRect = { x, y, heading: 0, length: probe, width: probe }
      if (!free || world.obstacles.some((obstacle) => rectsOverlap(point, obstacle))) blocked[r * cols + c] = 1
    }
  }
  const index = (x: number, y: number) => {
    const c = Math.min(cols - 1, Math.max(0, Math.round((x - minX) / CELL)))
    const r = Math.min(rows - 1, Math.max(0, Math.round((y - minY) / CELL)))
    return r * cols + c
  }
  const start = index(goal.x, goal.y)
  field[start] = 0
  const heap = new MinHeap<number>()
  heap.push(start, 0)
  while (heap.size > 0) {
    const { value: at, priority } = heap.pop()!
    if (priority > field[at]!) continue
    const r = Math.floor(at / cols)
    const c = at % cols
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        const nr = r + dr
        const nc = c + dc
        if ((dr === 0 && dc === 0) || nr < 0 || nc < 0 || nr >= rows || nc >= cols) continue
        const next = nr * cols + nc
        if (blocked[next]) continue
        const cost = priority + CELL * Math.hypot(dr, dc)
        if (cost < field[next]! - 1e-6) {
          field[next] = cost
          heap.push(next, cost)
        }
      }
    }
  }
  return (x: number, y: number) => {
    const value = field[index(x, y)]!
    return Number.isFinite(value) ? value : Math.hypot(x - goal.x, y - goal.y) * 1.5
  }
}

class MinHeap<T> {
  private readonly items: { value: T; priority: number }[] = []
  get size() {
    return this.items.length
  }
  push(value: T, priority: number) {
    const items = this.items
    items.push({ value, priority })
    let i = items.length - 1
    while (i > 0) {
      const parent = (i - 1) >> 1
      if (items[parent]!.priority <= items[i]!.priority) break
      ;[items[parent], items[i]] = [items[i]!, items[parent]!]
      i = parent
    }
  }
  pop() {
    const items = this.items
    const top = items[0]
    const last = items.pop()
    if (items.length > 0 && last) {
      items[0] = last
      let i = 0
      for (;;) {
        const l = i * 2 + 1
        const r = l + 1
        let best = i
        if (l < items.length && items[l]!.priority < items[best]!.priority) best = l
        if (r < items.length && items[r]!.priority < items[best]!.priority) best = r
        if (best === i) break
        ;[items[best], items[i]] = [items[i]!, items[best]!]
        i = best
      }
    }
    return top
  }
}

interface Node {
  pose: Pose
  gear: 1 | -1
  curvature: number
  cost: number
  parent: Node | null
  segment: PathPoint[]
}

export interface PlanOptions {
  /** Metros finales en linea recta antes de la meta, para quedar bien alineado. */
  finalStraight?: number
  /** Marcha del tramo final: -1 para estacionar en reversa. */
  finalGear?: 1 | -1
}

export interface Plan {
  path: PathPoint[]
  cost: number
}

/**
 * A* hibrido: explora arcos ejecutables por un coche real (avance y reversa) y remata con una curva de
 * Dubins. Toda pose del resultado fue comprobada contra los obstaculos.
 */
export function planPath(start: Pose, goal: Pose, world: World, options: PlanOptions = {}): Plan | null {
  const straight = options.finalStraight ?? 0
  const finalGear = options.finalGear ?? 1
  const goalRear = toRear(goal)
  const approach = advance(goalRear, 0, -straight * finalGear)
  const startRear = toRear(start)
  if (collides(start, world, 0) || collides(goal, world, 0)) return null
  const finish = straight > 0 ? trace(approach, 0, finalGear, straight, world) : []
  if (!finish) return null

  const field = distanceField(approach, world)
  /** Distancia que falta, o el arco minimo para corregir el rumbo si es mayor. */
  const heuristic = (x: number, y: number, heading: number) =>
    Math.max(field(x, y), Math.abs(wrapAngle(heading - approach.heading)) * VEHICLE.minRadius)
  const key = (pose: Pose, gear: number) => {
    const h = Math.round((mod2pi(pose.heading) / (Math.PI * 2)) * HEADINGS) % HEADINGS
    return (((Math.round(pose.x / CELL) + 512) * 1024 + Math.round(pose.y / CELL) + 512) * HEADINGS + h) * 2 + (gear === 1 ? 1 : 0)
  }
  /** En reversa se recorre al reves la curva de avance que une la meta con el nodo. */
  const connect = (pose: Pose): PathPoint[] | null => {
    if (finalGear === 1) return dubins(pose, approach, world)
    const forward = dubins(approach, pose, world)
    if (!forward) return null
    const poses: PathPoint[] = [{ ...approach, gear: -1, curvature: forward[0]?.curvature ?? 0 }, ...forward]
    return poses
      .slice(0, -1)
      .reverse()
      .map((point) => ({ ...point, gear: -1 }))
  }
  const best = new Map<number, number>()
  const heap = new MinHeap<Node>()
  heap.push({ pose: startRear, gear: 1, curvature: 0, cost: 0, parent: null, segment: [] }, GREED * heuristic(startRear.x, startRear.y, startRear.heading))

  for (let expansions = 0; heap.size > 0 && expansions < MAX_EXPANSIONS; expansions++) {
    const node = heap.pop()!.value
    const id = key(node.pose, node.gear)
    if ((best.get(id) ?? Infinity) <= node.cost) continue
    best.set(id, node.cost)

    const remaining = heuristic(node.pose.x, node.pose.y, node.pose.heading)
    if (expansions === 0 || remaining < 9 || expansions % 12 === 0) {
      const shot = connect(node.pose)
      const length = shot ? shot.length * STEP : Infinity
      if (shot && length < remaining * 1.5 + 3.5) {
        const cost = node.cost + length * (finalGear === 1 ? 1 : 1.35) + (node.gear === finalGear ? 0 : 2.4)
        return { path: assemble(startRear, node, [...shot, ...finish]), cost }
      }
    }
    for (const gear of [1, -1] as const) {
      for (const curvature of STEERS) {
        const segment = trace(node.pose, curvature, gear, PRIMITIVE, world)
        if (!segment) continue
        const pose = segment[segment.length - 1]!
        const changed = node.parent !== null && gear !== node.gear
        const cost =
          node.cost +
          PRIMITIVE * (gear === 1 ? 1 : 1.35) +
          (changed ? 2.4 : 0) +
          Math.abs(curvature - node.curvature) * 1.2 +
          Math.abs(curvature) * 0.5
        if ((best.get(key(pose, gear)) ?? Infinity) <= cost) continue
        heap.push({ pose, gear, curvature, cost, parent: node, segment }, cost + GREED * heuristic(pose.x, pose.y, pose.heading))
      }
    }
  }
  return null
}

function assemble(start: Pose, node: Node, tail: PathPoint[]): PathPoint[] {
  const segments: PathPoint[][] = []
  for (let current: Node | null = node; current; current = current.parent) segments.unshift(current.segment)
  const rear = [...segments.flat(), ...tail]
  const first: PathPoint = { ...start, gear: rear[0]?.gear ?? 1, curvature: rear[0]?.curvature ?? 0 }
  return [first, ...rear].map(toCenter)
}

export const obstaclesFromBoxes = (boxes: Box2[]) => boxes.map(boxToRect)

import * as THREE from 'three'
import type {
  BalconyModule,
  BuildingConfig,
  EntranceModule,
  FacadeModule,
  FacadeSide,
  WindowModule,
} from '@/types/site'
import {
  boxAt,
  GeometryBucket,
  rectPath,
  rectShape,
  roundedRectShape,
  seededRandom,
  trianglesGeometry,
  trs,
} from '../geometry/kit'
import type { BuildingMaterialKey } from '../materials/surface'

type Bucket = GeometryBucket<BuildingMaterialKey>

const WALL = 0.22
const PARAPET = 0.85
const GLASS_Z = -0.15

export interface BuiltBuilding {
  geometries: Map<BuildingMaterialKey, THREE.BufferGeometry>
  /** Planta interior, visible solo cuando el edificio esta cortado. */
  interior: Map<BuildingMaterialKey, THREE.BufferGeometry>
  /** Relleno de los muros seccionados; se coloca a la altura del corte. */
  sectionCap: THREE.BufferGeometry
  /** Piso que acompana al corte para no ver el interior hueco. */
  sectionFloor: THREE.BufferGeometry
  height: number
}

/** Marco local de una fachada: +X hacia la derecha vista desde fuera, +Y arriba, +Z hacia fuera. */
export function facadeFrame(config: BuildingConfig, side: FacadeSide): { matrix: THREE.Matrix4; length: number } {
  const [x0, x1] = config.footprint.x
  const [z0, z1] = config.footprint.z
  const up = new THREE.Vector3(0, 1, 0)
  const basis = (right: [number, number], out: [number, number], ox: number, oz: number) =>
    new THREE.Matrix4()
      .makeBasis(new THREE.Vector3(right[0], 0, right[1]), up, new THREE.Vector3(out[0], 0, out[1]))
      .setPosition(ox, 0, oz)
  switch (side) {
    case 'south':
      return { matrix: basis([1, 0], [0, 1], x0, z1), length: x1 - x0 }
    case 'north':
      return { matrix: basis([-1, 0], [0, -1], x1, z0), length: x1 - x0 }
    case 'west':
      return { matrix: basis([0, 1], [-1, 0], x0, z0), length: z1 - z0 }
    case 'east':
      return { matrix: basis([0, -1], [1, 0], x1, z1), length: z1 - z0 }
  }
}

type SingleModule = Exclude<FacadeModule, { type: 'windowRow' }>

function expandModules(modules: FacadeModule[]): SingleModule[] {
  return modules.flatMap((item): SingleModule[] => {
    if (item.type !== 'windowRow') return [item]
    const { count, spacing, ...rest } = item
    return Array.from({ length: count }, (_, i) => ({ ...rest, type: 'window', at: item.at + spacing * i }))
  })
}

const floorsOf = (item: FacadeModule, total: number) =>
  item.floors ?? Array.from({ length: total }, (_, floor) => floor)

export function buildBuilding(config: BuildingConfig): BuiltBuilding {
  const bucket: Bucket = new GeometryBucket()
  const height = config.floors * config.floorHeight
  const top = height + PARAPET

  for (const side of ['north', 'south', 'east', 'west'] as const) {
    const { matrix, length } = facadeFrame(config, side)
    bucket.frame.copy(matrix)
    const modules = expandModules(config.facades[side] ?? [])
    buildFacadeWall(bucket, config, modules, length, top)
    for (const item of modules) {
      for (const floor of floorsOf(item, config.floors)) {
        const y = floor * config.floorHeight
        if (item.type === 'window') buildWindow(bucket, item, y)
        else if (item.type === 'balcony') buildBalcony(bucket, item, y, floor, config)
        else if (item.type === 'ac') buildCondenser(bucket, item.at, y + item.y, floor)
      }
      if (item.type === 'entrance') buildEntrance(bucket, item, config, top)
    }
    buildDownpipe(bucket, length - 0.28, top)
  }

  bucket.frame.identity()
  buildRoof(bucket, config, height)

  const plan = buildInteriorPlan(config, height)
  return { geometries: bucket.build(), ...plan, height: top }
}

/* ---------------------------------------------------------------- muros */

function buildFacadeWall(bucket: Bucket, config: BuildingConfig, modules: SingleModule[], length: number, top: number) {
  const shape = rectShape(0, length, 0, top)
  for (const item of modules) {
    for (const floor of floorsOf(item, config.floors)) {
      const y = floor * config.floorHeight
      if (item.type === 'window') {
        shape.holes.push(rectPath(item.at, item.at + item.width, y + item.sill, y + item.sill + item.height))
      } else if (item.type === 'balcony') {
        shape.holes.push(rectPath(item.at + 0.55, item.at + item.width - 0.55, y + 0.16, y + 2.3))
      } else if (item.type === 'entrance') {
        const mid = item.at + item.width / 2
        if (floor === 0) shape.holes.push(rectPath(mid - 0.72, mid + 0.72, 0.16, 2.35))
        else shape.holes.push(rectPath(mid - 0.42, mid + 0.42, y + 0.75, y + 2.15))
      }
    }
  }
  bucket.add('wall', new THREE.ExtrudeGeometry(shape, { depth: WALL, bevelEnabled: false }), trs(0, 0, -WALL))

  bucket.add('plinth', boxAt(0, length, 0, 0.34, 0, 0.035))
  // Cornisa y remate de la azotea
  bucket.add('trim', boxAt(-0.09, length + 0.09, top - 0.02, top + 0.09, -WALL - 0.07, 0.09))
  bucket.add('trim', boxAt(-0.05, length + 0.05, config.floors * config.floorHeight - 0.05, config.floors * config.floorHeight + 0.05, 0, 0.055))
}

function buildDownpipe(bucket: Bucket, x: number, top: number) {
  bucket.add('trim', new THREE.CylinderGeometry(0.045, 0.045, top - 0.7, 8), trs(x, (top - 0.7) / 2 + 0.05, 0.075))
  for (let y = 1.2; y < top - 1; y += 2.9) bucket.add('metal', boxAt(x - 0.07, x + 0.07, y, y + 0.035, 0, 0.13))
}

/* -------------------------------------------------------------- ventanas */

function buildGlazing(bucket: Bucket, x0: number, x1: number, y0: number, y1: number, mullions: number) {
  const f = 0.055
  const z0 = GLASS_Z - 0.02
  const z1 = GLASS_Z + 0.05
  bucket.add('glass', boxAt(x0, x1, y0, y1, GLASS_Z - 0.02, GLASS_Z))
  bucket.add('frame', boxAt(x0, x1, y0, y0 + f, z0, z1))
  bucket.add('frame', boxAt(x0, x1, y1 - f, y1, z0, z1))
  bucket.add('frame', boxAt(x0, x0 + f, y0, y1, z0, z1))
  bucket.add('frame', boxAt(x1 - f, x1, y0, y1, z0, z1))
  for (let i = 1; i <= mullions; i++) {
    const x = x0 + ((x1 - x0) * i) / (mullions + 1)
    bucket.add('frame', boxAt(x - f / 2, x + f / 2, y0, y1, z0, z1))
  }
}

function buildWindow(bucket: Bucket, item: WindowModule, y: number) {
  const x0 = item.at
  const x1 = item.at + item.width
  const y0 = y + item.sill
  const y1 = y0 + item.height
  buildGlazing(bucket, x0, x1, y0, y1, item.width > 2 ? 2 : item.width > 1 ? 1 : 0)
  bucket.add('trim', boxAt(x0 - 0.07, x1 + 0.07, y0 - 0.07, y0, -0.16, 0.075))

  if (item.grille || item.awning) {
    const step = 0.125
    const count = Math.max(2, Math.round(item.width / step))
    for (let i = 0; i <= count; i++) {
      const x = x0 + (item.width * i) / count
      bucket.add('metal', boxAt(x - 0.008, x + 0.008, y0, y1, 0.02, 0.036))
    }
    for (const t of [0.03, 0.35, 0.65, 0.97]) {
      const yy = y0 + item.height * t
      bucket.add('metal', boxAt(x0 - 0.03, x1 + 0.03, yy - 0.011, yy + 0.011, 0.034, 0.05))
    }
  }

  if (item.awning === 'slope') buildSlopeAwning(bucket, x0 - 0.18, x1 + 0.18, y1 + 0.3, 0.78, 0.62)
  if (item.awning === 'barrel') buildBarrelAwning(bucket, x0 - 0.2, x1 + 0.2, y1 + 0.36, 0.82, 0.86)
}

/* ---------------------------------------------------------------- toldos */

const AWNING_LIGHT = 1.06
const AWNING_DARK = 0.7

/** Faldon con ondas semicirculares y espesor propio. */
function valanceGeometry(width: number, drop: number): THREE.BufferGeometry {
  const waves = Math.max(3, Math.round(width / 0.2))
  const step = width / waves
  const shape = new THREE.Shape()
  shape.moveTo(0, 0).lineTo(0, -drop)
  for (let i = 0; i < waves; i++) {
    shape.quadraticCurveTo(step * (i + 0.5), -drop - step * 0.62, step * (i + 1), -drop)
  }
  shape.lineTo(width, 0).closePath()
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: 0.018, bevelEnabled: false, curveSegments: 4 })
  const count = geometry.attributes.position!.count
  geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3).fill(AWNING_DARK * 0.96), 3))
  return geometry
}

/** Superficie cerrada: cara superior, cara inferior desplazada y degradado de uso hacia el borde. */
function awningPanel(bucket: Bucket, corners: number[][], shades: number[]) {
  const thickness = 0.03
  const triangles = corners.length === 4 ? [0, 1, 2, 0, 2, 3] : [0, 1, 2]
  const upper = triangles.map((i) => corners[i]!)
  const lower = [...triangles].reverse().map((i) => {
    const [x, y, z] = corners[i]!
    return [x!, y! - thickness, z!]
  })
  bucket.add(
    'awning',
    trianglesGeometry(
      [...upper, ...lower],
      [...triangles.map((i) => shades[i]!), ...[...triangles].reverse().map((i) => shades[i]! * 0.8)],
    ),
  )
}

/** Costura en relieve siguiendo la pendiente. */
function awningSeam(bucket: Bucket, x: number, y0: number, z0: number, y1: number, z1: number) {
  const length = Math.hypot(y1 - y0, z1 - z0)
  const geometry = new THREE.BoxGeometry(0.022, 0.014, length)
  geometry.setAttribute(
    'color',
    new THREE.BufferAttribute(new Float32Array(geometry.attributes.position!.count * 3).fill(0.82), 3),
  )
  bucket.add('awning', geometry, trs(x, (y0 + y1) / 2 + 0.006, (z0 + z1) / 2, Math.atan2(y0 - y1, z1 - z0)))
}

function buildSlopeAwning(bucket: Bucket, x0: number, x1: number, yTop: number, depth: number, drop: number) {
  const y0 = yTop - drop
  awningPanel(
    bucket,
    [[x0, y0, depth], [x1, y0, depth], [x1, yTop, 0.02], [x0, yTop, 0.02]],
    [AWNING_DARK, AWNING_DARK, AWNING_LIGHT, AWNING_LIGHT],
  )
  awningPanel(bucket, [[x0, y0, 0.02], [x0, y0, depth], [x0, yTop, 0.02]], [0.8, AWNING_DARK, 0.95])
  awningPanel(bucket, [[x1, y0, depth], [x1, y0, 0.02], [x1, yTop, 0.02]], [AWNING_DARK, 0.8, 0.95])
  const seams = Math.max(1, Math.round((x1 - x0) / 0.8))
  for (let i = 0; i <= seams; i++) awningSeam(bucket, x0 + ((x1 - x0) * i) / seams, yTop, 0.02, y0, depth)
  bucket.add('awning', valanceGeometry(x1 - x0, 0.11), trs(x0, y0, depth - 0.018))
  bucket.add('awning', valanceGeometry(depth, 0.11), trs(x0, y0, 0, 0, -Math.PI / 2, 0))
  bucket.add('awning', valanceGeometry(depth, 0.11), trs(x1 - 0.018, y0, 0, 0, -Math.PI / 2, 0))
}

function buildBarrelAwning(bucket: Bucket, x0: number, x1: number, yTop: number, depth: number, drop: number) {
  const steps = 9
  const points = Array.from({ length: steps + 1 }, (_, i) => {
    const angle = (i / steps) * (Math.PI / 2)
    return { y: yTop - drop * (1 - Math.cos(angle)), z: 0.02 + (depth - 0.02) * Math.sin(angle), t: i / steps }
  })
  const shade = (t: number) => AWNING_LIGHT + (AWNING_DARK - AWNING_LIGHT) * t * t
  for (let i = 0; i < steps; i++) {
    const a = points[i]!
    const b = points[i + 1]!
    awningPanel(
      bucket,
      [[x0, b.y, b.z], [x1, b.y, b.z], [x1, a.y, a.z], [x0, a.y, a.z]],
      [shade(b.t), shade(b.t), shade(a.t), shade(a.t)],
    )
    for (const x of [x0, x1]) {
      const hub = [x, yTop - drop, 0.02]
      const face = x === x0 ? [hub, [x, b.y, b.z], [x, a.y, a.z]] : [hub, [x, a.y, a.z], [x, b.y, b.z]]
      awningPanel(bucket, face, [0.82, 0.78, 0.86])
    }
    for (const x of [x0, (x0 + x1) / 2, x1]) awningSeam(bucket, x, a.y, a.z, b.y, b.z)
  }
  bucket.add('awning', valanceGeometry(x1 - x0, 0.09), trs(x0, yTop - drop, depth - 0.018))
}

/** Toldo a tres aguas que cubre un balcon completo. */
function buildHipAwning(bucket: Bucket, x0: number, x1: number, yTop: number, depth: number, drop: number) {
  const inset = 0.62
  const y0 = yTop - drop
  const back = 0.02
  const front = depth
  awningPanel(
    bucket,
    [[x0, y0, front], [x1, y0, front], [x1 - inset, yTop, back], [x0 + inset, yTop, back]],
    [AWNING_DARK, AWNING_DARK, AWNING_LIGHT, AWNING_LIGHT],
  )
  awningPanel(bucket, [[x0, y0, back], [x0, y0, front], [x0 + inset, yTop, back]], [0.84, AWNING_DARK, AWNING_LIGHT])
  awningPanel(bucket, [[x1, y0, front], [x1, y0, back], [x1 - inset, yTop, back]], [AWNING_DARK, 0.84, AWNING_LIGHT])
  const seams = Math.max(2, Math.round((x1 - x0 - inset * 2) / 0.85))
  for (let i = 0; i <= seams; i++) {
    awningSeam(bucket, x0 + inset + ((x1 - x0 - inset * 2) * i) / seams, yTop, back, y0, front)
  }
  bucket.add('awning', valanceGeometry(x1 - x0, 0.13), trs(x0, y0, front - 0.018))
  bucket.add('awning', valanceGeometry(front, 0.13), trs(x0, y0, 0, 0, -Math.PI / 2, 0))
  bucket.add('awning', valanceGeometry(front, 0.13), trs(x1 - 0.018, y0, 0, 0, -Math.PI / 2, 0))
}

/* -------------------------------------------------------------- balcones */

function buildBalcony(bucket: Bucket, item: BalconyModule, y: number, floor: number, config: BuildingConfig) {
  const x0 = item.at
  const x1 = item.at + item.width
  const d = item.depth
  buildGlazing(bucket, x0 + 0.55, x1 - 0.55, y + 0.16, y + 2.3, 2)

  bucket.add('wall', boxAt(x0, x1, y - (floor === 0 ? 0 : 0.06), y + 0.14, 0, d))
  bucket.add('trim', boxAt(x0 - 0.03, x1 + 0.03, y + 0.14, y + 0.17, 0, d + 0.03))

  const solidHeight = item.rail === 'solidCorner' ? 1.08 : 0.98
  const pier = item.rail === 'solidCorner' ? 1.05 : 0.2
  // Antepechos macizos laterales y pilastras de esquina
  for (const [a, b] of [[x0, x0 + 0.13], [x1 - 0.13, x1]] as const) {
    bucket.add('wall', boxAt(a, b, y + 0.14, y + solidHeight, 0, d))
    bucket.add('trim', boxAt(a - 0.02, b + 0.02, y + solidHeight, y + solidHeight + 0.045, 0, d + 0.02))
  }
  const railFrom = x0 + pier
  const railTo = item.rail === 'solidCorner' ? x1 - 0.2 : x1 - pier
  bucket.add('wall', boxAt(x0, railFrom, y + 0.14, y + solidHeight, d - 0.13, d))
  bucket.add('trim', boxAt(x0 - 0.02, railFrom + 0.02, y + solidHeight, y + solidHeight + 0.045, d - 0.15, d + 0.02))
  bucket.add('wall', boxAt(railTo, x1, y + 0.14, y + solidHeight, d - 0.13, d))
  bucket.add('trim', boxAt(railTo - 0.02, x1 + 0.02, y + solidHeight, y + solidHeight + 0.045, d - 0.15, d + 0.02))

  if (item.rail === 'bars') {
    for (let i = 0; i < 5; i++) {
      const yy = y + 0.3 + i * 0.165
      bucket.add('metal', boxAt(railFrom, railTo, yy, yy + 0.028, d - 0.08, d - 0.052))
    }
    for (const x of [railFrom + 0.02, (railFrom + railTo) / 2, railTo - 0.02]) {
      bucket.add('metal', boxAt(x - 0.018, x + 0.018, y + 0.17, y + 1.0, d - 0.085, d - 0.048))
    }
  } else {
    const belly = item.rail === 'belly' ? 0.24 : 0.06
    const count = Math.round((railTo - railFrom) / 0.13)
    for (let i = 0; i <= count; i++) {
      const x = railFrom + ((railTo - railFrom) * i) / count
      const profile = [0, 0.18, 0.4, 0.62, 0.82, 1].map((t) => ({
        y: y + 0.2 + t * 0.8,
        z: d - 0.07 + belly * Math.sin(Math.min(1, t * 1.5) * Math.PI) * (1 - t * 0.4),
      }))
      for (let k = 0; k < profile.length - 1; k++) {
        const a = profile[k]!
        const b = profile[k + 1]!
        const length = Math.hypot(b.y - a.y, b.z - a.z)
        bucket.add(
          'metal',
          new THREE.BoxGeometry(0.014, length, 0.014),
          trs(x, (a.y + b.y) / 2, (a.z + b.z) / 2, Math.atan2(b.z - a.z, b.y - a.y)),
        )
      }
    }
    bucket.add('metal', boxAt(railFrom, railTo, y + 0.185, y + 0.215, d - 0.09, d - 0.05))
    bucket.add('metal', boxAt(railFrom, railTo, y + 0.99, y + 1.03, d - 0.1, d - 0.04))
  }

  // Un toldo por balcon, colgado bajo la losa del piso superior
  const y1 = y + config.floorHeight - 0.04
  buildHipAwning(bucket, x0 - 0.22, x1 + 0.22, y1, d + 0.42, 0.74)

  buildBalconyPlants(bucket, item, y, `${config.id}-${item.at}-${floor}`)
}

/** Macetas discretas: dan vida al balcon sin tapar la barandilla. */
function buildBalconyPlants(bucket: Bucket, item: BalconyModule, y: number, seed: string) {
  const random = seededRandom(seed)
  const pots = 1 + Math.floor(random() * 3)
  for (let i = 0; i < pots; i++) {
    const x = item.at + 0.5 + random() * (item.width - 1)
    const size = 0.1 + random() * 0.05
    bucket.add('door', new THREE.CylinderGeometry(size, size * 0.72, 0.22, 10), trs(x, y + 0.28, item.depth - 0.34))
  }
}

/* --------------------------------------------------------------- accesos */

function buildEntrance(bucket: Bucket, item: EntranceModule, config: BuildingConfig, top: number) {
  const x0 = item.at
  const x1 = item.at + item.width
  const mid = (x0 + x1) / 2
  // Franja verde agua de la caja de escaleras, con los mismos vanos que el muro
  const band = rectShape(x0, x1, 0, top + 0.28)
  band.holes.push(rectPath(mid - 0.72, mid + 0.72, 0.16, 2.35))
  for (let floor = 1; floor < config.floors; floor++) {
    const y = floor * config.floorHeight
    band.holes.push(rectPath(mid - 0.42, mid + 0.42, y + 0.75, y + 2.15))
  }
  bucket.add('teal', new THREE.ExtrudeGeometry(band, { depth: 0.09, bevelEnabled: false }))
  bucket.add('trim', boxAt(x0 - 0.05, x1 + 0.05, top + 0.28, top + 0.36, -WALL, 0.14))

  for (let floor = 1; floor < config.floors; floor++) {
    const y = floor * config.floorHeight
    buildGlazing(bucket, mid - 0.42, mid + 0.42, y + 0.75, y + 2.15, 0)
    for (let i = 1; i < 7; i++) {
      const yy = y + 0.75 + i * 0.2
      bucket.add('metal', boxAt(mid - 0.42, mid + 0.42, yy - 0.012, yy + 0.012, 0.02, 0.045))
    }
  }

  // Puerta retranqueada con reja
  bucket.add('dark', boxAt(mid - 0.72, mid + 0.72, 0.16, 2.35, -0.6, -0.5))
  bucket.add('door', boxAt(mid - 0.56, mid + 0.56, 0.16, 2.2, -0.2, -0.15))
  bucket.add('glass', boxAt(mid - 0.38, mid + 0.38, 1.1, 2.0, -0.15, -0.14))
  for (let i = 0; i <= 10; i++) {
    const x = mid - 0.68 + i * 0.136
    bucket.add('metal', boxAt(x - 0.01, x + 0.01, 0.18, 2.33, -0.02, 0.0))
  }
  for (const y of [0.22, 1.05, 2.28]) bucket.add('metal', boxAt(mid - 0.7, mid + 0.7, y, y + 0.045, -0.03, 0.01))
  bucket.add('metal', boxAt(mid + 0.5, mid + 0.56, 1.1, 1.24, 0.0, 0.05))

  // Escalones, marquesina y luminaria
  bucket.add('trim', boxAt(mid - 1.0, mid + 1.0, 0, 0.16, 0, 0.62))
  bucket.add('trim', boxAt(mid - 1.15, mid + 1.15, 0, 0.08, 0.6, 0.95))
  bucket.add('trim', boxAt(mid - 1.02, mid + 1.02, 2.5, 2.62, 0.05, 0.95))
  bucket.add('teal', boxAt(mid - 0.98, mid + 0.98, 2.42, 2.5, 0.09, 0.9))
  bucket.add('white', new THREE.SphereGeometry(0.09, 12, 8), trs(mid + 0.9, 2.05, 0.17))
  bucket.add('dark', boxAt(mid - 1.02, mid - 0.86, 1.25, 1.55, 0.09, 0.12))
}

/* --------------------------------------------------------- climatizacion */

function buildCondenser(bucket: Bucket, x: number, y: number, floor: number) {
  const w = 0.82
  const h = 0.58
  const z0 = 0.1
  const depth = 0.3
  const shell = new THREE.ExtrudeGeometry(roundedRectShape(w, h, 0.035), {
    depth,
    bevelEnabled: true,
    bevelSize: 0.012,
    bevelThickness: 0.012,
    bevelSegments: 2,
    curveSegments: 3,
  })
  bucket.add('white', shell, trs(x + w / 2, y + h / 2, z0))
  const cx = x + 0.31
  const cy = y + h / 2
  const front = z0 + depth + 0.013
  bucket.add('dark', new THREE.CircleGeometry(0.225, 24), trs(cx, cy, front))
  for (const r of [0.225, 0.16, 0.095]) {
    bucket.add('white', new THREE.TorusGeometry(r, 0.0075, 4, 24), trs(cx, cy, front + 0.008))
  }
  for (let i = 0; i < 4; i++) {
    bucket.add('white', new THREE.BoxGeometry(0.45, 0.009, 0.009), trs(cx, cy, front + 0.008, 0, 0, (i * Math.PI) / 4))
  }
  bucket.add('dark', new THREE.CylinderGeometry(0.045, 0.045, 0.02, 12), trs(cx, cy, front + 0.006, Math.PI / 2))
  for (let i = 0; i < 6; i++) {
    const yy = y + 0.12 + i * 0.065
    bucket.add('dark', boxAt(x + 0.62, x + 0.76, yy, yy + 0.014, front - 0.004, front + 0.002))
  }
  for (const bx of [x + 0.12, x + w - 0.12]) {
    bucket.add('metal', boxAt(bx - 0.018, bx + 0.018, y - 0.045, y - 0.01, 0, 0.46))
    bucket.add('metal', new THREE.BoxGeometry(0.028, 0.028, 0.5), trs(bx, y - 0.21, 0.2, -0.75))
  }
  // Tuberia hasta el nivel del piso
  const drop = Math.min(1.4, y - 0.2)
  if (drop > 0.4) bucket.add('white', boxAt(x + w + 0.05, x + w + 0.1, y - drop, y + 0.35, 0.0, 0.05))
  if (floor === 2) buildCagedUnit(bucket, x - 0.05, y - 0.72)
}

/** Unidad de ventana dentro de una jaula, como la que se ve en la Zona B. */
function buildCagedUnit(bucket: Bucket, x: number, y: number) {
  bucket.add('white', boxAt(x + 0.1, x + 0.68, y + 0.08, y + 0.44, 0, 0.3))
  for (let i = 0; i <= 6; i++) {
    const xx = x + i * 0.13
    bucket.add('metal', boxAt(xx - 0.008, xx + 0.008, y, y + 0.52, 0.4, 0.415))
  }
  for (const yy of [y, y + 0.17, y + 0.34, y + 0.51]) {
    bucket.add('metal', boxAt(x, x + 0.78, yy, yy + 0.014, 0.4, 0.415))
    bucket.add('metal', boxAt(x, x + 0.014, yy, yy + 0.014, 0, 0.41))
    bucket.add('metal', boxAt(x + 0.766, x + 0.78, yy, yy + 0.014, 0, 0.41))
  }
}

/* --------------------------------------------------------------- azotea */

function buildRoof(bucket: Bucket, config: BuildingConfig, height: number) {
  const [x0, x1] = config.footprint.x
  const [z0, z1] = config.footprint.z
  bucket.add('roof', boxAt(x0 + WALL, x1 - WALL, height - 0.2, height + 0.06, z0 + WALL, z1 - WALL))
  // Bateas de desague que rompen el plano
  const midX = (x0 + x1) / 2
  bucket.add('trim', boxAt(midX - 0.05, midX + 0.05, height + 0.06, height + 0.085, z0 + WALL, z1 - WALL))

  const { u, v, w, d, h } = config.roof.bulkhead
  const bx = x0 + (x1 - x0) * u
  const bz = z0 + (z1 - z0) * v
  bucket.add('wall', boxAt(bx - w / 2, bx + w / 2, height, height + h, bz - d / 2, bz + d / 2))
  bucket.add('trim', boxAt(bx - w / 2 - 0.16, bx + w / 2 + 0.16, height + h, height + h + 0.14, bz - d / 2 - 0.16, bz + d / 2 + 0.16))
  bucket.add('roof', boxAt(bx - w / 2 - 0.08, bx + w / 2 + 0.08, height + h + 0.14, height + h + 0.16, bz - d / 2 - 0.08, bz + d / 2 + 0.08))
  bucket.add('door', boxAt(bx - 0.45, bx + 0.45, height + 0.08, height + 2.02, bz + d / 2, bz + d / 2 + 0.05))
  bucket.add('glass', boxAt(bx + w / 2, bx + w / 2 + 0.03, height + 1.2, height + 1.8, bz - 0.7, bz + 0.7))

  // Tinacos sobre base de bloques
  const random = seededRandom(`roof-${config.id}`)
  for (let i = 0; i < config.roof.tanks; i++) {
    const tx = bx - w / 2 - 1.15 - (i % 2) * 1.45
    const tz = bz - d / 2 + 0.7 + Math.floor(i / 2) * 1.55
    bucket.add('plinth', boxAt(tx - 0.62, tx + 0.62, height, height + 0.42, tz - 0.62, tz + 0.62))
    const profile = [
      [0, 0], [0.5, 0], [0.54, 0.05], [0.54, 0.34], [0.555, 0.37], [0.54, 0.4], [0.54, 0.7], [0.555, 0.73],
      [0.54, 0.76], [0.54, 1.02], [0.44, 1.18], [0.2, 1.26], [0.2, 1.33], [0, 1.34],
    ].map(([r, y]) => new THREE.Vector2(r!, y!))
    bucket.add(i % 3 === 1 ? 'dark' : 'white', new THREE.LatheGeometry(profile, 20), trs(tx, height + 0.42, tz))
  }
  for (let i = 0; i < config.roof.units; i++) {
    const ux = bx + w / 2 + 1.3 + (i % 2) * 1.5
    const uz = z0 + 1.6 + Math.floor(i / 2) * 1.8 + random() * 0.8
    if (ux > x1 - 1) continue
    bucket.add('white', boxAt(ux - 0.42, ux + 0.42, height + 0.16, height + 0.8, uz - 0.17, uz + 0.17))
    bucket.add('dark', new THREE.CircleGeometry(0.24, 20), trs(ux - 0.08, height + 0.48, uz + 0.175))
    bucket.add('white', new THREE.TorusGeometry(0.16, 0.009, 4, 20), trs(ux - 0.08, height + 0.48, uz + 0.18))
    bucket.add('metal', boxAt(ux - 0.42, ux + 0.42, height + 0.06, height + 0.16, uz - 0.19, uz - 0.13))
    bucket.add('metal', boxAt(ux - 0.42, ux + 0.42, height + 0.06, height + 0.16, uz + 0.13, uz + 0.19))
  }
  for (let i = 0; i < 3; i++) {
    const vx = x0 + 1.2 + random() * (x1 - x0 - 2.4)
    bucket.add('white', new THREE.CylinderGeometry(0.05, 0.05, 0.55, 8), trs(vx, height + 0.3, z1 - 0.9 - random()))
  }
}

/* ------------------------------------------- planta interior para el corte */

interface Segment {
  x0: number
  x1: number
  z0: number
  z1: number
}

/** Distribucion plausible, no un levantamiento: solo da lectura de plano al edificio cortado. */
function partitionPlan(config: BuildingConfig): Segment[] {
  const [x0, x1] = config.footprint.x
  const [z0, z1] = config.footprint.z
  const t = 0.12
  const w = x1 - x0
  const d = z1 - z0
  const alongX = w >= d
  const long = alongX ? w : d
  const short = alongX ? d : w
  const segments: Segment[] = []
  const push = (a0: number, a1: number, b0: number, b1: number) => {
    segments.push(
      alongX
        ? { x0: x0 + a0, x1: x0 + a1, z0: z0 + b0, z1: z0 + b1 }
        : { x0: x0 + b0, x1: x0 + b1, z0: z0 + a0, z1: z0 + a1 },
    )
  }
  const random = seededRandom(`plan-${config.id}`)
  const coreAt = long * 0.5
  const core = 1.35
  push(coreAt - core - t, coreAt - core, WALL, short - WALL)
  push(coreAt + core, coreAt + core + t, WALL, short - WALL)
  // Escalera: peldanos cortados
  for (let i = 0; i < 9; i++) push(coreAt - core * 0.1, coreAt + core, short * 0.3 + i * 0.28, short * 0.3 + i * 0.28 + 0.035)
  for (const [from, to] of [[WALL, coreAt - core - t], [coreAt + core + t, long - WALL]] as const) {
    const span = to - from
    const spine = short * (0.46 + random() * 0.08)
    const gap = 0.9
    push(from, from + span * 0.3, spine, spine + t)
    push(from + span * 0.3 + gap, to - gap * 0.6, spine, spine + t)
    const rooms = Math.max(2, Math.round(span / 3.6))
    for (let i = 1; i < rooms; i++) {
      const at = from + (span * i) / rooms + (random() - 0.5) * 0.5
      push(at, at + t, WALL, spine - (i % 2 ? gap : 0))
      if (i % 2 === 1) push(at + 0.5, at + 0.5 + t, spine + t, short - WALL - (random() > 0.5 ? gap : 0))
    }
    push(from + span * 0.55, from + span * 0.55 + 1.7, spine + 1.7, spine + 1.7 + t)
  }
  return segments
}

function buildInteriorPlan(config: BuildingConfig, height: number) {
  const [x0, x1] = config.footprint.x
  const [z0, z1] = config.footprint.z
  const segments = partitionPlan(config)

  const interior = new GeometryBucket<BuildingMaterialKey>()
  interior.add('planFloor', boxAt(x0 + WALL, x1 - WALL, 0.02, 0.14, z0 + WALL, z1 - WALL))
  for (const s of segments) interior.add('planWall', boxAt(s.x0, s.x1, 0.14, height, s.z0, s.z1))
  for (const [a, b, c, d] of [
    [x0 + WALL, x0 + WALL + 0.01, z0 + WALL, z1 - WALL],
    [x1 - WALL - 0.01, x1 - WALL, z0 + WALL, z1 - WALL],
    [x0 + WALL, x1 - WALL, z0 + WALL, z0 + WALL + 0.01],
    [x0 + WALL, x1 - WALL, z1 - WALL - 0.01, z1 - WALL],
  ] as const) {
    interior.add('planWall', boxAt(a, b, 0.14, height, c, d))
  }

  const caps: THREE.BufferGeometry[] = []
  const cap = (a: number, b: number, c: number, d: number) => {
    const plane = new THREE.PlaneGeometry(b - a, d - c)
    plane.rotateX(-Math.PI / 2)
    plane.translate((a + b) / 2, 0, (c + d) / 2)
    caps.push(plane)
  }
  cap(x0, x1, z0, z0 + WALL)
  cap(x0, x1, z1 - WALL, z1)
  cap(x0, x0 + WALL, z0, z1)
  cap(x1 - WALL, x1, z0, z1)
  for (const s of segments) cap(s.x0, s.x1, s.z0, s.z1)
  const capBucket = new GeometryBucket<'cap'>()
  for (const geometry of caps) capBucket.add('cap', geometry)

  const floor = new THREE.PlaneGeometry(x1 - x0 - WALL * 2, z1 - z0 - WALL * 2)
  floor.rotateX(-Math.PI / 2)
  floor.translate((x0 + x1) / 2, 0, (z0 + z1) / 2)

  return {
    interior: interior.build(),
    sectionCap: capBucket.build().get('cap')!,
    sectionFloor: floor,
  }
}

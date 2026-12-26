import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { VehicleType } from '@/types/domain'
import { roundedRectShape, trs } from '../geometry/kit'
import { CAR_SPECS, curve, type CarSpec } from './specs'

/**
 * Codigo de zona por vertice (atributo aZone):
 *   x = region: 0..1 lateral inferior, 1..2 cristal lateral, 2..3 capo/parabrisas/techo,
 *       -1 frontal, -2 trasera, <= -10 piezas sueltas con material fijo
 *   y = estacion longitudinal sin curvar, z = metros sobre el hombro, w = metros desde el riel del techo
 */
export const PART = { plastic: -10, chrome: -11, rubber: -12, alloy: -13, well: -14, paint: -15, brake: -16 } as const

const LOWER = 20
const SIDE = 10
const TOP = 16
const RING = LOWER + SIDE + TOP
/** Mitad superior del paso de rueda, tras girar el cilindro para alinearlo con el eje. */
const ARC_START = Math.PI / 2 - 0.12
const ARC_LENGTH = Math.PI + 0.24

interface Vertex {
  p: [number, number, number]
  zone: [number, number, number, number]
}

function planHalfWidth(spec: CarSpec, x: number): number {
  const half = spec.length / 2
  const taper = (distance: number, radius: number, min: number) => {
    if (distance >= radius) return 1
    const t = 1 - distance / radius
    return min + (1 - min) * Math.pow(1 - Math.pow(t, 2.4), 1 / 2.4)
  }
  const nose = taper(half - x, spec.noseRadius, spec.noseRadius > 0.4 ? 0.74 : 0.9)
  const tail = taper(half + x, spec.tailRadius, spec.tailRadius > 0.4 ? 0.82 : 0.92)
  // Ligera cintura a lo largo del coche
  const waist = 1 - 0.018 * Math.pow(Math.abs(x) / half, 2)
  return (spec.width / 2) * Math.min(nose, tail) * waist
}

/** Perfil lateral por debajo del hombro: umbral, panza y hombro redondeado. */
const LOWER_PROFILE: [number, number][] = [[0, 0.925], [0.06, 0.962], [0.2, 0.979], [0.38, 0.977], [0.55, 0.985], [0.68, 1], [0.75, 0.997], [0.87, 0.976], [1, 0.93]]
const lowerWidth = curve(LOWER_PROFILE)

function section(spec: CarSpec, x: number, curves: ReturnType<typeof specCurves>): Vertex[] {
  const half = planHalfWidth(spec, x)
  const bottom = curves.sill(x)
  const belt = curves.belt(x)
  const top = Math.max(curves.roof(x), belt + 0.045)
  const cabin = top - belt
  const crown = 0.02 + Math.min(0.055, cabin * 0.12)
  const railY = top - crown
  const side = railY - belt
  const zBelt = half * 0.93 - Math.min(0.035, cabin * 0.08)
  const zRail = Math.max(0.2, zBelt - 0.02 - spec.tumble * Math.max(0, side - 0.02))
  const vertices: Vertex[] = []

  for (let j = 0; j <= LOWER; j++) {
    const t = j / LOWER
    const eased = t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t)
    const f = 0.35 * t + 0.65 * eased
    vertices.push({ p: [x, bottom + (belt - bottom) * f, half * lowerWidth(f)], zone: [f * 0.999, x, 0, 9] })
  }
  for (let j = 1; j <= SIDE; j++) {
    const t = j / SIDE
    const f = t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t)
    const bow = Math.sin(Math.PI * f) * 0.022 * Math.min(1, side / 0.4)
    const z = zBelt + (zRail - zBelt) * f + bow
    vertices.push({ p: [x, belt + side * f, z], zone: [1 + f * 0.999, x, side * f, side * (1 - f)] })
  }
  for (let j = 1; j <= TOP; j++) {
    // Muestras densas junto al riel para un canto redondeado
    const t = Math.pow(j / TOP, 1.7)
    const z = zRail * (1 - t)
    const n = 2.6
    const y = railY + crown * Math.pow(1 - Math.pow(1 - t, n), 1 / 1.35)
    vertices.push({ p: [x, y, z], zone: [2 + t, x, side, zRail - z] })
  }
  return vertices
}

function specCurves(spec: CarSpec) {
  return { roof: curve(spec.roofline), belt: curve(spec.belt), sill: curve(spec.sill) }
}

/** Curva el parabrisas y la luneta en planta, y da relieve a los paragolpes. */
function shape(spec: CarSpec, vertex: Vertex): [number, number, number] {
  let [x, y, z] = vertex.p
  const half = spec.length / 2
  const region = vertex.zone[0]
  const zn = Math.abs(z) / (spec.width / 2)
  if (region >= 1 || region < 0) {
    const cabin = THREE.MathUtils.smoothstep(y, 0.9 * spec.belt[3]![1], spec.belt[3]![1] + 0.12)
    const front = THREE.MathUtils.smoothstep(x, 0, 0.5) * (1 - THREE.MathUtils.smoothstep(x, spec.windshield[0], spec.windshield[0] + 0.5))
    const rear = 1 - THREE.MathUtils.smoothstep(x, -half * 0.75, -half * 0.35)
    x -= spec.glassBow * zn * zn * cabin * front
    x += spec.glassBow * 0.7 * zn * zn * cabin * rear
  }
  const bumper = (yy: number, low: number, high: number) =>
    THREE.MathUtils.smoothstep(yy, low - 0.14, low) * (1 - THREE.MathUtils.smoothstep(yy, high, high + 0.12))
  const nose = THREE.MathUtils.smoothstep(x, half - 0.34, half)
  const tail = 1 - THREE.MathUtils.smoothstep(x, -half, -half + 0.3)
  x += nose * 0.055 * bumper(y, spec.intake.y - 0.02, spec.intake.y + 0.12)
  x -= tail * 0.06 * bumper(y, spec.plateY - 0.28, spec.plateY - 0.14)
  return [x, y, z]
}

function buildBody(spec: CarSpec): THREE.BufferGeometry {
  const curves = specCurves(spec)
  const half = spec.length / 2
  const stations: number[] = []
  const COUNT = 92
  for (let i = 0; i <= COUNT; i++) {
    const t = i / COUNT
    // Mas estaciones en los extremos, donde la planta se curva
    const s = 0.5 - 0.5 * Math.cos(Math.PI * t)
    stations.push(-half + spec.length * (0.62 * t + 0.38 * s))
  }
  const rings = stations.map((x) => section(spec, x, curves))

  const positions: number[] = []
  const zones: number[] = []
  const indices: number[] = []
  const push = (vertex: Vertex, mirror: 1 | -1) => {
    const [x, y, z] = shape(spec, vertex)
    positions.push(x, y, z * mirror)
    zones.push(...vertex.zone)
    return positions.length / 3 - 1
  }

  for (const mirror of [1, -1] as const) {
    const start = positions.length / 3
    for (const ring of rings) for (const vertex of ring) push(vertex, mirror)
    const stride = RING + 1
    for (let i = 0; i < rings.length - 1; i++) {
      for (let j = 0; j < RING; j++) {
        const a = start + i * stride + j
        const b = a + 1
        const c = a + stride
        const d = c + 1
        if (mirror === 1) indices.push(a, c, b, b, c, d)
        else indices.push(a, b, c, b, d, c)
      }
    }
  }

  // Tapas frontal y trasera: anillos que se cierran sobre una linea central abombada
  for (const end of [1, -1] as const) {
    const ring = end === 1 ? rings[rings.length - 1]! : rings[0]!
    const centerY = (ring[0]!.p[1] + ring[RING]!.p[1]) / 2
    const steps = 9
    const bulge = end === 1 ? 0.1 : 0.07
    const cap: number[][] = []
    const outline = [
      ...ring.map((v) => [v.p[1], v.p[2]] as const),
      ...ring.slice(0, -1).reverse().map((v) => [v.p[1], -v.p[2]] as const),
    ]
    for (let k = 0; k <= steps; k++) {
      const t = k / steps
      const scale = 1 - t
      const x = end * (half + bulge * Math.pow(1 - Math.pow(scale, 2.6), 0.62))
      cap.push(
        outline.map(([y, z]) => {
          const vertex: Vertex = {
            p: [x, centerY + (y - centerY) * scale, Math.abs(z) * scale],
            zone: [end === 1 ? -1 : -2, x, 0, 0],
          }
          return push(vertex, z < 0 ? -1 : 1)
        }),
      )
    }
    for (let k = 0; k < steps; k++) {
      for (let j = 0; j < outline.length; j++) {
        const n = (j + 1) % outline.length
        const a = cap[k]![j]!
        const b = cap[k]![n]!
        const c = cap[k + 1]![j]!
        const d = cap[k + 1]![n]!
        if (end === 1) indices.push(a, c, b, b, c, d)
        else indices.push(a, b, c, b, d, c)
      }
    }
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('aZone', new THREE.Float32BufferAttribute(zones, 4))
  geometry.setIndex(indices)
  smoothNormals(geometry)
  return geometry
}

/** Promedia normales por posicion, aunque los vertices esten duplicados entre regiones. */
function smoothNormals(geometry: THREE.BufferGeometry) {
  const position = geometry.attributes.position!
  const index = geometry.index!
  const keys = new Map<string, number>()
  const group = new Uint32Array(position.count)
  for (let i = 0; i < position.count; i++) {
    const key = `${Math.round(position.getX(i) * 2e3)}|${Math.round(position.getY(i) * 2e3)}|${Math.round(position.getZ(i) * 2e3)}`
    let id = keys.get(key)
    if (id === undefined) {
      id = keys.size
      keys.set(key, id)
    }
    group[i] = id
  }
  const sums = new Float32Array(keys.size * 3)
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  for (let i = 0; i < index.count; i += 3) {
    const ia = index.getX(i)
    const ib = index.getX(i + 1)
    const ic = index.getX(i + 2)
    a.fromBufferAttribute(position, ia)
    b.fromBufferAttribute(position, ib).sub(a)
    c.fromBufferAttribute(position, ic).sub(a)
    b.cross(c)
    for (const v of [ia, ib, ic]) {
      sums[group[v]! * 3]! += b.x
      sums[group[v]! * 3 + 1]! += b.y
      sums[group[v]! * 3 + 2]! += b.z
    }
  }
  const normals = new Float32Array(position.count * 3)
  for (let i = 0; i < position.count; i++) {
    a.fromArray(sums, group[i]! * 3).normalize()
    a.toArray(normals, i * 3)
  }
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
}

function part(geometry: THREE.BufferGeometry, zone: number, matrix?: THREE.Matrix4): THREE.BufferGeometry {
  const out = geometry.index ? geometry : withIndex(geometry)
  if (matrix) out.applyMatrix4(matrix)
  out.deleteAttribute('uv')
  const count = out.attributes.position!.count
  const zones = new Float32Array(count * 4)
  for (let i = 0; i < count; i++) zones[i * 4] = zone
  out.setAttribute('aZone', new THREE.BufferAttribute(zones, 4))
  return out
}

function withIndex(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  geometry.setIndex(Array.from({ length: geometry.attributes.position!.count }, (_, i) => i))
  return geometry
}

function softBox(w: number, h: number, d: number, r: number): THREE.BufferGeometry {
  const geometry = new THREE.ExtrudeGeometry(roundedRectShape(w - r, h - r, r * 0.6), {
    depth: Math.max(0.002, d - r),
    bevelEnabled: true,
    bevelSize: r / 2,
    bevelThickness: r / 2,
    bevelSegments: 2,
    curveSegments: 3,
  })
  geometry.translate(0, 0, -(d - r) / 2)
  return geometry
}

function buildDetails(spec: CarSpec): THREE.BufferGeometry[] {
  const curves = specCurves(spec)
  const parts: THREE.BufferGeometry[] = []
  const half = spec.width / 2
  const { wheel } = spec

  // Fondo plano y pasos de rueda oscuros
  const floor = new THREE.BoxGeometry(spec.length * 0.8, 0.05, spec.width * 0.84)
  parts.push(part(floor, PART.well, trs(0, curves.sill(0) + 0.075, 0)))
  for (const x of [wheel.front, wheel.rear]) {
    const well = new THREE.CylinderGeometry(wheel.arch + 0.015, wheel.arch + 0.015, spec.width * 0.955, 24, 1, true, ARC_START, ARC_LENGTH)
    // Se invierte para ver el interior del arco
    const index = well.index!
    for (let i = 0; i < index.count; i += 3) {
      const swap = index.getX(i)
      index.setX(i, index.getX(i + 2))
      index.setX(i + 2, swap)
    }
    well.attributes.normal!.applyNormalMatrix(new THREE.Matrix3().set(-1, 0, 0, 0, -1, 0, 0, 0, -1))
    parts.push(part(well, PART.well, trs(x, wheel.radius, 0, Math.PI / 2, 0, 0)))
    for (const s of [1, -1]) {
      const disc = new THREE.CircleGeometry(wheel.arch + 0.01, 24, -0.12, Math.PI + 0.24)
      parts.push(part(disc, PART.well, trs(x, wheel.radius, s * (half - wheel.width - 0.12), 0, s === 1 ? 0 : Math.PI)))
    }
  }

  // Retrovisores
  const mirrorX = spec.windshield[0] - 0.3
  const mirrorY = curves.belt(mirrorX) + 0.1
  for (const s of [1, -1]) {
    const z = s * (planHalfWidth(spec, mirrorX) + 0.035)
    const shell = new THREE.SphereGeometry(1, 16, 12)
    parts.push(part(shell, PART.paint, trs(mirrorX, mirrorY, z, 0, s * 0.12, 0, 0.085, 0.082, 0.125)))
    const glass = new THREE.CircleGeometry(1, 18)
    parts.push(part(glass, PART.chrome, trs(mirrorX - 0.083, mirrorY, z, 0, -Math.PI / 2, 0, 0.1, 0.064, 1)))
    parts.push(part(softBox(0.07, 0.035, 0.14, 0.02), PART.plastic, trs(mirrorX + 0.015, mirrorY - 0.065, z - s * 0.1)))
  }

  // Manijas
  for (const door of spec.doors.slice(1)) {
    const x = door + 0.13
    const y = curves.belt(x) - 0.12
    for (const s of [1, -1]) {
      parts.push(part(softBox(0.19, 0.028, 0.03, 0.014), PART.paint, trs(x, y, s * (planHalfWidth(spec, x) * 0.985 + 0.012))))
    }
  }

  // Limpiaparabrisas
  const cowlY = curves.roof(spec.windshield[0]) + 0.012
  for (const [z, yaw] of [[-0.34, 0.12], [0.3, 0.12]] as const) {
    parts.push(part(new THREE.BoxGeometry(0.016, 0.014, 0.52), PART.plastic, trs(spec.windshield[0] - 0.05, cowlY + 0.035, z, 0, yaw, 0.5)))
  }

  // Antena de aleta
  const finX = spec.rearGlass[0] + 0.24
  const fin = new THREE.SphereGeometry(1, 12, 8)
  parts.push(part(fin, PART.paint, trs(finX, curves.roof(finX), 0, 0, 0, 0.22, 0.1, 0.05, 0.022)))

  if (spec.rails) {
    const from = spec.sideGlass[0] + 0.35
    const to = spec.windshield[1] - 0.15
    for (const s of [1, -1]) {
      const points = Array.from({ length: 9 }, (_, i) => {
        const t = i / 8
        const x = from + (to - from) * t
        const lift = 0.04 * Math.sin(Math.PI * Math.min(1, Math.max(0, t))) ** 0.35
        const cabin = curves.roof(x) - curves.belt(x)
        const z = planHalfWidth(spec, x) * 0.93 - 0.05 - spec.tumble * (cabin - 0.06) - 0.055
        return new THREE.Vector3(x, curves.roof(x) - 0.04 + lift, s * z)
      })
      parts.push(part(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 24, 0.017, 8), PART.chrome))
    }
  }

  if (spec.roofRibs) {
    for (let i = -3; i <= 3; i++) {
      const rib = softBox(1.75, 0.016, 0.05, 0.012)
      parts.push(part(rib, PART.paint, trs(-0.95, curves.roof(-0.95) - 0.011 - Math.abs(i) * 0.0024, i * 0.17)))
    }
    // Paragolpes macizos
    for (const s of [1, -1]) {
      parts.push(part(softBox(0.16, 0.17, spec.width * 0.97, 0.05), PART.plastic, trs(s * (spec.length / 2 + 0.09), 0.6, 0)))
    }
  }

  if (spec.spoiler) {
    const x = spec.rearGlass[0] - 0.02
    parts.push(part(softBox(0.17, 0.028, spec.width * 0.52, 0.02), PART.paint, trs(x, curves.roof(x + 0.06) - 0.004, 0, 0, 0, 0.16)))
  }

  if (spec.spare) {
    const cover = new THREE.CylinderGeometry(0.31, 0.31, 0.2, 32)
    const rim = new THREE.TorusGeometry(0.31, 0.035, 10, 32)
    const x = -spec.length / 2 - 0.17
    parts.push(part(cover, PART.plastic, trs(x, 0.93, 0, 0, 0, Math.PI / 2)))
    parts.push(part(rim, PART.plastic, trs(x - 0.07, 0.93, 0, 0, Math.PI / 2, 0)))
    parts.push(part(new THREE.CircleGeometry(0.22, 28), PART.paint, trs(x - 0.102, 0.93, 0, 0, -Math.PI / 2, 0)))
  }
  return parts
}

/** Rueda con neumatico de hombros redondeados, llanta de cinco radios dobles, buje y disco. */
function buildWheel(radius: number, width: number): THREE.BufferGeometry {
  const rim = radius * 0.7
  const w = width / 2
  const tire = new THREE.LatheGeometry(
    [
      [rim, -w * 0.82], [rim + 0.015, -w * 0.93], [rim + (radius - rim) * 0.45, -w], [radius - 0.03, -w * 0.94],
      [radius - 0.008, -w * 0.8], [radius, -w * 0.55], [radius, w * 0.55], [radius - 0.008, w * 0.8],
      [radius - 0.03, w * 0.94], [rim + (radius - rim) * 0.45, w], [rim + 0.015, w * 0.93], [rim, w * 0.82],
    ].map(([r, y]) => new THREE.Vector2(r!, y!)),
    36,
  )
  const barrel = new THREE.LatheGeometry(
    [[rim * 0.94, -w * 0.8], [rim * 0.9, -w * 0.3], [rim * 0.9, w * 0.4], [rim * 0.96, w * 0.7], [rim + 0.004, w * 0.86], [rim + 0.004, w * 0.78]].map(
      ([r, y]) => new THREE.Vector2(r!, y!),
    ),
    36,
  )
  const parts = [
    part(tire, PART.rubber, trs(0, 0, 0, Math.PI / 2)),
    part(barrel, PART.alloy, trs(0, 0, 0, Math.PI / 2)),
    part(new THREE.CylinderGeometry(rim * 0.62, rim * 0.62, 0.02, 24), PART.brake, trs(0, 0, w * 0.1, Math.PI / 2)),
    part(new THREE.CircleGeometry(rim * 0.92, 24), PART.well, trs(0, 0, -w * 0.05)),
  ]
  // Labio pulido de la llanta
  parts.push(part(new THREE.RingGeometry(rim * 0.86, rim * 1.01, 40), PART.alloy, trs(0, 0, w * 0.79)))
  parts.push(part(new THREE.TorusGeometry(rim * 0.98, 0.009, 6, 40), PART.alloy, trs(0, 0, w * 0.8)))
  const spoke = new THREE.Shape()
  spoke.moveTo(-0.017, rim * 0.18)
  spoke.lineTo(-0.013, rim * 0.93).lineTo(0.013, rim * 0.93).lineTo(0.017, rim * 0.18).closePath()
  for (let i = 0; i < 5; i++) {
    for (const spread of [-1, 1]) {
      const geometry = new THREE.ExtrudeGeometry(spoke, { depth: 0.02, bevelEnabled: true, bevelSize: 0.005, bevelThickness: 0.007, bevelSegments: 2 })
      const angle = (i / 5) * Math.PI * 2 + spread * 0.2
      parts.push(part(geometry, PART.alloy, trs(0, 0, w * 0.62, 0, 0, angle)))
    }
  }
  parts.push(part(new THREE.CylinderGeometry(rim * 0.2, rim * 0.24, 0.05, 20), PART.alloy, trs(0, 0, w * 0.68, Math.PI / 2)))
  parts.push(part(new THREE.CylinderGeometry(rim * 0.1, rim * 0.1, 0.012, 16), PART.plastic, trs(0, 0, w * 0.68 + 0.027, Math.PI / 2)))
  return mergeGeometries(parts)!
}

export interface CarModel {
  spec: CarSpec
  body: THREE.BufferGeometry
  wheel: THREE.BufferGeometry
}

const cache = new Map<VehicleType, CarModel>()

/** Una malla por tipo, compartida por todos los vehiculos de ese tipo. */
export function carModel(type: VehicleType): CarModel {
  const existing = cache.get(type)
  if (existing) return existing
  const spec = CAR_SPECS[type]
  const body = mergeGeometries([buildBody(spec), ...buildDetails(spec)])
  if (!body) throw new Error(`No se pudo construir el vehículo ${type}`)
  body.computeBoundingSphere()
  const model = { spec, body, wheel: buildWheel(spec.wheel.radius, spec.wheel.width) }
  cache.set(type, model)
  return model
}

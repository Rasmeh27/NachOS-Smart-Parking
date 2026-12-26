import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { site } from '@/config/site'
import type { Rect } from '@/types/site'
import { boxAt, GeometryBucket, trs } from '../geometry/kit'
import { createGroundMaterials, createPaintMaterial } from '../materials/surface'

type GroundKey = 'asphalt' | 'concrete' | 'curb' | 'soil' | 'lawn'
type PaintKey = 'bay' | 'curbPaint'

export const SIDEWALK_HEIGHT = 0.15
const inside = (rect: Rect, x: number, z: number) =>
  x > rect.x[0] && x < rect.x[1] && z > rect.z[0] && z < rect.z[1]

function flatRect(rect: Rect, y: number): THREE.BufferGeometry {
  const geometry = new THREE.PlaneGeometry(rect.x[1] - rect.x[0], rect.z[1] - rect.z[0])
  geometry.rotateX(-Math.PI / 2)
  geometry.translate((rect.x[0] + rect.x[1]) / 2, y, (rect.z[0] + rect.z[1]) / 2)
  return geometry
}

function buildGround() {
  const { ground, bounds, spots } = site
  const solid = new GeometryBucket<GroundKey>()
  const paint = new GeometryBucket<PaintKey>()

  solid.add('concrete', boxAt(bounds.minX, bounds.maxX, -0.5, -0.03, bounds.minZ, bounds.maxZ))
  for (const rect of ground.asphalt) solid.add('asphalt', flatRect(rect, 0))
  for (const rect of ground.lawns) {
    solid.add('lawn', boxAt(rect.x[0] + 0.25, rect.x[1] - 0.25, -0.03, 0.07, rect.z[0] + 0.25, rect.z[1] - 0.25))
  }

  const raised = [...ground.sidewalks, ...ground.planters, ...site.buildings.map((building) => building.footprint)]
  for (const walk of ground.sidewalks) {
    solid.add('concrete', boxAt(walk.x[0], walk.x[1], -0.02, SIDEWALK_HEIGHT, walk.z[0], walk.z[1]))
    const midX = (walk.x[0] + walk.x[1]) / 2
    const midZ = (walk.z[0] + walk.z[1]) / 2
    const edges = [
      { outX: midX, outZ: walk.z[0] - 0.2, rect: [walk.x[0], walk.x[1], walk.z[0] - 0.02, walk.z[0] + 0.15] },
      { outX: midX, outZ: walk.z[1] + 0.2, rect: [walk.x[0], walk.x[1], walk.z[1] - 0.15, walk.z[1] + 0.02] },
      { outX: walk.x[0] - 0.2, outZ: midZ, rect: [walk.x[0] - 0.02, walk.x[0] + 0.15, walk.z[0], walk.z[1]] },
      { outX: walk.x[1] + 0.2, outZ: midZ, rect: [walk.x[1] - 0.15, walk.x[1] + 0.02, walk.z[0], walk.z[1]] },
    ] as const
    for (const edge of edges) {
      const onRoad = ground.asphalt.some((rect) => inside(rect, edge.outX, edge.outZ))
      const covered = raised.some((rect) => rect !== walk && inside(rect, edge.outX, edge.outZ))
      if (!onRoad || covered) continue
      const [a, b, c, d] = edge.rect
      solid.add('curb', boxAt(a, b, -0.02, SIDEWALK_HEIGHT + 0.012, c, d))
      paint.add('curbPaint', boxAt(a - 0.003, b + 0.003, 0.03, SIDEWALK_HEIGHT + 0.015, c - 0.003, d + 0.003))
    }
  }

  for (const planter of ground.planters) {
    const [x0, x1] = planter.x
    const [z0, z1] = planter.z
    const h = planter.plants === 'none' ? 0.2 : 0.3
    const t = 0.11
    if (planter.plants === 'none') {
      solid.add('curb', boxAt(x0, x1, -0.02, h, z0, z1))
      continue
    }
    solid.add('curb', boxAt(x0, x1, -0.02, h, z0, z0 + t))
    solid.add('curb', boxAt(x0, x1, -0.02, h, z1 - t, z1))
    solid.add('curb', boxAt(x0, x0 + t, -0.02, h, z0, z1))
    solid.add('curb', boxAt(x1 - t, x1, -0.02, h, z0, z1))
    solid.add('soil', boxAt(x0 + t, x1 - t, -0.02, h - 0.07, z0 + t, z1 - t))
  }

  // Lineas compartidas entre espacios contiguos: se pintan una sola vez
  const drawn = new Set<string>()
  for (const spot of spots) {
    const angle = (spot.rotationDeg * Math.PI) / 180
    const forward = new THREE.Vector2(Math.sin(angle), -Math.cos(angle))
    const right = new THREE.Vector2(-forward.y, forward.x)
    for (const side of [-1, 1]) {
      const cx = spot.position[0] + right.x * (spot.size[0] / 2) * side
      const cz = spot.position[1] + right.y * (spot.size[0] / 2) * side
      const key = `${cx.toFixed(1)}:${cz.toFixed(1)}`
      if (drawn.has(key)) continue
      drawn.add(key)
      const line = new THREE.PlaneGeometry(0.11, spot.size[1] - 0.15)
      line.rotateX(-Math.PI / 2)
      paint.add('bay', line, trs(cx, 0.006, cz, 0, -angle, 0))
    }
    // Tope de rueda de concreto
    const stop = new THREE.BoxGeometry(1.5, 0.1, 0.14)
    const reach = spot.size[1] / 2 - 0.42
    solid.add('curb', stop, trs(spot.position[0] + forward.x * reach, 0.05, spot.position[1] + forward.y * reach, 0, -angle, 0))
  }

  return { solid: solid.build(), paint: paint.build() }
}

function buildPerimeter() {
  const { bounds, traffic } = site
  const bucket = new GeometryBucket<'wall' | 'trim' | 'metal'>()
  const h = 1.05
  const t = 0.16
  const gate: [number, number] = [traffic.drivable[0]!.z[0] - 0.4, traffic.drivable[0]!.z[1] + 0.4]
  const run = (x0: number, x1: number, z0: number, z1: number) => {
    bucket.add('wall', boxAt(x0, x1, -0.03, h, z0, z1))
    bucket.add('trim', boxAt(x0 - 0.04, x1 + 0.04, h, h + 0.07, z0 - 0.04, z1 + 0.04))
    const length = Math.max(x1 - x0, z1 - z0)
    const count = Math.max(1, Math.round(length / 3.4))
    for (let i = 0; i <= count; i++) {
      const x = x1 - x0 > z1 - z0 ? x0 + (length * i) / count : (x0 + x1) / 2
      const z = x1 - x0 > z1 - z0 ? (z0 + z1) / 2 : z0 + (length * i) / count
      bucket.add('wall', boxAt(x - 0.16, x + 0.16, -0.03, h + 0.16, z - 0.16, z + 0.16))
      bucket.add('trim', boxAt(x - 0.2, x + 0.2, h + 0.16, h + 0.23, z - 0.2, z + 0.2))
    }
  }
  run(bounds.minX, bounds.minX + t, bounds.minZ, gate[0])
  run(bounds.minX, bounds.minX + t, gate[1], bounds.maxZ)
  run(bounds.minX, bounds.maxX, bounds.maxZ - t, bounds.maxZ)
  run(bounds.maxX - t, bounds.maxX, bounds.minZ, bounds.maxZ)
  run(bounds.minX, bounds.maxX, bounds.minZ, bounds.minZ + t)
  // Porton corredizo abierto, recogido tras el muro
  const gx = bounds.minX + 0.36
  const [g0, g1] = [gate[1] + 0.15, gate[1] + 0.15 + (gate[1] - gate[0]) * 0.92]
  for (const y of [0.16, 0.98]) bucket.add('metal', boxAt(gx - 0.025, gx + 0.025, y, y + 0.05, g0, g1))
  for (let z = g0; z <= g1; z += 0.16) bucket.add('metal', boxAt(gx - 0.011, gx + 0.011, 0.16, 1.0, z - 0.011, z + 0.011))
  return bucket.build()
}

function buildLamps() {
  const bucket = new GeometryBucket<'metal' | 'panel' | 'light'>()
  for (const lamp of site.props.lamps) {
    const [x, z] = lamp.position
    const angle = (lamp.headingDeg * Math.PI) / 180
    const dx = Math.sin(angle)
    const dz = -Math.cos(angle)
    bucket.add('metal', new THREE.CylinderGeometry(0.035, 0.055, lamp.height, 10), trs(x, lamp.height / 2, z))
    bucket.add('metal', new THREE.CylinderGeometry(0.11, 0.13, 0.2, 12), trs(x, 0.28, z))
    const arm = new THREE.CylinderGeometry(0.022, 0.022, 0.75, 8)
    bucket.add('metal', arm, trs(x + dx * 0.34, lamp.height + 0.05, z + dz * 0.34, 0, -angle, Math.PI / 2 - 0.12).clone())
    const head = new THREE.BoxGeometry(0.2, 0.05, 0.46)
    bucket.add('metal', head, trs(x + dx * 0.78, lamp.height + 0.09, z + dz * 0.78, 0, -angle, 0))
    bucket.add('light', new THREE.BoxGeometry(0.15, 0.012, 0.36), trs(x + dx * 0.78, lamp.height + 0.06, z + dz * 0.78, 0, -angle, 0))
    bucket.add('panel', new THREE.BoxGeometry(0.34, 0.025, 0.5), trs(x, lamp.height + 0.2, z, 0.35, -angle, 0))
  }
  return bucket.build()
}

export function Ground() {
  const model = useMemo(buildGround, [])
  const perimeter = useMemo(buildPerimeter, [])
  const lamps = useMemo(buildLamps, [])
  const materials = useMemo(createGroundMaterials, [])
  const paint = useMemo<Record<PaintKey, THREE.Material>>(
    () => ({ bay: createPaintMaterial('#e2ae2f', 0.36), curbPaint: createPaintMaterial('#dcb04a', 0.5) }),
    [],
  )
  useEffect(
    () => () => {
      for (const set of [model.solid, model.paint, perimeter, lamps]) for (const geometry of set.values()) geometry.dispose()
      for (const material of [...Object.values(materials), ...Object.values(paint)]) material.dispose()
    },
    [model, perimeter, lamps, materials, paint],
  )
  const { palette } = site
  return (
    <group name="ground">
      {[...model.solid].map(([key, geometry]) => (
        <mesh key={key} geometry={geometry} material={materials[key]} receiveShadow castShadow={key === 'curb'} raycast={() => null} />
      ))}
      {[...model.paint].map(([key, geometry]) => (
        <mesh key={key} geometry={geometry} material={paint[key]} receiveShadow raycast={() => null} />
      ))}
      <mesh geometry={perimeter.get('wall')} castShadow receiveShadow raycast={() => null}>
        <meshStandardMaterial color={palette.wall} roughness={0.88} />
      </mesh>
      <mesh geometry={perimeter.get('trim')} castShadow receiveShadow raycast={() => null}>
        <meshStandardMaterial color={palette.trim} roughness={0.8} />
      </mesh>
      <mesh geometry={perimeter.get('metal')} castShadow raycast={() => null}>
        <meshStandardMaterial color={palette.metal} roughness={0.5} metalness={0.5} />
      </mesh>
      <mesh geometry={lamps.get('metal')} castShadow raycast={() => null}>
        <meshStandardMaterial color="#45464a" roughness={0.45} metalness={0.6} />
      </mesh>
      <mesh geometry={lamps.get('panel')} castShadow raycast={() => null}>
        <meshStandardMaterial color="#1c2740" roughness={0.18} metalness={0.4} />
      </mesh>
      <mesh geometry={lamps.get('light')} raycast={() => null}>
        <meshStandardMaterial color="#fff9ec" emissive="#fff4dc" emissiveIntensity={0.4} />
      </mesh>
    </group>
  )
}

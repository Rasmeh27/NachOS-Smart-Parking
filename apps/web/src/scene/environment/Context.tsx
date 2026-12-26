import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { site } from '@/config/site'
import { boxAt, GeometryBucket, seededRandom, trs } from '../geometry/kit'
import { withSurface } from '../materials/surface'

/**
 * Entorno urbano abstracto en blanco, como en una maqueta de concurso. No representa construcciones
 * reales: da escala y profundidad sin competir con el residencial.
 */
function buildContext() {
  const random = seededRandom('context-v1')
  const bucket = new GeometryBucket<'mass' | 'street' | 'walk' | 'tree' | 'trunk'>()
  const { bounds } = site
  const street = 7
  const margin = 1.8
  const block = { w: bounds.maxX - bounds.minX, d: bounds.maxZ - bounds.minZ }
  const pitchX = block.w + street + margin * 2
  const pitchZ = block.d + street + margin * 2
  const centerX = (bounds.minX + bounds.maxX) / 2
  const centerZ = (bounds.minZ + bounds.maxZ) / 2
  const reach = 3

  for (let i = -reach; i <= reach + 1; i++) {
    const x = centerX + (i - 0.5) * pitchX
    bucket.add('street', boxAt(x - street / 2, x + street / 2, -0.6, -0.055, centerZ - pitchZ * (reach + 0.5), centerZ + pitchZ * (reach + 0.5)))
    const z = centerZ + (i - 0.5) * pitchZ
    bucket.add('street', boxAt(centerX - pitchX * (reach + 0.5), centerX + pitchX * (reach + 0.5), -0.6, -0.055, z - street / 2, z + street / 2))
  }

  const mass = (x0: number, x1: number, z0: number, z1: number, h: number) => {
    bucket.add('mass', boxAt(x0, x1, 0, h, z0, z1))
    const t = 0.22
    bucket.add('mass', boxAt(x0, x1, h, h + 0.7, z0, z0 + t))
    bucket.add('mass', boxAt(x0, x1, h, h + 0.7, z1 - t, z1))
    bucket.add('mass', boxAt(x0, x0 + t, h, h + 0.7, z0, z1))
    bucket.add('mass', boxAt(x1 - t, x1, h, h + 0.7, z0, z1))
    const bx = x0 + (x1 - x0) * (0.3 + random() * 0.4)
    const bz = z0 + (z1 - z0) * (0.3 + random() * 0.4)
    bucket.add('mass', boxAt(bx - 1.6, bx + 1.6, h, h + 2.2, bz - 1.4, bz + 1.4))
    if (random() > 0.45) bucket.add('mass', new THREE.CylinderGeometry(0.55, 0.55, 1.3, 14), trs(bx + 3, h + 0.75, bz))
  }

  for (let i = -reach; i <= reach; i++) {
    for (let j = -reach; j <= reach; j++) {
      const cx = centerX + i * pitchX
      const cz = centerZ + j * pitchZ
      const x0 = cx - block.w / 2 - margin
      const x1 = cx + block.w / 2 + margin
      const z0 = cz - block.d / 2 - margin
      const z1 = cz + block.d / 2 + margin
      bucket.add('walk', boxAt(x0, x1, -0.6, -0.04, z0, z1))
      if (i === 0 && j === 0) continue
      const distance = Math.max(Math.abs(i), Math.abs(j))
      const cols = 3
      const rows = 2
      for (let c = 0; c < cols; c++) {
        for (let r = 0; r < rows; r++) {
          if (random() < 0.12) continue
          const cw = (x1 - x0) / cols
          const cd = (z1 - z0) / rows
          const ax = x0 + c * cw + 1.6 + random() * 1.4
          const bx = x0 + (c + 1) * cw - 1.6 - random() * 1.4
          const az = z0 + r * cd + 2 + random() * 2
          const bz = z0 + (r + 1) * cd - 2 - random() * 2
          const floors = distance === 1 ? 1 + Math.floor(random() * 3) : 2 + Math.floor(random() * 5)
          const h = floors * 2.9
          mass(ax, bx, az, bz, h)
          if (random() > 0.6) mass(ax + 1, bx - 1, az + 1, bz - 1.5, h + 2.9)
        }
      }
      for (let k = 0; k < 9; k++) {
        const along = random()
        const horizontal = random() > 0.5
        const tx = horizontal ? x0 + along * (x1 - x0) : random() > 0.5 ? x0 + 0.9 : x1 - 0.9
        const tz = horizontal ? (random() > 0.5 ? z0 + 0.9 : z1 - 0.9) : z0 + along * (z1 - z0)
        contextTree(bucket, tx, tz, 1.5 + random() * 0.9, random)
      }
    }
  }
  // Arbolado de la acera propia
  for (const [tx, tz] of [[-25.6, -18], [-25.6, -11.5], [-25.6, 14.5], [-25.6, 19], [-9, 22.6], [1, 22.6], [11, 22.6], [23.6, 4], [23.6, 14]] as const) {
    contextTree(bucket, tx, tz, 1.7, random)
  }
  return bucket.build(false)
}

/** Una sola esfera facetada para todas las copas: generar cientos alargaba la carga. */
const crown = new THREE.IcosahedronGeometry(1, 1)
crown.userData.shared = true

function contextTree(
  bucket: GeometryBucket<'mass' | 'street' | 'walk' | 'tree' | 'trunk'>,
  x: number,
  z: number,
  size: number,
  random: () => number,
) {
  bucket.add('trunk', new THREE.CylinderGeometry(0.07, 0.11, size * 1.5, 6), trs(x, size * 0.75, z))
  for (let i = 0; i < 4; i++) {
    const angle = (i / 4) * Math.PI * 2 + random()
    const r = i === 0 ? 0 : size * 0.42
    const s = size * (i === 0 ? 0.78 : 0.56)
    bucket.add(
      'tree',
      crown,
      trs(x + Math.cos(angle) * r, size * (1.55 + random() * 0.4), z + Math.sin(angle) * r, random(), random(), 0, s, s * 0.82, s),
    )
  }
}

const MASS_SURFACE = /* glsl */ `
  if (abs(wn.y) < 0.4) {
    vec2 q = abs(wn.x) > abs(wn.z) ? wp.zy : wp.xy;
    vec2 cell = vec2(fract(q.x / 2.7), fract(q.y / 2.9));
    float px = fwidth(q.x) / 2.7 + 0.01;
    float win = smoothstep(0.30 - px, 0.30 + px, cell.x) * (1.0 - smoothstep(0.70 - px, 0.70 + px, cell.x))
              * smoothstep(0.34 - px, 0.34 + px, cell.y) * (1.0 - smoothstep(0.78 - px, 0.78 + px, cell.y));
    diffuseColor.rgb *= 1.0 - 0.10 * win * step(0.4, wp.y);
  }`

export function Context() {
  const model = useMemo(buildContext, [])
  const material = useMemo(
    () => withSurface(new THREE.MeshStandardMaterial({ color: '#f3eee6', roughness: 0.95 }), 'mass', MASS_SURFACE),
    [],
  )
  useEffect(
    () => () => {
      for (const geometry of model.values()) geometry.dispose()
      material.dispose()
    },
    [model, material],
  )
  return (
    <group name="context">
      <mesh geometry={model.get('mass')} material={material} castShadow receiveShadow raycast={() => null} />
      <mesh geometry={model.get('walk')} receiveShadow raycast={() => null}>
        <meshStandardMaterial color="#ece6dc" roughness={0.96} />
      </mesh>
      <mesh geometry={model.get('street')} receiveShadow raycast={() => null}>
        <meshStandardMaterial color="#d8d3ca" roughness={0.96} />
      </mesh>
      <mesh geometry={model.get('tree')} castShadow receiveShadow raycast={() => null}>
        <meshStandardMaterial color="#cbd3bb" roughness={1} />
      </mesh>
      <mesh geometry={model.get('trunk')} castShadow raycast={() => null}>
        <meshStandardMaterial color="#c9bfae" roughness={1} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position-y={-0.62} raycast={() => null}>
        <planeGeometry args={[900, 900]} />
        <meshStandardMaterial color="#ece6dc" roughness={1} />
      </mesh>
    </group>
  )
}

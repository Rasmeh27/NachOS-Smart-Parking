import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { seededRandom } from '../geometry/kit'

/**
 * Follaje por hojas individuales. Las normales apuntan desde el centro de la planta, de modo que la
 * copa se ilumina como un volumen suave y no como tarjetas sueltas.
 */
function finish(positions: number[], colors: number[], center: THREE.Vector3, softness: number): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geometry.computeVertexNormals()
  const position = geometry.attributes.position!
  const normal = geometry.attributes.normal!
  const p = new THREE.Vector3()
  const n = new THREE.Vector3()
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i).sub(center).normalize()
    n.fromBufferAttribute(normal, i)
    if (n.y < 0) n.negate()
    n.lerp(p, softness).normalize()
    normal.setXYZ(i, n.x, n.y, n.z)
  }
  return geometry
}

function pushLeaf(
  out: number[],
  colors: number[],
  base: THREE.Vector3,
  direction: THREE.Vector3,
  side: THREE.Vector3,
  length: number,
  width: number,
  droop: number,
  shade: number,
) {
  const mid = base.clone().addScaledVector(direction, length * 0.5)
  const tip = base.clone().addScaledVector(direction, length)
  tip.y -= droop
  mid.y -= droop * 0.25
  const a = mid.clone().addScaledVector(side, width / 2)
  const b = mid.clone().addScaledVector(side, -width / 2)
  for (const v of [base, a, tip, base, tip, b]) out.push(v.x, v.y, v.z)
  for (const s of [0.72, 1, 1.1, 0.72, 1.1, 1]) colors.push(shade * s, shade * s, shade * s)
}

export function shrubGeometry(seed: string, leaves: number): THREE.BufferGeometry {
  const random = seededRandom(seed)
  const positions: number[] = []
  const colors: number[] = []
  const lobes = Array.from({ length: 5 }, (_, i) => ({
    center: new THREE.Vector3((random() - 0.5) * 0.7, 0.34 + random() * 0.24, (random() - 0.5) * 0.7),
    radius: i === 0 ? 0.42 : 0.24 + random() * 0.14,
  }))
  const up = new THREE.Vector3(0, 1, 0)
  for (let i = 0; i < leaves; i++) {
    const lobe = lobes[Math.floor(random() * lobes.length)]!
    const theta = random() * Math.PI * 2
    const phi = Math.acos(1 - random() * 1.55)
    const outward = new THREE.Vector3(Math.sin(phi) * Math.cos(theta), Math.cos(phi), Math.sin(phi) * Math.sin(theta))
    const base = lobe.center.clone().addScaledVector(outward, lobe.radius * (0.78 + random() * 0.22))
    const direction = outward
      .clone()
      .addScaledVector(up, 0.35)
      .add(new THREE.Vector3(random() - 0.5, random() - 0.5, random() - 0.5).multiplyScalar(0.9))
      .normalize()
    const side = new THREE.Vector3().crossVectors(direction, up).normalize()
    const shade = 0.62 + 0.5 * THREE.MathUtils.clamp(base.y / 0.85, 0, 1) + random() * 0.14
    pushLeaf(positions, colors, base, direction, side, 0.12 + random() * 0.08, 0.06 + random() * 0.03, 0.02, shade)
  }
  return finish(positions, colors, new THREE.Vector3(0, 0.15, 0), 0.72)
}

/** Roseta de hojas anchas y arqueadas (cordilines, agaves, heliconias). */
export function tropicalGeometry(seed: string, leaves: number, spread: number): THREE.BufferGeometry {
  const random = seededRandom(seed)
  const positions: number[] = []
  const colors: number[] = []
  const segments = 6
  for (let i = 0; i < leaves; i++) {
    const yaw = (i / leaves) * Math.PI * 2 * 2.4 + random() * 0.5
    const lift = 0.35 + (i / leaves) * 0.95
    const length = 0.75 + random() * 0.35
    const width = 0.13 + random() * 0.05
    const forward = new THREE.Vector3(Math.cos(yaw), 0, Math.sin(yaw))
    const side = new THREE.Vector3(-forward.z, 0, forward.x)
    const shade = 0.72 + random() * 0.34
    let previous: [THREE.Vector3, THREE.Vector3] | null = null
    for (let k = 0; k <= segments; k++) {
      const t = k / segments
      const point = forward
        .clone()
        .multiplyScalar(length * spread * t)
        .setY(0.06 + length * (Math.sin(lift) * t * 1.25 - 0.55 * t * t * (1.25 - lift * 0.55)))
      const half = (width / 2) * Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.88)) + 0.004
      const left = point.clone().addScaledVector(side, half)
      const right = point.clone().addScaledVector(side, -half)
      if (previous) {
        const [pl, pr] = previous
        for (const v of [pl, pr, left, pr, right, left]) positions.push(v.x, v.y, v.z)
        const s = shade * (0.74 + t * 0.4)
        for (let c = 0; c < 6; c++) colors.push(s, s, s)
      }
      previous = [left, right]
    }
  }
  return finish(positions, colors, new THREE.Vector3(0, -0.4, 0), 0.4)
}

export function palmCrownGeometry(seed: string, fronds: number): THREE.BufferGeometry {
  const random = seededRandom(seed)
  const positions: number[] = []
  const colors: number[] = []
  for (let i = 0; i < fronds; i++) {
    const yaw = (i / fronds) * Math.PI * 2 + random() * 0.3
    const lift = i % 3 === 0 ? 0.95 : i % 3 === 1 ? 0.55 : 0.15
    const length = 1.9 + random() * 0.5
    const forward = new THREE.Vector3(Math.cos(yaw), 0, Math.sin(yaw))
    const side = new THREE.Vector3(-forward.z, 0, forward.x)
    const shade = 0.78 + random() * 0.26
    const spine = (t: number) =>
      forward.clone().multiplyScalar(length * t * (0.96 - lift * 0.2)).setY(length * (lift * t - (0.55 + lift * 0.45) * t * t))
    const leaflets = 26
    for (let k = 1; k <= leaflets; k++) {
      const t = k / leaflets
      const base = spine(t)
      const tangent = spine(Math.min(1, t + 0.02)).sub(spine(t - 0.02)).normalize()
      const reach = 0.5 * Math.sin(Math.PI * Math.min(0.98, 0.18 + t * 0.8)) + 0.06
      for (const s of [-1, 1]) {
        const direction = side.clone().multiplyScalar(s).addScaledVector(tangent, 0.75).normalize()
        const across = tangent.clone()
        pushLeaf(positions, colors, base, direction, across, reach, 0.055, reach * 0.42, shade * (0.8 + t * 0.3))
      }
    }
  }
  return finish(positions, colors, new THREE.Vector3(0, -1.2, 0), 0.45)
}

/** Tronco con anillos y una curvatura leve. */
export function palmTrunkGeometry(): THREE.BufferGeometry {
  const rings = 15
  const parts: THREE.BufferGeometry[] = []
  for (let i = 0; i < rings; i++) {
    const t = i / rings
    const r = 0.13 - t * 0.045 + (i === 0 ? 0.035 : 0)
    const piece = new THREE.CylinderGeometry(r * 0.9, r, 1 / rings, 9, 1, true)
    piece.translate(0.16 * t * t, (i + 0.5) / rings, 0)
    parts.push(piece)
  }
  return mergeGeometries(parts)!
}

/** Puntos de flor sobre un arbusto. */
export function blossomGeometry(seed: string, count: number): THREE.BufferGeometry {
  const random = seededRandom(seed)
  const parts: THREE.BufferGeometry[] = []
  for (let i = 0; i < count; i++) {
    const theta = random() * Math.PI * 2
    const phi = Math.acos(1 - random() * 1.05)
    const blossom = new THREE.IcosahedronGeometry(0.028 + random() * 0.018, 0)
    blossom.translate(Math.sin(phi) * Math.cos(theta) * 0.56, 0.36 + Math.cos(phi) * 0.4, Math.sin(phi) * Math.sin(theta) * 0.56)
    parts.push(blossom)
  }
  return mergeGeometries(parts)!
}

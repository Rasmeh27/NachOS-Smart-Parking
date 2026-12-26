import type { BuildingConfig, SpotConfig } from '@/types/site'

export interface Vec3 {
  x: number
  y: number
  z: number
}

/** Interseccion segmento-caja (metodo de losas). Ignora lo que queda por debajo del corte. */
export function segmentHitsBuilding(from: Vec3, to: Vec3, building: BuildingConfig): boolean {
  const height = building.floors * building.floorHeight + 0.85
  const margin = 0.4
  const bounds: [number, number, number, number][] = [
    [from.x, to.x - from.x, building.footprint.x[0] - margin, building.footprint.x[1] + margin],
    [from.y, to.y - from.y, building.cutHeight, height],
    [from.z, to.z - from.z, building.footprint.z[0] - margin, building.footprint.z[1] + margin],
  ]
  let near = 0
  let far = 1
  for (const [origin, delta, min, max] of bounds) {
    if (Math.abs(delta) < 1e-9) {
      if (origin < min || origin > max) return false
      continue
    }
    const a = (min - origin) / delta
    const b = (max - origin) / delta
    near = Math.max(near, Math.min(a, b))
    far = Math.min(far, Math.max(a, b))
    if (near > far) return false
  }
  return true
}

export function spotSamples(spot: SpotConfig): Vec3[] {
  const [x, z] = spot.position
  const angle = (spot.rotationDeg * Math.PI) / 180
  const forward = { x: Math.sin(angle), z: -Math.cos(angle) }
  const reach = spot.size[1] * 0.42
  return [
    { x, y: 0.4, z },
    { x: x + forward.x * reach, y: 0.4, z: z + forward.z * reach },
    { x: x - forward.x * reach, y: 0.4, z: z - forward.z * reach },
  ]
}

/** Fraccion de puntos de interes que el edificio tapa desde la camara. */
export function occlusionRatio(camera: Vec3, samples: Vec3[], building: BuildingConfig): number {
  if (samples.length === 0) return 0
  let hits = 0
  for (const sample of samples) if (segmentHitsBuilding(camera, sample, building)) hits++
  return hits / samples.length
}

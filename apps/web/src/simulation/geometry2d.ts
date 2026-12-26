/** Geometria plana de la simulacion. x = este, y = sur (z del mundo). Rumbo en radianes: 0 = +x, positivo hacia +y. */
export interface Pose {
  x: number
  y: number
  heading: number
}

export interface Box2 {
  minX: number
  maxX: number
  minY: number
  maxY: number
}

/** Rectangulo orientado, para vehiculos estacionados. */
export interface OrientedRect {
  x: number
  y: number
  heading: number
  length: number
  width: number
}

export const wrapAngle = (angle: number) => {
  let a = angle % (Math.PI * 2)
  if (a > Math.PI) a -= Math.PI * 2
  if (a < -Math.PI) a += Math.PI * 2
  return a
}

/** Rumbo de brujula de la configuracion (0 = norte, 90 = este) a radianes de la simulacion. */
export const compassToHeading = (deg: number) => wrapAngle(((deg - 90) * Math.PI) / 180)

export function rectCorners(rect: OrientedRect): [number, number][] {
  const c = Math.cos(rect.heading)
  const s = Math.sin(rect.heading)
  const l = rect.length / 2
  const w = rect.width / 2
  return [[l, w], [l, -w], [-l, -w], [-l, w]].map(([a, b]) => [rect.x + c * a! - s * b!, rect.y + s * a! + c * b!])
}

/** Teorema del eje separador entre dos rectangulos orientados. */
export function rectsOverlap(a: OrientedRect, b: OrientedRect): boolean {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const reach = Math.hypot(a.length, a.width) / 2 + Math.hypot(b.length, b.width) / 2
  if (dx * dx + dy * dy > reach * reach) return false
  for (const [rect, other] of [[a, b], [b, a]] as const) {
    const c = Math.cos(rect.heading)
    const s = Math.sin(rect.heading)
    const co = Math.cos(other.heading)
    const so = Math.sin(other.heading)
    for (const [ax, ay, half] of [[c, s, rect.length / 2], [-s, c, rect.width / 2]] as const) {
      const distance = Math.abs(dx * ax + dy * ay)
      const extent = (Math.abs(co * ax + so * ay) * other.length + Math.abs(-so * ax + co * ay) * other.width) / 2
      if (distance > half + extent) return false
    }
  }
  return true
}

export const boxToRect = (box: Box2): OrientedRect => ({
  x: (box.minX + box.maxX) / 2,
  y: (box.minY + box.maxY) / 2,
  heading: 0,
  length: box.maxX - box.minX,
  width: box.maxY - box.minY,
})

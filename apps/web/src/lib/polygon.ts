import type { Calibration, Point2 } from '@/types/domain'

const cross = (o: Point2, a: Point2, b: Point2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])

/** Los lados de un poligono valido solo se tocan en vertices consecutivos. */
export function isSimplePolygon(points: Point2[]): boolean {
  const n = points.length
  if (n < 3) return false
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue
      const [a, b, c, d] = [points[i]!, points[(i + 1) % n]!, points[j]!, points[(j + 1) % n]!]
      if (cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0) return false
    }
  }
  return true
}

export function polygonArea(points: Point2[]): number {
  let sum = 0
  points.forEach(([x, y], i) => {
    const [nx, ny] = points[(i + 1) % points.length]!
    sum += x * ny - nx * y
  })
  return Math.abs(sum) / 2
}

export function polygonProblem(points: Point2[]): string | null {
  if (points.length < 3) return 'Marca al menos tres puntos.'
  if (!isSimplePolygon(points)) return 'Los lados se cruzan. Ajusta los vértices.'
  if (polygonArea(points) < 0.0004) return 'El área es demasiado pequeña.'
  return null
}

export const clamp01 = (value: number) => Math.min(1, Math.max(0, value))
const round = (value: number) => Math.round(clamp01(value) * 1e5) / 1e5

/** Valida un archivo importado antes de confiar en el. */
export function parseCalibration(text: string, cameraId: string, spotIds: Set<string>): Calibration {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new Error('El archivo no es un JSON válido.')
  }
  const data = raw as Partial<Calibration>
  if (!data || typeof data !== 'object' || !Array.isArray(data.spots)) throw new Error('El archivo no contiene una calibración.')
  const polygon = (value: unknown, name: string): Point2[] => {
    if (!Array.isArray(value)) throw new Error(`${name}: falta el polígono.`)
    const points = value.map((point): Point2 => {
      if (!Array.isArray(point) || point.length !== 2 || !point.every((v) => typeof v === 'number' && v >= 0 && v <= 1)) {
        throw new Error(`${name}: las coordenadas deben estar entre 0 y 1.`)
      }
      return [round(point[0] as number), round(point[1] as number)]
    })
    const problem = polygonProblem(points)
    if (problem) throw new Error(`${name}: ${problem}`)
    return points
  }
  return {
    cameraId,
    version: 0,
    updatedAt: null,
    frame:
      data.frame && data.frame.width > 0 && data.frame.height > 0 ? { width: data.frame.width, height: data.frame.height } : null,
    spots: data.spots.map((item) => {
      if (!spotIds.has(item.spotId)) throw new Error(`El espacio ${item.spotId} no existe en este residencial.`)
      return { spotId: item.spotId, polygon: polygon(item.polygon, item.spotId) }
    }),
    privacyMasks: (data.privacyMasks ?? []).map((item, i) => ({ id: item.id || `mask-${i + 1}`, polygon: polygon(item.polygon, 'Máscara') })),
  }
}

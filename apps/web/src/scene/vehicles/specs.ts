import type { VehicleType } from '@/types/domain'

/**
 * Definicion de cada carroceria. Eje x hacia delante, y hacia arriba, metros.
 * Las curvas van de la cola (x negativa) a la nariz (x positiva).
 */
export interface CarSpec {
  length: number
  width: number
  /** Silueta superior en el plano central. */
  roofline: [number, number][]
  /** Linea de hombro: separa carroceria inferior y cabina. */
  belt: [number, number][]
  /** Borde inferior de la carroceria. */
  sill: [number, number][]
  wheel: { front: number; rear: number; radius: number; width: number; arch: number }
  /** Inclinacion lateral de la cabina: metros hacia dentro por metro de altura. */
  tumble: number
  /** Caida de la luneta y el parabrisas en planta. */
  glassBow: number
  /** Limites de los cristales sobre la silueta. */
  windshield: [cowl: number, header: number]
  rearGlass: [top: number, bottom: number]
  sideGlass: [rear: number, front: number]
  pillars: number[]
  doors: number[]
  noseRadius: number
  tailRadius: number
  /** Revestimiento plastico inferior; 0 = sin revestimiento. */
  cladding: number
  headlight: { y: number; h: number; inner: number; outer: number; slant: number; round?: boolean }
  taillight: { y: number; h: number; inner: number; outer: number; slant: number }
  grille: { y: number; h: number; half: number; bars: number }
  intake: { y: number; h: number; half: number }
  plateY: number
  rails: boolean
  spare: boolean
  roofRibs: boolean
  spoiler: boolean
}

const sedan: CarSpec = {
  length: 4.56,
  width: 1.79,
  roofline: [
    [-2.28, 0.93], [-2.12, 1.04], [-1.72, 1.085], [-1.5, 1.12], [-0.86, 1.4], [-0.35, 1.455], [0.1, 1.45], [0.42, 1.385],
    [1.12, 1.0], [1.3, 0.955], [1.75, 0.86], [2.1, 0.745], [2.28, 0.62],
  ],
  belt: [[-2.28, 0.86], [-1.9, 0.985], [-1.2, 0.98], [0, 0.93], [1.0, 0.905], [1.5, 0.84], [2.05, 0.71], [2.28, 0.58]],
  sill: [[-2.28, 0.34], [-1.95, 0.23], [-1.2, 0.18], [1.2, 0.18], [1.95, 0.2], [2.28, 0.25]],
  wheel: { front: 1.36, rear: -1.32, radius: 0.325, width: 0.215, arch: 0.375 },
  tumble: 0.43,
  glassBow: 0.2,
  windshield: [1.15, 0.36],
  rearGlass: [-0.82, -1.56],
  sideGlass: [-1.3, 0.98],
  pillars: [0.02],
  doors: [0.94, -0.02, -1.0],
  noseRadius: 0.62,
  tailRadius: 0.5,
  cladding: 0,
  headlight: { y: 0.655, h: 0.115, inner: 0.5, outer: 1.32, slant: 0.17 },
  taillight: { y: 0.83, h: 0.145, inner: 0.42, outer: 1.2, slant: 0.05 },
  grille: { y: 0.55, h: 0.075, half: 0.42, bars: 3 },
  intake: { y: 0.33, h: 0.13, half: 0.58 },
  plateY: 0.71,
  rails: false,
  spare: false,
  roofRibs: false,
  spoiler: false,
}

const suv: CarSpec = {
  length: 4.6,
  width: 1.88,
  roofline: [
    [-2.3, 1.0], [-2.24, 1.12], [-1.98, 1.44], [-1.76, 1.6], [-1.3, 1.665], [-0.5, 1.69], [0.1, 1.675], [0.42, 1.6],
    [1.08, 1.17], [1.24, 1.12], [1.75, 1.03], [2.12, 0.9], [2.3, 0.76],
  ],
  belt: [[-2.3, 0.94], [-2.05, 1.11], [-1.2, 1.09], [0, 1.045], [1.0, 1.04], [1.6, 0.98], [2.08, 0.85], [2.3, 0.72]],
  sill: [[-2.3, 0.42], [-1.98, 0.3], [-1.2, 0.235], [1.2, 0.235], [1.95, 0.27], [2.3, 0.33]],
  wheel: { front: 1.38, rear: -1.33, radius: 0.37, width: 0.24, arch: 0.43 },
  tumble: 0.33,
  glassBow: 0.17,
  windshield: [1.1, 0.36],
  rearGlass: [-1.82, -2.2],
  sideGlass: [-1.82, 0.93],
  pillars: [0.02, -1.02],
  doors: [0.92, -0.02, -1.0],
  noseRadius: 0.58,
  tailRadius: 0.44,
  cladding: 0.36,
  headlight: { y: 0.82, h: 0.12, inner: 0.52, outer: 1.32, slant: 0.14 },
  taillight: { y: 0.98, h: 0.17, inner: 0.46, outer: 1.18, slant: 0.03 },
  grille: { y: 0.77, h: 0.14, half: 0.46, bars: 4 },
  intake: { y: 0.45, h: 0.12, half: 0.6 },
  plateY: 0.8,
  rails: true,
  spare: false,
  roofRibs: false,
  spoiler: true,
}

const jeepeta: CarSpec = {
  length: 4.8,
  width: 1.86,
  roofline: [
    [-2.4, 1.08], [-2.38, 1.2], [-2.27, 1.66], [-2.12, 1.86], [-1.7, 1.93], [-0.4, 1.94], [0.32, 1.9], [0.52, 1.81],
    [0.98, 1.27], [1.12, 1.215], [1.7, 1.165], [2.22, 1.1], [2.4, 0.98],
  ],
  belt: [[-2.4, 1.04], [-2.25, 1.17], [-1.2, 1.17], [0, 1.16], [0.95, 1.15], [1.6, 1.11], [2.2, 1.04], [2.4, 0.94]],
  sill: [[-2.4, 0.55], [-2.05, 0.46], [-1.2, 0.39], [1.2, 0.39], [2.0, 0.45], [2.4, 0.52]],
  wheel: { front: 1.45, rear: -1.42, radius: 0.4, width: 0.25, arch: 0.475 },
  tumble: 0.17,
  glassBow: 0.07,
  windshield: [1.0, 0.5],
  rearGlass: [-2.17, -2.355],
  sideGlass: [-2.16, 0.82],
  pillars: [0.02, -0.98],
  doors: [0.84, -0.04, -0.98],
  noseRadius: 0.26,
  tailRadius: 0.26,
  cladding: 0,
  headlight: { y: 0.92, h: 0.16, inner: 0.56, outer: 0.93, slant: 0, round: true },
  taillight: { y: 0.84, h: 0.25, inner: 0.74, outer: 1.02, slant: 0 },
  grille: { y: 0.92, h: 0.15, half: 0.5, bars: 5 },
  intake: { y: 0.62, h: 0.07, half: 0.7 },
  plateY: 0.8,
  rails: false,
  spare: false,
  roofRibs: true,
  spoiler: false,
}

const compact: CarSpec = {
  length: 3.98,
  width: 1.71,
  roofline: [
    [-1.99, 0.96], [-1.93, 1.08], [-1.7, 1.36], [-1.5, 1.47], [-1.0, 1.52], [-0.3, 1.53], [0.18, 1.51], [0.46, 1.43],
    [1.12, 1.04], [1.26, 0.995], [1.6, 0.9], [1.86, 0.775], [1.99, 0.65],
  ],
  belt: [[-1.99, 0.9], [-1.75, 1.02], [-0.9, 0.99], [0, 0.945], [1.05, 0.925], [1.5, 0.84], [1.84, 0.72], [1.99, 0.6]],
  sill: [[-1.99, 0.35], [-1.7, 0.24], [-1.0, 0.185], [1.0, 0.185], [1.7, 0.21], [1.99, 0.27]],
  wheel: { front: 1.23, rear: -1.24, radius: 0.31, width: 0.2, arch: 0.36 },
  tumble: 0.34,
  glassBow: 0.18,
  windshield: [1.14, 0.4],
  rearGlass: [-1.54, -1.89],
  sideGlass: [-1.46, 0.98],
  pillars: [-0.08],
  doors: [0.94, -0.12, -0.98],
  noseRadius: 0.6,
  tailRadius: 0.44,
  cladding: 0,
  headlight: { y: 0.71, h: 0.135, inner: 0.46, outer: 1.22, slant: 0.2 },
  taillight: { y: 0.93, h: 0.21, inner: 0.56, outer: 1.0, slant: 0.02 },
  grille: { y: 0.6, h: 0.06, half: 0.36, bars: 2 },
  intake: { y: 0.36, h: 0.15, half: 0.54 },
  plateY: 0.72,
  rails: false,
  spare: false,
  roofRibs: false,
  spoiler: true,
}

const compactSuv: CarSpec = {
  length: 4.12,
  width: 1.7,
  roofline: [
    [-2.06, 1.05], [-2.03, 1.16], [-1.88, 1.52], [-1.72, 1.64], [-1.2, 1.68], [-0.3, 1.69], [0.16, 1.66], [0.4, 1.59],
    [1.0, 1.16], [1.14, 1.11], [1.6, 1.04], [1.92, 0.93], [2.06, 0.8],
  ],
  belt: [[-2.06, 1.0], [-1.86, 1.09], [-1.0, 1.07], [0, 1.035], [0.96, 1.03], [1.5, 0.98], [1.9, 0.88], [2.06, 0.76]],
  sill: [[-2.06, 0.46], [-1.75, 0.35], [-1.0, 0.29], [1.0, 0.29], [1.75, 0.32], [2.06, 0.39]],
  wheel: { front: 1.24, rear: -1.22, radius: 0.35, width: 0.215, arch: 0.41 },
  tumble: 0.26,
  glassBow: 0.13,
  windshield: [1.02, 0.35],
  rearGlass: [-1.76, -1.99],
  sideGlass: [-1.74, 0.86],
  pillars: [0.0, -0.94],
  doors: [0.86, -0.03, -0.92],
  noseRadius: 0.46,
  tailRadius: 0.36,
  cladding: 0.42,
  headlight: { y: 0.84, h: 0.14, inner: 0.5, outer: 1.12, slant: 0.06 },
  taillight: { y: 1.02, h: 0.24, inner: 0.62, outer: 1.0, slant: 0 },
  grille: { y: 0.83, h: 0.09, half: 0.4, bars: 3 },
  intake: { y: 0.53, h: 0.1, half: 0.56 },
  plateY: 0.72,
  rails: true,
  spare: true,
  roofRibs: false,
  spoiler: true,
}

export const CAR_SPECS: Record<VehicleType, CarSpec> = { sedan, suv, jeepeta, compact, compactSuv }

/** Interpolacion cubica monotona: respeta los puntos de control sin ondulaciones. */
export function curve(points: [number, number][]): (x: number) => number {
  const n = points.length
  const slope: number[] = []
  const tangent: number[] = []
  for (let i = 0; i < n - 1; i++) slope.push((points[i + 1]![1] - points[i]![1]) / (points[i + 1]![0] - points[i]![0]))
  tangent.push(slope[0]!)
  for (let i = 1; i < n - 1; i++) {
    const a = slope[i - 1]!
    const b = slope[i]!
    tangent.push(a * b <= 0 ? 0 : (2 * a * b) / (a + b))
  }
  tangent.push(slope[n - 2]!)
  return (x) => {
    if (x <= points[0]![0]) return points[0]![1]
    if (x >= points[n - 1]![0]) return points[n - 1]![1]
    let i = 0
    while (x > points[i + 1]![0]) i++
    const [x0, y0] = points[i]!
    const [x1, y1] = points[i + 1]!
    const h = x1 - x0
    const t = (x - x0) / h
    const t2 = t * t
    const t3 = t2 * t
    return (
      (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * h * tangent[i]! + (3 * t2 - 2 * t3) * y1 + (t3 - t2) * h * tangent[i + 1]!
    )
  }
}

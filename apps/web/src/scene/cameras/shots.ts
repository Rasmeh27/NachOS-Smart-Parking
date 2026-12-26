import { site, spotById } from '@/config/site'
import type { Insets } from '@/stores/sceneStore'

export interface Shot {
  target: [number, number, number]
  /** 0 = camara al sur; negativo = hacia el oeste. */
  azimuthDeg: number
  /** 0 = cenital, 90 = horizonte. */
  polarDeg: number
  /** Radio del area que debe quedar encuadrada, en metros. */
  radius: number
}

const xs = site.spots.map((spot) => spot.position[0])
const zs = site.spots.map((spot) => spot.position[1])
export const COURTYARD: [number, number, number] = [
  (Math.min(...xs) + Math.max(...xs)) / 2,
  0,
  (Math.min(...zs) + Math.max(...zs)) / 2,
]

export const HOME: Shot = { target: [COURTYARD[0] + 0.8, 1.6, COURTYARD[2] + 0.4], azimuthDeg: -34, polarDeg: 49, radius: 20 }
export const INTRO: Shot = { ...HOME, azimuthDeg: -58, polarDeg: 58, radius: 42 }
export const TOP: Shot = { target: [COURTYARD[0], 0, COURTYARD[2] + 1.6], azimuthDeg: 0, polarDeg: 0.5, radius: 16 }

export const ANGLES = {
  panoramic: HOME,
  courtyard: { target: [1.2, 1, -2.2], azimuthDeg: -26, polarDeg: 60, radius: 13 },
  zoneA: { target: [5.4, 0.8, -3], azimuthDeg: -52, polarDeg: 57, radius: 9.5 },
  zoneB: { target: [-5.6, 0.8, -3], azimuthDeg: 40, polarDeg: 55, radius: 9.5 },
  top: TOP,
} satisfies Record<string, Shot>

export type AngleId = keyof typeof ANGLES
export const ANGLE_LABELS: Record<AngleId, string> = {
  panoramic: 'Panorámica',
  courtyard: 'Patio',
  zoneA: 'Zona A',
  zoneB: 'Zona B',
  top: 'Superior',
}

export function spotShot(spotId: string, current: { azimuthDeg: number; polarDeg: number }): Shot {
  const spot = spotById.get(spotId)!
  return {
    target: [spot.position[0], 0.7, spot.position[1]],
    azimuthDeg: current.azimuthDeg,
    polarDeg: Math.max(current.polarDeg, 46),
    radius: 9.2,
  }
}

/** Distancia que encuadra un radio dentro del area libre de paneles. */
export function fitDistance(radius: number, fovDeg: number, width: number, height: number, insets: Insets): number {
  const focal = height / (2 * Math.tan((fovDeg * Math.PI) / 360))
  const freeWidth = Math.max(160, width - insets.left - insets.right)
  const freeHeight = Math.max(160, height - insets.top - insets.bottom)
  // En vertical se acepta recortar los lados: el patio queda grande y centrado en vez de diminuto
  const horizontal = radius * Math.min(1, Math.max(0.48, 0.22 + 0.62 * (width / height)))
  return Math.max((horizontal * focal) / (freeWidth / 2), (radius * 0.66 * focal) / (freeHeight / 2))
}

export const easeInOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2)
export const easeOut = (t: number) => 1 - (1 - t) ** 3.2

export const shortestAngle = (from: number, to: number) => {
  const delta = (((to - from) % 360) + 540) % 360
  return delta - 180
}

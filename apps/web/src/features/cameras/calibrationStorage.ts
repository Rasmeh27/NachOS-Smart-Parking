import { projectSpot } from '@/scene/cameras/virtualFeed'
import { site } from '@/config/site'
import { calibrations, vision } from '@/services/liveSource'
import type { Mode } from '@/stores/parkingStore'
import type { Calibration } from '@/types/domain'

const key = (cameraId: string) => `nachos.demo.calibration.${cameraId}`

const empty = (cameraId: string): Calibration => ({ cameraId, version: 0, updatedAt: null, frame: null, spots: [], privacyMasks: [] })

/** En la demo se parte de la proyeccion exacta de cada espacio; en vivo hay que dibujarla a mano. */
export function projectedCalibration(cameraId: string): Calibration {
  const zones = new Set(site.zones.filter((zone) => zone.cameraId === cameraId).map((zone) => zone.id))
  return {
    ...empty(cameraId),
    frame: { width: 1280, height: 720 },
    spots: site.spots
      .filter((spot) => zones.has(spot.zoneId))
      .flatMap((spot) => {
        const polygon = projectSpot(cameraId, spot.id)
        return polygon ? [{ spotId: spot.id, polygon }] : []
      }),
  }
}

export async function loadCalibration(mode: Mode, cameraId: string): Promise<Calibration> {
  if (mode === 'live') return calibrations.get(cameraId)
  try {
    const saved = localStorage.getItem(key(cameraId))
    if (saved) return JSON.parse(saved) as Calibration
  } catch {
    // Sin almacenamiento local la demo sigue funcionando con la proyeccion inicial
  }
  return projectedCalibration(cameraId)
}

export async function saveCalibration(mode: Mode, calibration: Calibration): Promise<Calibration> {
  if (mode === 'live') {
    const saved = await calibrations.save(calibration)
    // La vision tambien consulta los cambios por su cuenta: si no esta activa, no es un error
    await vision.reloadCalibration().catch(() => null)
    return saved
  }
  const saved = { ...calibration, version: calibration.version + 1, updatedAt: new Date().toISOString() }
  localStorage.setItem(key(calibration.cameraId), JSON.stringify(saved))
  return saved
}

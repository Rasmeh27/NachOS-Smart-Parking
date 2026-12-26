import raw from '@config/residential-demo/site.json'
import rawDemo from '@config/residential-demo/demo-initial.json'
import type { StatusReason, SpotStatus, VehicleLook } from '@/types/domain'
import type { SiteConfig } from '@/types/site'

export interface DemoInitialSpot {
  id: string
  status: SpotStatus
  reason?: StatusReason
  vehicle?: VehicleLook
  occupiedMinutes?: number
  /** false: ya estaba estacionado al iniciar, sin hora de llegada. */
  arrivalKnown?: boolean
  availableMinutes?: number
}

/** Comprueba las referencias cruzadas: un error de configuracion debe fallar al cargar, no en mitad de una animacion. */
export function validateSite(site: SiteConfig): string[] {
  const errors: string[] = []
  const zones = new Set(site.zones.map((zone) => zone.id))
  const cameras = new Set(site.cameras.map((camera) => camera.id))
  const seen = new Set<string>()
  for (const spot of site.spots) {
    if (seen.has(spot.id)) errors.push(`Espacio duplicado: ${spot.id}`)
    seen.add(spot.id)
    if (!zones.has(spot.zoneId)) errors.push(`${spot.id}: la zona ${spot.zoneId} no existe`)
    if (spot.size[0] <= 0 || spot.size[1] <= 0) errors.push(`${spot.id}: dimensiones no válidas`)
  }
  for (const zone of site.zones) {
    if (!cameras.has(zone.cameraId)) errors.push(`${zone.name}: la cámara ${zone.cameraId} no existe`)
  }
  for (const building of site.buildings) {
    const { x, z } = building.footprint
    if (x[0] >= x[1] || z[0] >= z[1]) errors.push(`${building.name}: huella no válida`)
    if (building.floors < 1) errors.push(`${building.name}: necesita al menos un piso`)
    for (const [side, modules] of Object.entries(building.facades)) {
      const length = side === 'north' || side === 'south' ? x[1] - x[0] : z[1] - z[0]
      for (const item of modules ?? []) {
        const width =
          item.type === 'ac' ? 0.85 : item.type === 'windowRow' ? item.spacing * (item.count - 1) + item.width : item.width
        if (item.at < 0 || item.at + width > length + 0.01) {
          errors.push(`${building.name} (${side}): "${item.type}" en ${item.at} m se sale de la fachada`)
        }
      }
    }
  }
  return errors
}

export const site = raw as unknown as SiteConfig

const problems = validateSite(site)
if (problems.length > 0) throw new Error(`Configuración del residencial no válida:\n- ${problems.join('\n- ')}`)

export const demoInitial = rawDemo as unknown as { spots: DemoInitialSpot[]; arrivals: VehicleLook[] }

export const spotById = new Map(site.spots.map((spot) => [spot.id, spot]))
export const zoneById = new Map(site.zones.map((zone) => [zone.id, zone]))
export const zoneName = (id: string) => zoneById.get(id)?.name ?? id

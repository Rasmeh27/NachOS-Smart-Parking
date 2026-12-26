export type Range = [number, number]
export interface Rect {
  x: Range
  z: Range
}

export type FacadeSide = 'north' | 'south' | 'east' | 'west'
export type AwningShape = 'slope' | 'barrel'
export type RailStyle = 'belly' | 'bars' | 'solidCorner'

interface ModuleBase {
  /** Distancia en metros desde la esquina izquierda, mirando la fachada desde fuera. */
  at: number
  /** Pisos en los que aparece (0 = planta baja). Por defecto, todos. */
  floors?: number[]
}

export interface WindowModule extends ModuleBase {
  type: 'window'
  width: number
  height: number
  sill: number
  awning?: AwningShape
  grille?: boolean
}

export interface WindowRowModule extends Omit<WindowModule, 'type'> {
  type: 'windowRow'
  count: number
  spacing: number
}

export interface BalconyModule extends ModuleBase {
  type: 'balcony'
  width: number
  depth: number
  rail: RailStyle
}

export interface EntranceModule extends ModuleBase {
  type: 'entrance'
  width: number
}

export interface AcModule extends ModuleBase {
  type: 'ac'
  /** Altura sobre el nivel del piso. */
  y: number
}

export type FacadeModule = WindowModule | WindowRowModule | BalconyModule | EntranceModule | AcModule

export interface BuildingConfig {
  id: string
  name: string
  footprint: Rect
  floors: number
  floorHeight: number
  awning: 'awningGreen' | 'awningRed' | 'awningMaroon'
  /** Altura del corte arquitectonico cuando el edificio obstruye la vista. */
  cutHeight: number
  roof: {
    bulkhead: { u: number; v: number; w: number; d: number; h: number }
    tanks: number
    units: number
  }
  facades: Partial<Record<FacadeSide, FacadeModule[]>>
}

export interface SpotConfig {
  id: string
  zoneId: string
  position: [number, number]
  /** Rumbo de la nariz del vehiculo: 0 = norte, 90 = este. */
  rotationDeg: number
  /** [ancho, largo] en metros. */
  size: [number, number]
}

export interface ZoneConfig {
  id: string
  name: string
  cameraId: string
  description: string
}

export interface CameraConfig {
  id: string
  name: string
  position: [number, number, number]
  target: [number, number, number]
  fovDeg: number
}

export type PlantMix = 'hedge' | 'tropical' | 'mixed' | 'flowers' | 'none'

export interface SiteConfig {
  id: string
  publicName: string
  timezone: string
  dimensionsAreEstimated: boolean
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number }
  sun: { azimuthDeg: number; elevationDeg: number; intensity: number }
  zones: ZoneConfig[]
  cameras: CameraConfig[]
  spots: SpotConfig[]
  traffic: {
    entry: [number, number, number]
    exit: [number, number, number]
    drivable: Rect[]
  }
  ground: {
    asphalt: Rect[]
    sidewalks: Rect[]
    planters: (Rect & { plants: PlantMix })[]
    lawns: Rect[]
  }
  props: {
    palms: { position: [number, number]; height: number }[]
    lamps: { position: [number, number]; height: number; headingDeg: number }[]
  }
  palette: Record<
    | 'wall'
    | 'wallAlt'
    | 'teal'
    | 'trim'
    | 'roof'
    | 'awningGreen'
    | 'awningRed'
    | 'awningMaroon'
    | 'metal'
    | 'glass'
    | 'door',
    string
  >
  buildings: BuildingConfig[]
}

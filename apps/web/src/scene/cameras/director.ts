import type { Shot } from './shots'

export interface FlyOptions {
  seconds?: number
  ease?: (t: number) => number
}

export interface CameraDriver {
  fly: (shot: Shot, options: FlyOptions) => void
  zoom: (factor: number) => void
  current: () => { azimuthDeg: number; polarDeg: number }
}

let driver: CameraDriver | null = null
let pending: { shot: Shot; options: FlyOptions } | null = null

/** Punto unico para mover la camara desde la interfaz, la demo y Studio Mode. */
export const director = {
  bind(next: CameraDriver) {
    driver = next
    if (pending) driver.fly(pending.shot, pending.options)
    pending = null
    return () => {
      if (driver === next) driver = null
    }
  },
  fly(shot: Shot, options: FlyOptions = {}) {
    if (driver) driver.fly(shot, options)
    else pending = { shot, options }
  },
  zoom: (factor: number) => driver?.zoom(factor),
  current: () => driver?.current() ?? { azimuthDeg: -34, polarDeg: 50 },
}

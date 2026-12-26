import * as THREE from 'three'
import { site, spotById } from '@/config/site'
import { spotPose } from '@/simulation/trafficPlanner'
import type { Point2 } from '@/types/domain'

/**
 * Camara simulada: vuelve a dibujar la escena desde el balcon configurado. Permite probar la vista de
 * camara, la calibracion y la comparacion sin una webcam. Nunca se presenta como video real.
 */
export interface CutHandle {
  /** Muestra el edificio completo y devuelve como restaurarlo. */
  open: () => () => void
}
export const cutHandles = new Set<CutHandle>()

const feeds = new Map<string, Set<HTMLCanvasElement>>()
export const activeFeeds = () => feeds

export function subscribeFeed(cameraId: string, canvas: HTMLCanvasElement): () => void {
  const set = feeds.get(cameraId) ?? new Set()
  set.add(canvas)
  feeds.set(cameraId, set)
  return () => {
    set.delete(canvas)
    if (set.size === 0) feeds.delete(cameraId)
  }
}

const FEED_ASPECT = 16 / 9

export function virtualCamera(cameraId: string): THREE.PerspectiveCamera {
  const config = site.cameras.find((camera) => camera.id === cameraId) ?? site.cameras[0]!
  const camera = new THREE.PerspectiveCamera(config.fovDeg, FEED_ASPECT, 0.1, 200)
  camera.position.set(...config.position)
  camera.lookAt(new THREE.Vector3(...config.target))
  camera.updateMatrixWorld()
  camera.updateProjectionMatrix()
  return camera
}

/** Superficie del espacio en el suelo, proyectada a coordenadas de imagen de 0 a 1. */
export function projectSpot(cameraId: string, spotId: string): Point2[] | null {
  const spot = spotById.get(spotId)
  if (!spot) return null
  const camera = virtualCamera(cameraId)
  const { x, y, heading } = spotPose(spot)
  const c = Math.cos(heading)
  const s = Math.sin(heading)
  const l = spot.size[1] / 2 - 0.1
  const w = spot.size[0] / 2 - 0.1
  const points = [[l, w], [l, -w], [-l, -w], [-l, w]].map(([a, b]) =>
    new THREE.Vector3(x + c * a! - s * b!, 0, y + s * a! + c * b!).project(camera),
  )
  if (points.some((p) => p.z > 1)) return null
  const polygon = points.map((p): Point2 => [(p.x + 1) / 2, (1 - p.y) / 2])
  const outside = polygon.every(([px, py]) => px < 0 || px > 1 || py < 0 || py > 1)
  return outside ? null : polygon.map(([px, py]): Point2 => [THREE.MathUtils.clamp(px, 0, 1), THREE.MathUtils.clamp(py, 0, 1)])
}

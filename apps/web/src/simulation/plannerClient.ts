import type { PlanRequest } from './planner.worker'
import type { Maneuver } from './trafficPlanner'

let worker: Worker | null = null
let nextId = 0
const waiting = new Map<number, (result: Maneuver | null) => void>()

/** Hay rutas en calculo: la exportacion de video espera para no perder cuadros. */
export const planning = () => waiting.size > 0

/** La busqueda puede tardar cientos de milisegundos: fuera del hilo principal no congela la escena. */
export function requestManeuver(request: PlanRequest): Promise<Maneuver | null> {
  if (!worker) {
    worker = new Worker(new URL('./planner.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<{ id: number; result: Maneuver | null }>) => {
      waiting.get(data.id)?.(data.result)
      waiting.delete(data.id)
    }
    worker.onerror = () => {
      for (const resolve of waiting.values()) resolve(null)
      waiting.clear()
      worker?.terminate()
      worker = null
    }
  }
  const id = nextId++
  return new Promise((resolve) => {
    waiting.set(id, resolve)
    worker!.postMessage({ id, request })
  })
}

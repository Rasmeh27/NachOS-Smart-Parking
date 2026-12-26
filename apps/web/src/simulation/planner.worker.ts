import { site } from '@/config/site'
import type { Pose } from './geometry2d'
import { TrafficPlanner } from './trafficPlanner'

export type PlanRequest =
  | { kind: 'arrival'; to: Pose; parked: Pose[] }
  | { kind: 'departure'; from: Pose; parked: Pose[] }
  | { kind: 'relocation'; from: Pose; to: Pose; parked: Pose[] }

const planner = new TrafficPlanner(site)

self.onmessage = ({ data }: MessageEvent<{ id: number; request: PlanRequest }>) => {
  const { id, request } = data
  const result =
    request.kind === 'arrival'
      ? planner.arrival(request.to, request.parked)
      : request.kind === 'relocation'
        ? planner.relocation(request.from, request.to, request.parked)
        : (() => {
            const path = planner.departure(request.from, request.parked)
            return path && { path, reversed: false }
          })()
  self.postMessage({ id, result })
}

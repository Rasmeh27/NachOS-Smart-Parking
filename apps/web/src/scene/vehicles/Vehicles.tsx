import { useFrame } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useRef } from 'react'
import * as THREE from 'three'
import { useShallow } from 'zustand/react/shallow'
import { prefersReducedMotion } from '@/hooks/useReducedMotion'
import { simClock } from '@/simulation/clock'
import { wrapAngle, type Pose } from '@/simulation/geometry2d'
import { sampleTimed } from '@/simulation/timedPath'
import { useParkingStore } from '@/stores/parkingStore'
import { useVehicleStore } from '@/stores/vehicleStore'
import { clampDelta, requestFrame, requestShadows } from '../runtime'
import { Car, type CarHandle } from './Car'

const GHOST = 0.42
const FADE = 0.7

function VehicleActor({ id }: { id: string }) {
  const actor = useVehicleStore((state) => state.actors[id])
  const unknown = useParkingStore((state) => (actor?.spotId ? state.spots[actor.spotId]?.status === 'UNKNOWN' : false))
  const car = useRef<CarHandle>(null)
  const pose = useRef<Pose | null>(null)
  const travel = useRef(0)
  const opacity = useRef(actor?.appear ? 0 : 1)

  const place = (next: Pose, lift = 0) => {
    const group = car.current?.group
    if (!group) return
    group.position.set(next.x, lift, next.y)
    group.rotation.y = -next.heading
    pose.current = next
  }

  // Coloca el vehiculo antes del primer cuadro para que nunca parpadee en el origen
  useLayoutEffect(() => {
    const current = useVehicleStore.getState().actors[id]
    if (!current || !car.current) return
    if (current.motion) {
      opacity.current = 0
      place(current.motion.path.points[0]!)
    } else place(current.rest)
    car.current.material.opacity = opacity.current
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  useEffect(() => {
    travel.current = 0
    requestShadows()
    return requestShadows
  }, [actor?.motion, actor?.rest, actor?.leaving, unknown])

  useFrame((_, rawDelta) => {
    const handle = car.current
    const current = useVehicleStore.getState().actors[id]
    if (!handle || !current) return
    const delta = clampDelta(rawDelta)
    let target = current.leaving ? 0 : unknown ? GHOST : 1
    let moving = false
    let brake = 0
    let reverse = 0
    let head = 0

    if (current.motion) {
      const { path, startedAt } = current.motion
      const t = simClock.now() - startedAt
      const sample = sampleTimed(path, t)
      place(sample)
      handle.drive(sample.travel - travel.current, sample.steer)
      travel.current = sample.travel
      const ahead = sampleTimed(path, t + 0.25)
      brake = Math.abs(ahead.speed) < Math.abs(sample.speed) - 0.12 || Math.abs(sample.speed) < 0.08 ? 1 : 0
      reverse = sample.gear === -1 ? 1 : 0
      head = 1
      if (current.motion.kind === 'enter') target = Math.min(1, t / FADE)
      if (current.motion.kind === 'exit') target = Math.min(1, (path.duration - t) / FADE)
      opacity.current = THREE.MathUtils.clamp(target, 0, 1)
      moving = !simClock.paused
    } else if (pose.current) {
      const from = pose.current
      const gap = Math.hypot(current.rest.x - from.x, current.rest.y - from.y)
      const turn = wrapAngle(current.rest.heading - from.heading)
      if (gap > 0.002 || Math.abs(turn) > 0.002) {
        const k = 1 - Math.exp(-delta * 7)
        place({ x: from.x + (current.rest.x - from.x) * k, y: from.y + (current.rest.y - from.y) * k, heading: from.heading + turn * k })
        moving = true
      }
      handle.drive(0, 0)
    }

    if (Math.abs(target - opacity.current) > 0.004) {
      const speed = prefersReducedMotion() ? 1 : 1 - Math.exp(-delta * 5)
      opacity.current += (target - opacity.current) * speed
      moving = true
    } else opacity.current = target
    const { material, lights } = handle
    const translucent = opacity.current < 0.995
    if (material.transparent !== translucent) {
      material.transparent = translucent
      material.needsUpdate = true
    }
    material.opacity = opacity.current
    handle.group.visible = opacity.current > 0.01
    const fade = 1 - Math.exp(-delta * 12)
    lights.x += (brake - lights.x) * fade
    lights.y += (reverse - lights.y) * fade
    lights.z += (head - lights.z) * fade
    if (Math.abs(brake - lights.x) + Math.abs(reverse - lights.y) + Math.abs(head - lights.z) > 0.03) moving = true

    if (current.leaving && opacity.current <= 0.01) useVehicleStore.getState().remove(id)
    if (moving) {
      requestShadows()
      requestFrame()
    }
  })

  if (!actor) return null
  return <Car ref={car} type={actor.look.type} color={actor.look.color} />
}

export function Vehicles() {
  const ids = useVehicleStore(useShallow((state) => Object.keys(state.actors)))
  return (
    <group name="vehicles">
      {ids.map((id) => (
        <VehicleActor key={id} id={id} />
      ))}
    </group>
  )
}

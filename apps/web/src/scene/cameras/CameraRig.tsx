import { CameraControls, PerspectiveCamera } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useReducedMotion } from '@/hooks/useReducedMotion'
import { useSceneStore, type Insets } from '@/stores/sceneStore'
import { clampDelta, requestFrame } from '../runtime'
import { director, type FlyOptions } from './director'
import { COURTYARD, easeInOut, easeOut, fitDistance, HOME, INTRO, shortestAngle, type Shot } from './shots'

const FOV = 30
const rad = THREE.MathUtils.degToRad
const deg = THREE.MathUtils.radToDeg

interface Flight {
  from: { azimuth: number; polar: number; distance: number; target: THREE.Vector3 }
  to: Shot
  elapsed: number
  seconds: number
  ease: (t: number) => number
}

export function CameraRig() {
  const controls = useRef<CameraControls>(null)
  const size = useThree((state) => state.size)
  const reducedMotion = useReducedMotion()
  const flight = useRef<Flight | null>(null)
  const shot = useRef<{ value: Shot; pristine: boolean }>({ value: HOME, pristine: true })
  const offset = useRef<Insets>({ top: 0, right: 0, bottom: 0, left: 0 })
  const scratch = useMemo(() => new THREE.Vector3(), [])

  const distanceFor = (radius: number) =>
    fitDistance(radius, FOV, size.width, size.height, useSceneStore.getState().insets)
  const distanceRef = useRef(distanceFor)
  distanceRef.current = distanceFor

  const place = (azimuth: number, polar: number, distance: number, x: number, y: number, z: number) => {
    const c = controls.current
    if (!c) return
    c.rotateTo(azimuth, polar, false)
    c.dollyTo(distance, false)
    c.moveTo(x, y, z, false)
  }

  useEffect(() => {
    const c = controls.current
    if (!c) return
    c.setBoundary(new THREE.Box3(new THREE.Vector3(-15, 0, -13), new THREE.Vector3(15, 5, 13)))
    c.boundaryEnclosesCamera = false
    const cancel = () => {
      flight.current = null
      shot.current.pristine = false
    }
    c.addEventListener('controlstart', cancel)

    const fly = (to: Shot, { seconds = 1.25, ease = easeInOut }: FlyOptions) => {
      const target = c.getTarget(new THREE.Vector3(), false)
      shot.current = { value: to, pristine: true }
      flight.current = {
        from: { azimuth: deg(c.azimuthAngle), polar: deg(c.polarAngle), distance: c.distance, target },
        to,
        elapsed: 0,
        seconds: reducedMotion ? 0 : seconds,
        ease,
      }
      requestFrame()
    }
    place(rad(INTRO.azimuthDeg), rad(INTRO.polarDeg), distanceRef.current(INTRO.radius), ...INTRO.target)
    const release = director.bind({
      fly,
      zoom: (factor) => {
        cancel()
        void c.dollyTo(THREE.MathUtils.clamp(c.distance * factor, c.minDistance, c.maxDistance), true)
        requestFrame()
      },
      current: () => ({ azimuthDeg: deg(c.azimuthAngle), polarDeg: deg(c.polarAngle) }),
    })
    fly(HOME, { seconds: 1.9, ease: easeOut })
    return () => {
      c.removeEventListener('controlstart', cancel)
      release()
    }
    // La introduccion ocurre una sola vez por montaje
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Si cambian los paneles o la ventana y nadie movio la camara, se reencuadra el plano actual
  useEffect(() => {
    const refit = () => {
      if (!shot.current.pristine || flight.current) return requestFrame()
      director.fly(shot.current.value, { seconds: 0.45 })
    }
    refit()
    return useSceneStore.subscribe((state, previous) => {
      if (state.insets !== previous.insets) refit()
    })
  }, [size.width, size.height])

  useFrame(({ camera, scene }, rawDelta) => {
    const delta = clampDelta(rawDelta)
    const insets = useSceneStore.getState().insets
    const current = offset.current
    let settling = false
    const k = 1 - Math.exp(-delta * 9)
    for (const side of ['top', 'right', 'bottom', 'left'] as const) {
      const gap = insets[side] - current[side]
      if (Math.abs(gap) < 0.4) current[side] = insets[side]
      else {
        current[side] += gap * k
        settling = true
      }
    }
    // La niebla acompana a la distancia: en vertical la camara se aleja y no debe lavar la escena
    if (scene.fog instanceof THREE.Fog && controls.current) {
      scene.fog.near = controls.current.distance + 32
      scene.fog.far = controls.current.distance + 185
    }
    const perspective = camera as THREE.PerspectiveCamera
    if (perspective.isPerspectiveCamera) {
      perspective.setViewOffset(
        size.width,
        size.height,
        -(current.left - current.right) / 2,
        -(current.top - current.bottom) / 2,
        size.width,
        size.height,
      )
    }

    const active = flight.current
    if (active) {
      active.elapsed += delta
      const t = active.seconds === 0 ? 1 : Math.min(1, active.elapsed / active.seconds)
      const e = active.ease(t)
      const { from, to } = active
      const azimuth = from.azimuth + shortestAngle(from.azimuth, to.azimuthDeg) * e
      const polar = THREE.MathUtils.lerp(from.polar, to.polarDeg, e)
      const distance = Math.exp(
        THREE.MathUtils.lerp(Math.log(from.distance), Math.log(distanceRef.current(to.radius)), e),
      )
      scratch.set(...to.target)
      const target = from.target.clone().lerp(scratch, e)
      place(rad(azimuth), rad(polar), distance, target.x, target.y, target.z)
      if (t >= 1) flight.current = null
      settling = true
    }
    if (settling) requestFrame()
  }, -1)

  return (
    <>
      <PerspectiveCamera makeDefault fov={FOV} near={1} far={420} position={[COURTYARD[0] - 40, 50, 60]} />
      <CameraControls
        ref={controls}
        minDistance={11}
        maxDistance={130}
        minPolarAngle={0}
        maxPolarAngle={rad(76)}
        smoothTime={0.14}
        draggingSmoothTime={0.04}
        dollySpeed={0.7}
        dollyToCursor={false}
      />
    </>
  )
}

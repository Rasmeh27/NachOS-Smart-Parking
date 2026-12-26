import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { requestFrame } from '../runtime'

export interface AnchorUpdate {
  x: number
  y: number
  /** Distancia a la camara en metros. */
  distance: number
  visible: boolean
  viewport: { width: number; height: number }
}

interface Anchor {
  position: THREE.Vector3
  update: (state: AnchorUpdate) => void
}

const anchors = new Set<Anchor>()

/** Sincroniza elementos HTML con puntos del mundo escribiendo en el DOM, sin renderizar React por cuadro. */
export function useAnchor(position: [number, number, number], update: (state: AnchorUpdate) => void) {
  const callback = useRef(update)
  callback.current = update
  const [x, y, z] = position
  useEffect(() => {
    const anchor: Anchor = { position: new THREE.Vector3(x, y, z), update: (state) => callback.current(state) }
    anchors.add(anchor)
    requestFrame()
    return () => {
      anchors.delete(anchor)
    }
  }, [x, y, z])
}

const projected = new THREE.Vector3()

export function AnchorProjector() {
  const size = useThree((state) => state.size)
  useFrame(({ camera }) => {
    camera.updateMatrixWorld()
    for (const anchor of anchors) {
      const distance = camera.position.distanceTo(anchor.position)
      projected.copy(anchor.position).project(camera)
      anchor.update({
        x: ((projected.x + 1) / 2) * size.width,
        y: ((1 - projected.y) / 2) * size.height,
        distance,
        visible: projected.z < 1 && Math.abs(projected.x) < 1.15 && Math.abs(projected.y) < 1.15,
        viewport: size,
      })
    }
  })
  return null
}

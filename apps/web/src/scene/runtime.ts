import type * as THREE from 'three'

/**
 * Puente minimo entre la logica (fuera de React Three Fiber) y el renderizado bajo demanda.
 * La escena no dibuja si nada cambia; las sombras solo se recalculan cuando algo se mueve.
 */
let invalidateFrame: (() => void) | null = null
let renderer: THREE.WebGLRenderer | null = null

export function bindRuntime(gl: THREE.WebGLRenderer, invalidate: () => void): () => void {
  renderer = gl
  invalidateFrame = invalidate
  return () => {
    renderer = null
    invalidateFrame = null
  }
}

export const requestFrame = () => invalidateFrame?.()

export function requestShadows(): void {
  if (renderer) renderer.shadowMap.needsUpdate = true
  invalidateFrame?.()
}

/** Tras una pausa del renderizado bajo demanda, el delta acumulado no debe dar un salto. */
export const clampDelta = (delta: number) => Math.min(delta, 1 / 20)

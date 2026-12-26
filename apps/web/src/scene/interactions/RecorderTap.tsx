import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useRef } from 'react'
import { RECORD_FPS, sceneRecorder } from '@/features/studio/recorder'
import { simClock } from '@/simulation/clock'
import { planning } from '@/simulation/plannerClient'
import { useParkingStore } from '@/stores/parkingStore'
import { FORMATS, useStudioStore } from '@/stores/studioStore'
import { requestFrame } from '../runtime'

const pause = (ms = 0) => new Promise((resolve) => window.setTimeout(resolve, ms))

/**
 * Demo: exporta cuadro a cuadro con el reloj de la simulacion, a 60 FPS exactos aunque el equipo sea lento.
 * En vivo: captura en tiempo real y descarta cuadros si el codificador se atrasa.
 */
function ActiveTap() {
  const { gl, size, clock, setDpr, setFrameloop, advance } = useThree()
  const format = useStudioStore((state) => state.format)
  const offline = useParkingStore((state) => state.mode === 'demo')
  const pending = useRef<Promise<void> | null>(null)
  const time = useRef(0)
  const startedAt = useRef(0)

  useEffect(() => {
    const previousDpr = gl.getPixelRatio()
    const { width, height } = FORMATS[format]
    setDpr(Math.min(4, Math.max(width / size.width, height / size.height)))
    startedAt.current = performance.now()
    let active = true

    const run = async () => {
      setFrameloop('never')
      await pause(60)
      const step = 1 / RECORD_FPS
      const origin = clock.elapsedTime
      let lastYield = performance.now()
      for (let frame = 1; active; frame++) {
        // Con la ruta aun en calculo, avanzar el reloj dejaria al vehiculo atrasado respecto al guion
        while (active && (planning() || simClock.paused)) await pause(4)
        if (!active) break
        simClock.step(step)
        // Deja que el guion reaccione a los temporizadores vencidos antes de dibujar
        await Promise.resolve()
        time.current = (frame - 1) * step
        advance(origin + frame * step)
        await pending.current
        if (performance.now() - lastYield > 24) {
          await pause()
          lastYield = performance.now()
        }
      }
    }
    if (offline) void run()
    else requestFrame()
    return () => {
      active = false
      setFrameloop('demand')
      setDpr(previousDpr)
      window.setTimeout(requestFrame, 50)
    }
    // La resolucion se fija al empezar a grabar
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const busy = useRef(false)
  useFrame(() => {
    if (offline) {
      pending.current = sceneRecorder.capture(gl.domElement, time.current)
      return
    }
    if (!busy.current) {
      busy.current = true
      sceneRecorder.capture(gl.domElement, (performance.now() - startedAt.current) / 1000).finally(() => {
        busy.current = false
      })
    }
    requestFrame()
  }, 2)
  return null
}

export function RecorderTap() {
  const recording = useStudioStore((state) => state.recording)
  return recording ? <ActiveTap /> : null
}

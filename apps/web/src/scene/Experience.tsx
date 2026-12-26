import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useState } from 'react'
import * as THREE from 'three'
import { useSceneStore } from '@/stores/sceneStore'
import { useStudioStore } from '@/stores/studioStore'
import { Buildings } from './buildings/Building'
import { CameraRig } from './cameras/CameraRig'
import { VirtualCameraRenderer } from './cameras/VirtualCameraRenderer'
import { Context } from './environment/Context'
import { Ground } from './environment/Ground'
import { Vegetation } from './environment/Vegetation'
import { AnchorProjector } from './interactions/anchors'
import { RecorderTap } from './interactions/RecorderTap'
import { Effects } from './lighting/Effects'
import { Lighting, SKY } from './lighting/Lighting'
import { SpotMarkers } from './parking/SpotMarkers'
import { QualityGovernor } from './quality'
import { bindRuntime, requestShadows } from './runtime'
import { Vehicles } from './vehicles/Vehicles'

/**
 * Compila los materiales en paralelo antes del primer cuadro. Sin esto, el navegador se congela varios
 * segundos la primera vez, justo cuando la interfaz ya deberia poder usarse.
 */
function Runtime({ onCompiled }: { onCompiled: () => void }) {
  const { gl, scene, camera, invalidate } = useThree()
  const setReady = useSceneStore((state) => state.setReady)
  useEffect(() => {
    gl.localClippingEnabled = true
    gl.shadowMap.autoUpdate = false
    gl.debug.checkShaderErrors = import.meta.env.DEV
    const release = bindRuntime(gl, invalidate)
    let cancelled = false
    let frame = 0
    const reveal = () => {
      if (cancelled) return
      onCompiled()
      requestShadows()
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          requestShadows()
          setReady()
        })
      })
    }
    // Las variantes dependen del destino: con posprocesado se dibuja en un buffer lineal
    const probe = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType })
    gl.setRenderTarget(probe)
    const task = gl.compileAsync(scene, camera)
    gl.setRenderTarget(null)
    task.then(reveal, reveal).finally(() => probe.dispose())
    return () => {
      cancelled = true
      cancelAnimationFrame(frame)
      release()
    }
    // Solo al montar: los cambios de calidad posteriores compilan sobre la marcha
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return null
}

function AutoQuality() {
  const governor = useMemo(() => new QualityGovernor(), [])
  useFrame(() => {
    const { quality, qualityMode, setAutoQuality } = useSceneStore.getState()
    if (qualityMode !== 'auto' || document.hidden || useStudioStore.getState().recording) return
    const next = governor.frame(performance.now(), quality)
    if (next) setAutoQuality(next)
  })
  return null
}

const DPR = { high: [1, 1.75], medium: [0.9, 1.4], low: [0.75, 1] } as const

export function Experience({ children }: { children?: React.ReactNode }) {
  const quality = useSceneStore((state) => state.quality)
  const [compiled, setCompiled] = useState(false)
  return (
    <Canvas
      frameloop={compiled ? 'demand' : 'never'}
      shadows={{ type: THREE.PCFShadowMap }}
      dpr={DPR[quality] as unknown as [number, number]}
      gl={{ antialias: false, powerPreference: 'high-performance', toneMapping: THREE.ACESFilmicToneMapping }}
      style={{ touchAction: 'none' }}
    >
      <color attach="background" args={[SKY]} />
      <fog attach="fog" args={[SKY, 85, 235]} />
      {compiled && <AutoQuality />}
      <CameraRig />
      <Lighting />
      <Ground />
      <Buildings />
      <Vegetation />
      <Context />
      <SpotMarkers />
      <Vehicles />
      <AnchorProjector />
      <VirtualCameraRenderer />
      <RecorderTap />
      {children}
      <Effects />
      <Runtime onCompiled={() => setCompiled(true)} />
    </Canvas>
  )
}

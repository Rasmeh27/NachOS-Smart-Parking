import { Environment, Lightformer } from '@react-three/drei'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { site } from '@/config/site'
import { useSceneStore } from '@/stores/sceneStore'
import { requestShadows } from '../runtime'

export const SKY = '#f3efe8'

const SKY_SHADER = {
  side: THREE.BackSide,
  depthWrite: false,
  uniforms: {},
  vertexShader: /* glsl */ `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `varying vec3 vDir; void main(){
    float h = vDir.y;
    vec3 zenith = vec3(0.50, 0.66, 0.92) * 1.15;
    vec3 horizon = vec3(1.0, 0.95, 0.88) * 1.2;
    vec3 ground = vec3(0.62, 0.57, 0.50) * 0.75;
    vec3 c = h > 0.0 ? mix(horizon, zenith, pow(h, 0.55)) : mix(horizon, ground, smoothstep(0.0, 0.22, -h));
    gl_FragColor = vec4(c, 1.0); }`,
}

/** Direccion hacia el sol: 0 = norte (-z), 90 = este (+x). */
export function sunDirection(azimuthDeg: number, elevationDeg: number): THREE.Vector3 {
  const azimuth = THREE.MathUtils.degToRad(azimuthDeg)
  const elevation = THREE.MathUtils.degToRad(elevationDeg)
  return new THREE.Vector3(
    Math.sin(azimuth) * Math.cos(elevation),
    Math.sin(elevation),
    -Math.cos(azimuth) * Math.cos(elevation),
  )
}

export function Lighting() {
  const quality = useSceneStore((state) => state.quality)
  const light = useRef<THREE.DirectionalLight>(null)
  const { azimuthDeg, elevationDeg, intensity } = site.sun
  const position = useMemo(() => sunDirection(azimuthDeg, elevationDeg).multiplyScalar(70), [azimuthDeg, elevationDeg])
  const mapSize = quality === 'high' ? 4096 : quality === 'medium' ? 2048 : 1024

  useEffect(() => {
    const shadow = light.current?.shadow
    if (!shadow) return
    // El tamano del mapa solo se aplica al crearlo de nuevo
    shadow.map?.dispose()
    shadow.map = null
    shadow.mapSize.set(mapSize, mapSize)
    requestShadows()
  }, [mapSize])

  return (
    <>
      <Environment resolution={256} frames={1} background={false} environmentIntensity={0.62}>
        <mesh scale={90}>
          <sphereGeometry args={[1, 32, 24]} />
          <shaderMaterial args={[SKY_SHADER]} />
        </mesh>
        {/* Difusores: dan reflejos alargados y limpios a carrocerias y cristales */}
        <Lightformer form="rect" intensity={1.7} color="#fffaf1" position={[-14, 26, 14]} scale={[30, 11, 1]} target={[0, 0, 0]} />
        <Lightformer form="rect" intensity={1.0} color="#eef3ff" position={[18, 22, -12]} scale={[34, 8, 1]} target={[0, 0, 0]} />
        <Lightformer form="rect" intensity={0.8} color="#fff3e0" position={[0, 9, 30]} scale={[40, 5, 1]} target={[0, 0, 0]} />
      </Environment>
      <hemisphereLight args={['#dfe9fb', '#d9c7a8', 0.42]} />
      <directionalLight
        ref={light}
        castShadow
        position={position}
        intensity={intensity}
        color="#fff1dc"
        shadow-bias={-0.00018}
        shadow-normalBias={0.035}
        shadow-radius={quality === 'low' ? 1.5 : 3.2}
        shadow-camera-near={5}
        shadow-camera-far={150}
        shadow-camera-left={-40}
        shadow-camera-right={40}
        shadow-camera-top={36}
        shadow-camera-bottom={-36}
      />
    </>
  )
}

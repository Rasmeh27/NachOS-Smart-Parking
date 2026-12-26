import { OrbitControls } from '@react-three/drei'
import { Canvas } from '@react-three/fiber'
import * as THREE from 'three'
import type { VehicleType } from '@/types/domain'
import { Effects } from '@/scene/lighting/Effects'
import { Lighting, SKY } from '@/scene/lighting/Lighting'
import { Car } from '@/scene/vehicles/Car'

const LINEUP: [VehicleType, string][] = [
  ['compactSuv', '#23405c'], ['jeepeta', '#eceae4'], ['suv', '#6d7076'], ['sedan', '#4d1f2f'], ['compact', '#f0efec'],
]

/** Banco de pruebas visual de vehiculos (solo desarrollo): /?lab=cars&az=35&el=18&d=16&only=sedan */
export function CarLab() {
  const params = new URLSearchParams(window.location.search)
  const num = (key: string, fallback: number) => Number(params.get(key) ?? fallback)
  const only = params.get('only')
  const cars = only ? LINEUP.filter(([type]) => type === only) : LINEUP
  const az = (num('az', 35) * Math.PI) / 180
  const el = (num('el', 20) * Math.PI) / 180
  const d = num('d', 24)
  return (
    <Canvas dpr={1.5} camera={{ fov: 24, position: [Math.sin(az) * Math.cos(el) * d, Math.sin(el) * d + 0.6, Math.cos(az) * Math.cos(el) * d] }} shadows={{ type: THREE.PCFShadowMap }} gl={{ toneMapping: THREE.ACESFilmicToneMapping }}>
      <color attach="background" args={[SKY]} />
      <Lighting />
      {cars.map(([type, color], i) => (
        <group key={type} position={[0, 0, (i - (cars.length - 1) / 2) * 2.7]}>
          <Car type={type} color={color} />
        </group>
      ))}
      <mesh rotation-x={-Math.PI / 2} receiveShadow>
        <planeGeometry args={[80, 80]} />
        <meshStandardMaterial color="#8c8d90" roughness={0.9} />
      </mesh>
      <OrbitControls target={[0, 0.7, 0]} />
      <Effects />
    </Canvas>
  )
}

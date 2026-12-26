import { useEffect, useImperativeHandle, useMemo, useRef, type Ref } from 'react'
import * as THREE from 'three'
import type { VehicleType } from '@/types/domain'
import { carModel } from './buildCar'
import { createCarMaterial, type CarMaterial } from './carMaterial'

export interface CarHandle {
  group: THREE.Group
  /** Gira las ruedas segun la distancia recorrida y orienta las delanteras. */
  drive: (distance: number, steer: number) => void
  lights: THREE.Vector4
  material: CarMaterial
}

interface CarProps {
  type: VehicleType
  color: string
  ref?: Ref<CarHandle>
}

/** El origen esta en el centro del vehiculo, a nivel del suelo, con la nariz hacia +x. */
export function Car({ type, color, ref }: CarProps) {
  const model = useMemo(() => carModel(type), [type])
  const material = useMemo(() => createCarMaterial(model.spec, color), [model, color])
  const group = useRef<THREE.Group>(null)
  const wheels = useRef<(THREE.Group | null)[]>([])
  const spin = useRef(0)
  useEffect(() => () => material.dispose(), [material])

  useImperativeHandle(
    ref,
    () => ({
      group: group.current!,
      material,
      lights: material.lights,
      drive: (distance, steer) => {
        spin.current -= distance / model.spec.wheel.radius
        wheels.current.forEach((wheel, i) => {
          if (!wheel) return
          const left = i % 2 === 1
          wheel.rotation.y = (i < 2 ? -steer : 0) + (left ? Math.PI : 0)
          wheel.children[0]!.rotation.z = left ? -spin.current : spin.current
        })
      },
    }),
    [material, model],
  )

  const { front, rear, radius, width } = model.spec.wheel
  const track = model.spec.width / 2 - width / 2 - 0.035
  return (
    <group ref={group}>
      <mesh geometry={model.body} material={material} castShadow receiveShadow raycast={() => null} />
      {[[front, 1], [front, -1], [rear, 1], [rear, -1]].map(([x, side], i) => (
        <group
          key={i}
          ref={(node) => {
            wheels.current[i] = node
          }}
          position={[x!, radius, side! * track]}
          rotation-y={side === -1 ? Math.PI : 0}
        >
          <mesh geometry={model.wheel} material={material} castShadow receiveShadow raycast={() => null} />
        </group>
      ))}
    </group>
  )
}

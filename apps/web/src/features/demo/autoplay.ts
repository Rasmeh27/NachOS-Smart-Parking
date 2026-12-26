import { director } from '@/scene/cameras/director'
import { easeInOut, HOME, type Shot } from '@/scene/cameras/shots'
import { requestFrame } from '@/scene/runtime'
import { simClock } from '@/simulation/clock'
import { demoSource } from '@/simulation/demoSource'
import { useSceneStore } from '@/stores/sceneStore'
import { useSelectionStore } from '@/stores/selectionStore'
import { useStudioStore } from '@/stores/studioStore'
import { reportError, useUiStore } from '@/stores/uiStore'
import { useDemoStore } from './demoStore'

export const DEMO_SECONDS = 30

const gentle = (t: number) => (1 - Math.cos(Math.PI * t)) / 2
const TARGET = 'A-03'
const LEAVING = 'B-02'

const SHOTS = {
  opening: { ...HOME, azimuthDeg: -54, polarDeg: 53, radius: 25 },
  panorama: { ...HOME, azimuthDeg: -36, radius: 19.5 },
  arrival: { target: [4, 0.9, -2.6], azimuthDeg: -44, polarDeg: 54, radius: 10.5 },
  update: { target: [1.2, 1, -2], azimuthDeg: -30, polarDeg: 50, radius: 14.5 },
  departure: { target: [-3.6, 0.8, -0.6], azimuthDeg: 10, polarDeg: 50, radius: 11.5 },
} satisfies Record<string, Shot>

let controller: AbortController | null = null

/** Guion de 30 s. Los tiempos van en segundos de simulacion: pausa y velocidad afectan a todo por igual. */
async function script(signal: AbortSignal) {
  const { set } = useDemoStore.getState()
  const speed = useStudioStore.getState().speed
  const start = simClock.now()
  const until = (second: number) => simClock.sleep(Math.max(0, start + second - simClock.now()), signal)
  const fly = (shot: Shot, seconds: number) => director.fly(shot, { seconds: seconds / speed, ease: seconds > 3 ? gentle : easeInOut })
  const select = (id: string | null) => useSelectionStore.setState({ selectedId: id })
  const watch = (task: Promise<unknown>) => task.catch((error: unknown) => !signal.aborted && reportError(error))

  set({ caption: 'Vista general del residencial' })
  fly(SHOTS.opening, 0.01)
  await until(0.15)
  fly(SHOTS.panorama, 4.7)
  await until(4.9)

  set({ caption: `${TARGET} está disponible` })
  fly(SHOTS.arrival, 2.6)
  void watch(demoSource.simulateEntry({ spotId: TARGET, look: { type: 'suv', color: '#1d2026', label: 'SUV negra' }, seconds: 11.4 }))
  await until(6.4)
  select(TARGET)
  await until(10)

  set({ caption: 'Llega un vehículo y se estaciona' })
  await until(17.2)

  set({ caption: 'El mapa y los indicadores se actualizan' })
  fly(SHOTS.update, 2.4)
  await until(18.7)
  void watch(demoSource.simulateExit({ spotId: LEAVING, seconds: 9.4 }))
  await until(20.2)
  select(null)
  fly(SHOTS.departure, 2.2)
  await until(21)

  set({ caption: 'Otro vehículo sale' })
  await until(24.6)
  set({ caption: `${LEAVING} queda disponible` })
  select(LEAVING)
  await until(26.6)
  select(null)
  fly(SHOTS.panorama, 3.2)
  await until(DEMO_SECONDS)
}

export function stopDemo(): void {
  controller?.abort()
  controller = null
  simClock.setRate(1)
  simClock.resume()
  useDemoStore.getState().set({ playing: false, paused: false, caption: null })
}

export function resetDemo(): void {
  stopDemo()
  useSelectionStore.setState({ selectedId: null })
  demoSource.reset()
  useDemoStore.getState().set({ offline: false, busy: false })
  requestFrame()
}

export async function playDemo(): Promise<void> {
  resetDemo()
  const own = new AbortController()
  controller = own
  useSceneStore.setState({ buildingMode: 'auto', viewMode: 'perspective' })
  useUiStore.setState({ zone: null, filter: 'AVAILABLE' })
  simClock.setRate(useStudioStore.getState().speed)
  useDemoStore.getState().set({ playing: true, paused: false, startedAt: simClock.now() })
  try {
    await script(own.signal)
    if (own.signal.aborted) return
    const studio = useStudioStore.getState()
    if (studio.active && studio.loop && !studio.recording) return void playDemo()
    stopDemo()
  } catch (error) {
    if (!(error instanceof DOMException && error.name === 'AbortError')) {
      stopDemo()
      reportError(error)
    }
  }
}

export function togglePause(): void {
  const { paused, set } = useDemoStore.getState()
  if (paused) simClock.resume()
  else simClock.pause()
  set({ paused: !paused })
  requestFrame()
}

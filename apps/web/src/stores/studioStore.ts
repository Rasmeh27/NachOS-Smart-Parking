import { create } from 'zustand'
import type { AngleId } from '@/scene/cameras/shots'

export type StudioFormat = '16:9' | '9:16' | '4:5' | '1:1'

export const FORMATS: Record<StudioFormat, { label: string; use: string; width: number; height: number }> = {
  '16:9': { label: '16:9', use: 'Escritorio', width: 1920, height: 1080 },
  '9:16': { label: '9:16', use: 'Reel', width: 1080, height: 1920 },
  '4:5': { label: '4:5', use: 'Instagram', width: 1080, height: 1350 },
  '1:1': { label: '1:1', use: 'Cuadrado', width: 1080, height: 1080 },
}

interface StudioState {
  active: boolean
  format: StudioFormat
  angle: AngleId | null
  compare: boolean
  speed: number
  loop: boolean
  indicators: boolean
  logo: boolean
  subtitleGuide: boolean
  recording: boolean
  /** Escala de los rotulos respecto al tamano real del cuadro. */
  uiScale: number
  set: (patch: Partial<Omit<StudioState, 'set'>>) => void
}

const params = typeof window === 'undefined' ? new URLSearchParams() : new URLSearchParams(window.location.search)
const requested = params.get('studio')

export const useStudioStore = create<StudioState>((set) => ({
  active: requested !== null,
  format: requested && requested in FORMATS ? (requested as StudioFormat) : '16:9',
  angle: null,
  compare: params.get('compare') === '1',
  speed: 1,
  loop: false,
  indicators: true,
  logo: true,
  subtitleGuide: false,
  recording: false,
  uiScale: 1,
  set: (patch) => set(patch),
}))

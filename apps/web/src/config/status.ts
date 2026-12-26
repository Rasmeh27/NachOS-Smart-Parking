import { Ban, Check, CircleHelp, Car, Lock, Wrench, type LucideIcon } from 'lucide-react'
import type { SpotStatus, StatusReason } from '@/types/domain'

export interface StatusStyle {
  label: string
  plural: string
  icon: LucideIcon
  /** Color de interfaz. */
  color: string
  soft: string
  /** Color en la escena, compensado por el mapeo tonal. */
  scene: string
}

export const STATUS: Record<SpotStatus, StatusStyle> = {
  AVAILABLE: { label: 'Disponible', plural: 'Disponibles', icon: Check, color: '#0F7F52', soft: '#E4F5ED', scene: '#0fb873' },
  OCCUPIED: { label: 'Ocupado', plural: 'Ocupados', icon: Car, color: '#475569', soft: '#EEF1F5', scene: '#c6cfda' },
  UNKNOWN: { label: 'Por verificar', plural: 'Por verificar', icon: CircleHelp, color: '#8A5A12', soft: '#FCF2E1', scene: '#f0a93c' },
  RESERVED: { label: 'Reservado', plural: 'Reservados', icon: Lock, color: '#2F5FE0', soft: '#E9EFFE', scene: '#6f96ff' },
  BLOCKED: { label: 'Bloqueado', plural: 'Bloqueados', icon: Ban, color: '#52525B', soft: '#F0F0F2', scene: '#9a9aa4' },
  OUT_OF_SERVICE: { label: 'Fuera de servicio', plural: 'Fuera de servicio', icon: Wrench, color: '#52525B', soft: '#F0F0F2', scene: '#9a9aa4' },
}

const REASONS: Record<Exclude<StatusReason, null>, string> = {
  camera_disconnected: 'La cámara perdió la conexión. El estado real no se conoce.',
  no_signal_yet: 'Aún no hay lecturas de la cámara.',
  low_visibility: 'La cámara no ve este espacio con claridad.',
  occluded: 'Otro vehículo tapa parte de este espacio.',
  not_calibrated: 'Este espacio no está calibrado en la cámara.',
  confirming: 'Hay un cambio reciente; se está confirmando.',
  stale_data: 'La última lectura es demasiado antigua.',
  manual: 'Estado fijado manualmente.',
}
export const reasonText = (reason: StatusReason) => (reason ? REASONS[reason] : null)

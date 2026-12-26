import { Camera, ChartNoAxesColumn, History, House, Settings2, type LucideIcon } from 'lucide-react'
import type { Section } from '@/stores/uiStore'

export const NAV: { id: Section; label: string; short: string; icon: LucideIcon }[] = [
  { id: 'overview', label: 'Vista general', short: 'Mapa', icon: House },
  { id: 'cameras', label: 'Cámaras', short: 'Cámaras', icon: Camera },
  { id: 'history', label: 'Historial', short: 'Historial', icon: History },
  { id: 'stats', label: 'Estadísticas', short: 'Datos', icon: ChartNoAxesColumn },
  { id: 'settings', label: 'Configuración', short: 'Ajustes', icon: Settings2 },
]

import { ChevronDown, MapPin } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { cx, ProductName, Segmented } from '@/components/ui'
import { site } from '@/config/site'
import { stopDemo } from '@/features/demo/autoplay'
import { useNow } from '@/hooks/useNow'
import { formatClock } from '@/lib/time'
import type { ConnectionState } from '@/services/source'
import { useParkingStore, type Mode } from '@/stores/parkingStore'
import { useSelectionStore } from '@/stores/selectionStore'

const CONNECTION: Record<ConnectionState, { label: string; color: string }> = {
  simulated: { label: 'Simulación activa', color: '#9639fe' },
  connecting: { label: 'Conectando', color: '#E9A23B' },
  connected: { label: 'Conectado', color: '#16A36A' },
  disconnected: { label: 'Sin conexión', color: '#E05252' },
}

export function ConnectionStatus({ compact }: { compact?: boolean }) {
  const { connection, detail, vision } = useParkingStore(
    useShallow((state) => ({ connection: state.connection, detail: state.connectionDetail, vision: state.vision })),
  )
  const mode = useParkingStore((state) => state.mode)
  const idle = mode === 'live' && connection === 'connected' && !vision.running
  const { label, color } = idle ? { label: 'Sin cámara activa', color: '#E9A23B' } : CONNECTION[connection]
  return (
    <span role="status" title={detail ?? label} className="flex items-center gap-2 text-[13px] font-medium whitespace-nowrap">
      <span className="size-2 rounded-full" style={{ background: color, boxShadow: `0 0 0 3px ${color}26` }} />
      <span className={cx(compact && 'sr-only')}>{label}</span>
    </span>
  )
}

export function Clock() {
  return <time className="tabular text-[13px] font-medium whitespace-nowrap">{formatClock(useNow())}</time>
}

export function switchMode(mode: Mode) {
  stopDemo()
  useSelectionStore.setState({ selectedId: null })
  useParkingStore.getState().setMode(mode)
}

export function ModeSwitch({ className }: { className?: string }) {
  const mode = useParkingStore((state) => state.mode)
  return (
    <Segmented
      small
      label="Modo"
      value={mode}
      onChange={switchMode}
      className={className}
      options={[{ value: 'demo', label: 'Demo' }, { value: 'live', label: 'En vivo' }]}
    />
  )
}

/** Ubicaciones configuradas. Hoy hay una; el selector queda listo para mas. */
const LOCATIONS = [{ id: site.id, name: site.publicName }]

export function LocationSelect() {
  return (
    <label className="relative flex items-center gap-1.5 text-[13px] text-muted">
      <MapPin size={14} aria-hidden />
      <span className="sr-only">Ubicación</span>
      <select defaultValue={LOCATIONS[0]!.id} className="appearance-none rounded-md bg-transparent pr-4 font-medium text-ink">
        {LOCATIONS.map((location) => (
          <option key={location.id} value={location.id}>{location.name}</option>
        ))}
      </select>
      <ChevronDown size={13} className="pointer-events-none absolute right-0" aria-hidden />
    </label>
  )
}

export function Header() {
  return (
    <header className="flex items-start justify-between gap-3">
      <div className="panel pointer-events-auto flex h-14 items-center gap-4 rounded-2xl! px-4">
        <ProductName height={15} className="max-lg:hidden" />
        <span className="h-5 w-px bg-line max-lg:hidden" aria-hidden />
        <LocationSelect />
      </div>
      <div className="panel pointer-events-auto flex h-14 items-center gap-4 rounded-2xl! pr-2.5 pl-4">
        <ConnectionStatus />
        <span className="h-5 w-px bg-line" aria-hidden />
        <Clock />
        <ModeSwitch />
      </div>
    </header>
  )
}

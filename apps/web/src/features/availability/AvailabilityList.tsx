import { AnimatePresence, motion } from 'motion/react'
import { ChevronRight } from 'lucide-react'
import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { AnimatedNumber, cx, Segmented, StatusBadge } from '@/components/ui'
import { site, zoneById, zoneName } from '@/config/site'
import { reasonText, STATUS } from '@/config/status'
import { useNow } from '@/hooks/useNow'
import { elapsedSeconds, formatDuration, formatTimer } from '@/lib/time'
import { summarize, useParkingStore } from '@/stores/parkingStore'
import { useSelectionStore } from '@/stores/selectionStore'
import { useUiStore, type ListFilter } from '@/stores/uiStore'
import type { SpotState } from '@/types/domain'

const LINE: Record<ListFilter, string> = { AVAILABLE: '#16A36A', OCCUPIED: '#64748B', UNKNOWN: '#E9A23B' }

export function useZoneSpots(): SpotState[] {
  const zone = useUiStore((state) => state.zone)
  return useParkingStore(
    useShallow((state) => site.spots.filter((spot) => !zone || spot.zoneId === zone).map((spot) => state.spots[spot.id]!)),
  )
}

export function StatusTabs() {
  const spots = useZoneSpots()
  const summary = useMemo(() => summarize(spots), [spots])
  const { filter, setFilter } = useUiStore(useShallow((state) => ({ filter: state.filter, setFilter: state.setFilter })))
  const tabs: [ListFilter, number][] = [
    ['AVAILABLE', summary.available],
    ['OCCUPIED', summary.occupied],
    ['UNKNOWN', summary.unknown],
  ]
  return (
    <div role="tablist" aria-label="Filtrar por estado" className="grid grid-cols-3 gap-1">
      {tabs.map(([status, count]) => {
        const active = filter === status
        return (
          <button
            key={status}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => setFilter(status)}
            className={cx('relative rounded-xl px-2 pt-2 pb-3 text-left transition-colors duration-150', active ? 'bg-white/60' : 'hover:bg-white/60')}
          >
            <span
              className="block text-[32px] leading-none font-semibold tracking-tight"
              style={{ color: status === 'AVAILABLE' ? STATUS.AVAILABLE.color : undefined }}
            >
              <AnimatedNumber value={count} />
            </span>
            <span className="mt-1.5 block text-xs text-muted">{STATUS[status].plural}</span>
            <span
              className={cx('absolute inset-x-2 bottom-1 h-[3px] rounded-full transition-opacity duration-200', active ? 'opacity-100' : 'opacity-25')}
              style={{ background: LINE[status] }}
            />
          </button>
        )
      })}
    </div>
  )
}

/** Plano en miniatura: un bloque por espacio, en el orden real de cada zona. */
export function OccupancyStrip() {
  const spots = useZoneSpots()
  const summary = useMemo(() => summarize(spots), [spots])
  const selectedId = useSelectionStore((state) => state.selectedId)
  const { select, hover } = useSelectionStore.getState()
  return (
    <div>
      <div className="flex items-baseline justify-between text-[13px]">
        <span>
          <strong className="font-semibold">{summary.occupancyPct === null ? 'Sin datos' : <AnimatedNumber value={summary.occupancyPct} suffix=" %" />}</strong>
          <span className="text-muted"> de ocupación</span>
        </span>
        <span className="text-xs text-muted">{summary.available + summary.occupied} evaluables</span>
      </div>
      <div className="mt-2 flex gap-1">
        {spots.map((spot, i) => (
          <button
            key={spot.id}
            type="button"
            aria-label={`${spot.code}, ${STATUS[spot.status].label}`}
            onClick={() => select(spot.id)}
            onPointerEnter={() => hover(spot.id)}
            onPointerLeave={() => hover(null)}
            className={cx(
              'h-6 flex-1 rounded-md transition-[background-color,box-shadow] duration-300 hover:brightness-95',
              i > 0 && spots[i - 1]!.zoneId !== spot.zoneId && 'ml-2',
              selectedId === spot.id && 'ring-2 ring-primary ring-offset-1',
            )}
            style={{
              background:
                spot.status === 'AVAILABLE'
                  ? '#16A36A'
                  : spot.status === 'OCCUPIED'
                    ? '#cbd2dc'
                    : `repeating-linear-gradient(135deg, ${spot.status === 'UNKNOWN' ? '#f3c983 0 3px, #fbe9cd 3px 6px' : '#c9c9d2 0 3px, #ececf1 3px 6px'})`,
            }}
          />
        ))}
      </div>
    </div>
  )
}

export function ZoneFilter() {
  const { zone, setZone } = useUiStore(useShallow((state) => ({ zone: state.zone, setZone: state.setZone })))
  return (
    <Segmented
      small
      label="Filtrar por zona"
      value={zone ?? 'all'}
      onChange={(value) => setZone(value === 'all' ? null : value)}
      options={[{ value: 'all', label: 'Todas' }, ...site.zones.map((item) => ({ value: item.id, label: item.name }))]}
    />
  )
}

function AvailableCard({ spot }: { spot: SpotState }) {
  const now = useNow()
  const selected = useSelectionStore((state) => state.selectedId === spot.id)
  const { select, hover } = useSelectionStore.getState()
  return (
    <button
      type="button"
      onClick={() => select(spot.id)}
      onPointerEnter={() => hover(spot.id)}
      onPointerLeave={() => hover(null)}
      className={cx(
        'group block w-full tile overflow-hidden rounded-card text-left transition-[box-shadow,filter] duration-200',
        selected ? 'ring-2 ring-primary' : 'hover:brightness-[1.03]',
      )}
    >
      <span className="flex items-start justify-between px-3.5 pt-3">
        <span>
          <span className="tabular block text-[17px] leading-tight font-semibold">{spot.code}</span>
          <span className="block text-xs text-muted">{zoneById.get(spot.zoneId)?.description ?? zoneName(spot.zoneId)}</span>
        </span>
        <StatusBadge status={spot.status} />
      </span>
      <span className="flex items-center gap-2 px-3.5 pt-3.5 pb-3 text-[13px]" aria-hidden>
        <span>Acceso</span>
        <span className="relative flex-1 border-t border-dashed border-available">
          <span className="absolute -top-[4px] -left-0.5 size-[7px] rounded-full bg-available" />
          <span className="absolute -top-[4px] -right-0.5 size-[7px] rounded-full bg-available" />
        </span>
        <span className="tabular">{spot.code}</span>
      </span>
      <span className="flex items-center justify-between bg-[#121214]/90 py-2 pr-2 pl-3.5 text-[13px] text-white">
        <span className="tabular">Libre hace {formatDuration(elapsedSeconds(spot.availableSince, now))}</span>
        <span className="rounded-lg bg-[#3a3a41] px-3 py-1.5 font-medium transition-colors duration-150 group-hover:bg-primary">Ver en el mapa</span>
      </span>
    </button>
  )
}

function SpotRow({ spot }: { spot: SpotState }) {
  const now = useNow()
  const selected = useSelectionStore((state) => state.selectedId === spot.id)
  const { select, hover } = useSelectionStore.getState()
  const { icon: Icon, color, soft } = STATUS[spot.status]
  const since = spot.occupiedSince ?? spot.observedSince
  return (
    <button
      type="button"
      onClick={() => select(spot.id)}
      onPointerEnter={() => hover(spot.id)}
      onPointerLeave={() => hover(null)}
      className={cx(
        'flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors duration-150',
        selected ? 'border-primary bg-[#f9f3ff]' : 'border-transparent hover:bg-white/60',
      )}
    >
      <span className="grid size-9 shrink-0 place-items-center rounded-lg" style={{ background: soft, color }}>
        <Icon size={17} aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="tabular block font-semibold">{spot.code}</span>
        <span className="block truncate text-xs text-muted">
          {spot.status === 'OCCUPIED'
            ? spot.arrivalKnown ? zoneName(spot.zoneId) : 'Llegada desconocida'
            : (reasonText(spot.statusReason) ?? STATUS[spot.status].label)}
        </span>
      </span>
      {spot.status === 'OCCUPIED' && since && <span className="tabular text-[13px] font-medium">{formatTimer(elapsedSeconds(since, now))}</span>}
      <ChevronRight size={16} className="shrink-0 text-unknown" aria-hidden />
    </button>
  )
}

const EMPTY: Record<ListFilter, string> = {
  AVAILABLE: 'No hay espacios disponibles ahora. El próximo que se libere aparecerá aquí.',
  OCCUPIED: 'No hay vehículos estacionados en esta zona.',
  UNKNOWN: 'Todos los espacios tienen una lectura confirmada.',
}

export function SpotList() {
  const spots = useZoneSpots()
  const filter = useUiStore((state) => state.filter)
  const matches = spots.filter((spot) => spot.status === filter)
  const blind = spots.every((spot) => spot.status === 'UNKNOWN')
  const restricted = filter === 'UNKNOWN' ? spots.filter((spot) => ['RESERVED', 'BLOCKED', 'OUT_OF_SERVICE'].includes(spot.status)) : []
  return (
    <div className={cx('flex flex-col', filter === 'AVAILABLE' ? 'gap-2.5' : 'gap-0.5')}>
      <AnimatePresence initial={false} mode="popLayout">
        {[...matches, ...restricted].map((spot) => (
          <motion.div
            key={spot.id}
            layout
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97 }}
            transition={{ duration: 0.28, ease: [0.22, 0.8, 0.26, 1] }}
          >
            {spot.status === 'AVAILABLE' ? <AvailableCard spot={spot} /> : <SpotRow spot={spot} />}
          </motion.div>
        ))}
      </AnimatePresence>
      {matches.length + restricted.length === 0 && (
        <p className="rounded-card border border-dashed border-line px-4 py-6 text-center text-[13px] text-muted">{blind ? 'Sin lecturas de la cámara: no se sabe qué espacios están libres.' : EMPTY[filter]}</p>
      )}
    </div>
  )
}

import { useMemo, useState } from 'react'
import { Segmented } from '@/components/ui'
import { site } from '@/config/site'
import { addDays, localParts, zonedToUtc } from '@/lib/time'

export type Preset = 'today' | '7d' | '30d' | 'custom'

export function useRange(initial: Preset) {
  const today = localParts(Date.now()).date
  const [preset, setPreset] = useState<Preset>(initial)
  const [from, setFrom] = useState(addDays(today, -6))
  const [to, setTo] = useState(today)
  const [zoneId, setZoneId] = useState<string | null>(null)
  const range = useMemo(() => {
    const start = preset === 'today' ? today : preset === '7d' ? addDays(today, -6) : preset === '30d' ? addDays(today, -29) : from <= to ? from : to
    const end = preset === 'custom' ? (from <= to ? to : from) : today
    // El final es exclusivo: medianoche del dia siguiente en hora local
    return { from: zonedToUtc(start).toISOString(), to: zonedToUtc(addDays(end, 1)).toISOString() }
  }, [preset, from, to, today])
  return { preset, setPreset, from, setFrom, to, setTo, today, zoneId, setZoneId, range }
}

const DATE = 'h-10 rounded-xl tile px-3 text-[13px]'

export function RangeFilters({ state }: { state: ReturnType<typeof useRange> }) {
  return (
    <div className="mb-5 flex flex-wrap items-center gap-2">
      <Segmented
        label="Periodo"
        value={state.preset}
        onChange={state.setPreset}
        options={[{ value: 'today', label: 'Hoy' }, { value: '7d', label: '7 días' }, { value: '30d', label: '30 días' }, { value: 'custom', label: 'Personalizado' }]}
      />
      {state.preset === 'custom' && (
        <div className="flex items-center gap-2">
          <input type="date" aria-label="Desde" className={DATE} value={state.from} max={state.today} onChange={(event) => event.target.value && state.setFrom(event.target.value)} />
          <span className="text-muted">a</span>
          <input type="date" aria-label="Hasta" className={DATE} value={state.to} max={state.today} onChange={(event) => event.target.value && state.setTo(event.target.value)} />
        </div>
      )}
      <Segmented
        label="Zona"
        value={state.zoneId ?? 'all'}
        onChange={(value) => state.setZoneId(value === 'all' ? null : value)}
        options={[{ value: 'all', label: 'Todas' }, ...site.zones.map((zone) => ({ value: zone.id, label: zone.name }))]}
      />
    </div>
  )
}

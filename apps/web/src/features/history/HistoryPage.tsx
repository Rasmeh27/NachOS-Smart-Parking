import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { X } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Button, cx, Segmented, SimulatedTag } from '@/components/ui'
import { zoneName } from '@/config/site'
import { useNow } from '@/hooks/useNow'
import { elapsedSeconds, formatDayTime, formatDuration } from '@/lib/time'
import { PageHeader } from '@/pages/PageHeader'
import { currentSource } from '@/services/useSource'
import { useParkingStore } from '@/stores/parkingStore'
import { reportError, useUiStore } from '@/stores/uiStore'
import type { Alert, EventType } from '@/types/domain'
import { RangeFilters, useRange } from './range'

type Tab = 'sessions' | 'events' | 'alerts'
const PAGE = 25

const EVENT_LABELS: Record<EventType, string> = {
  entry: 'Entrada',
  exit: 'Salida',
  observed: 'Ya estaba ocupado',
  status_changed: 'Cambio de estado',
  alert: 'Alerta',
  signal_lost: 'Señal perdida',
  signal_restored: 'Señal recuperada',
}
const ALERT_STATUS: Record<Alert['status'], string> = { open: 'Abierta', dismissed: 'Descartada', confirmed: 'Confirmada', resolved: 'Resuelta' }

function Table({ head, children, empty }: { head: string[]; children: ReactNode; empty: boolean }) {
  return (
    <div className="overflow-hidden rounded-card tile">
      <div className="overflow-x-auto">
        <table className="w-full text-left text-[13px]">
          <thead>
            <tr className="border-b border-line text-muted">
              {head.map((label) => <th key={label} scope="col" className="px-4 py-3 font-medium whitespace-nowrap">{label}</th>)}
            </tr>
          </thead>
          <tbody className="[&_td]:px-4 [&_td]:py-3 [&_td]:whitespace-nowrap [&_tr:not(:last-child)]:border-b [&_tr]:border-[#f1f1f5]">{children}</tbody>
        </table>
      </div>
      {empty && <p className="px-4 py-12 text-center text-[13px] text-muted">No hay registros en este periodo. Prueba con un rango más amplio.</p>}
    </div>
  )
}

export function HistoryPage() {
  const mode = useParkingStore((state) => state.mode)
  const revision = useParkingStore((state) => state.revision)
  const spotId = useUiStore((state) => state.historySpot)
  const setSpot = useUiStore((state) => state.setHistorySpot)
  const filters = useRange('7d')
  const [tab, setTab] = useState<Tab>('sessions')
  const [offset, setOffset] = useState(0)
  const now = useNow()
  const params = { ...filters.range, zoneId: filters.zoneId, spotId, limit: PAGE, offset }
  useEffect(() => setOffset(0), [tab, filters.range, filters.zoneId, spotId])

  const base = { placeholderData: keepPreviousData }
  const sessions = useQuery({ ...base, queryKey: ['sessions', mode, params, revision], queryFn: () => currentSource().sessions(params), enabled: tab === 'sessions' })
  const events = useQuery({ ...base, queryKey: ['events', mode, params, revision], queryFn: () => currentSource().events(params), enabled: tab === 'events' })
  const alerts = useQuery({ ...base, queryKey: ['alerts', mode, filters.range, revision], queryFn: () => currentSource().alerts(filters.range), enabled: tab === 'alerts' })
  const active = { sessions, events, alerts }[tab]
  const alertRows = (alerts.data?.items ?? []).filter((alert) => (!spotId || alert.spotIds.includes(spotId)) && (!filters.zoneId || alert.spotIds.some((id) => id.startsWith(filters.zoneId!))))
  const total = tab === 'alerts' ? alertRows.length : (active.data?.total ?? 0)

  return (
    <div className="p-7 max-md:p-4">
      <PageHeader title="Historial" description="Horas en Santo Domingo.">
        {mode === 'demo' && <SimulatedTag />}
        <Segmented label="Tipo de registro" value={tab} onChange={setTab} options={[{ value: 'sessions', label: 'Sesiones' }, { value: 'events', label: 'Entradas y salidas' }, { value: 'alerts', label: 'Alertas' }]} />
      </PageHeader>
      <RangeFilters state={filters} />
      {spotId && (
        <button type="button" onClick={() => setSpot(null)} className="mb-4 inline-flex h-8 items-center gap-1.5 rounded-full bg-[#f4eaff] px-3 text-[13px] font-medium text-primary-dark">
          Espacio {spotId} <X size={14} aria-label="Quitar filtro" />
        </button>
      )}

      {active.isError ? (
        <div className="rounded-card tile p-8 text-center">
          <p className="text-[13px] text-muted">{active.error.message}</p>
          <Button small className="mt-4" onClick={() => void active.refetch()}>Reintentar</Button>
        </div>
      ) : (
        <div className={cx('transition-opacity duration-150', active.isFetching && !active.isFetched && 'opacity-50')}>
          {tab === 'sessions' && (
            <Table head={['Espacio', 'Zona', 'Entrada', 'Salida', 'Duración']} empty={sessions.isSuccess && total === 0}>
              {sessions.data?.items.map((s) => (
                <tr key={s.id}>
                  <td className="tabular font-semibold">{s.spotId}</td>
                  <td>{zoneName(s.zoneId)}</td>
                  <td className="tabular">{s.arrivalKnown ? formatDayTime(s.startedAt) : <span className="text-muted">Desconocida, observado {formatDayTime(s.startedAt).toLowerCase()}</span>}</td>
                  <td className="tabular">{s.endedAt ? (s.endReason === 'signal_lost' ? <span className="text-muted">No observada</span> : formatDayTime(s.endedAt)) : <span className="font-medium text-[#0F7F52]">En curso</span>}</td>
                  <td className="tabular">{formatDuration(s.durationSec ?? elapsedSeconds(s.startedAt, now))}</td>
                </tr>
              ))}
            </Table>
          )}
          {tab === 'events' && (
            <Table head={['Momento', 'Evento', 'Espacio', 'Detalle']} empty={events.isSuccess && total === 0}>
              {events.data?.items.map((e) => (
                <tr key={e.id}>
                  <td className="tabular">{formatDayTime(e.at)}</td>
                  <td className="font-medium">{EVENT_LABELS[e.type]}</td>
                  <td className="tabular">{e.spotId ?? 'General'}</td>
                  <td className="text-muted">{e.message}</td>
                </tr>
              ))}
            </Table>
          )}
          {tab === 'alerts' && (
            <Table head={['Momento', 'Alerta', 'Estado', '']} empty={alerts.isSuccess && total === 0}>
              {alertRows.map((alert) => (
                <tr key={alert.id}>
                  <td className="tabular">{formatDayTime(alert.createdAt)}</td>
                  <td>
                    {alert.message}
                    {alert.reviewState === 'pending_review' && <span className="block text-xs text-muted">Pendiente de revisión: visibilidad insuficiente</span>}
                  </td>
                  <td className="font-medium">{ALERT_STATUS[alert.status]}</td>
                  <td className="text-right">
                    {alert.status === 'open' && (
                      <span className="inline-flex gap-2">
                        <Button small onClick={() => currentSource().updateAlert(alert.id, 'dismissed').catch(reportError)}>Descartar</Button>
                        <Button small onClick={() => currentSource().updateAlert(alert.id, 'confirmed').catch(reportError)}>Confirmar</Button>
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </Table>
          )}
        </div>
      )}
      {tab !== 'alerts' && total > PAGE && (
        <nav aria-label="Páginas" className="mt-4 flex items-center justify-between text-[13px] text-muted">
          <span className="tabular">{offset + 1} a {Math.min(offset + PAGE, total)} de {total}</span>
          <span className="flex gap-2">
            <Button small disabled={offset === 0} onClick={() => setOffset(offset - PAGE)}>Anterior</Button>
            <Button small disabled={offset + PAGE >= total} onClick={() => setOffset(offset + PAGE)}>Siguiente</Button>
          </span>
        </nav>
      )}
    </div>
  )
}

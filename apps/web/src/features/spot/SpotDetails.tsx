import { Camera, CircleAlert, History, LockKeyhole, RotateCcw, X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Button, cx, IconButton, StatusBadge } from '@/components/ui'
import { zoneName } from '@/config/site'
import { reasonText, STATUS } from '@/config/status'
import { useNow } from '@/hooks/useNow'
import { estimateAmount, formatMoney } from '@/lib/billing'
import { elapsedSeconds, formatAgo, formatClock, formatDuration, formatTimer } from '@/lib/time'
import type { ManualStatus } from '@/services/source'
import { currentSource } from '@/services/useSource'
import { useParkingStore } from '@/stores/parkingStore'
import { useSelectionStore } from '@/stores/selectionStore'
import { reportError, useUiStore } from '@/stores/uiStore'
import type { Alert } from '@/types/domain'

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="text-muted">{label}</dt>
      <dd className="tabular text-right font-medium">{children}</dd>
    </div>
  )
}

function AlertNotice({ alert }: { alert: Alert }) {
  const resolve = (status: 'dismissed' | 'confirmed') => currentSource().updateAlert(alert.id, status).catch(reportError)
  return (
    <div className="rounded-xl bg-[#fdf4e4] p-3 text-[13px]">
      <p className="flex gap-2 font-medium text-[#7a4d0c]">
        <CircleAlert size={16} className="mt-0.5 shrink-0" aria-hidden />
        {alert.message}
      </p>
      <p className="mt-1 text-[#7d6135]">
        {alert.reviewState === 'pending_review' ? 'La cámara no ve lo suficiente: requiere revisión.' : 'Es una estimación, no una infracción. Revísala antes de actuar.'}
      </p>
      <div className="mt-2.5 flex gap-2">
        <Button small onClick={() => resolve('dismissed')}>Descartar</Button>
        <Button small onClick={() => resolve('confirmed')}>Confirmar</Button>
      </div>
    </div>
  )
}

const MANUAL: { value: ManualStatus; label: string }[] = [
  { value: 'RESERVED', label: 'Reservar' },
  { value: 'BLOCKED', label: 'Bloquear' },
  { value: 'OUT_OF_SERVICE', label: 'Fuera de servicio' },
]

export function SpotDetails({ spotId, onClose, bare }: { spotId: string; onClose: () => void; bare?: boolean }) {
  const spot = useParkingStore((state) => state.spots[spotId])
  const alert = useParkingStore((state) => state.alerts.find((item) => item.spotIds.includes(spotId)))
  const billing = useParkingStore((state) => state.settings.billing)
  const mode = useParkingStore((state) => state.mode)
  const go = useUiStore((state) => state.go)
  const [managing, setManaging] = useState(false)
  const now = useNow()
  if (!spot) return null

  const manual = spot.status === 'RESERVED' || spot.status === 'BLOCKED' || spot.status === 'OUT_OF_SERVICE'
  const since = spot.occupiedSince ?? spot.observedSince
  const seconds = elapsedSeconds(since, now)
  const amount = spot.status === 'OCCUPIED' && spot.arrivalKnown ? estimateAmount(seconds, billing) : null
  const setStatus = (status: ManualStatus) => {
    setManaging(false)
    currentSource().setSpotStatus(spotId, status).catch(reportError)
  }

  return (
    <section aria-label={`Detalle de ${spot.code}`} className={cx('flex flex-col gap-3.5', !bare && 'p-4')}>
      <header className="flex items-start justify-between gap-3">
        <div>
          <h2 className="tabular text-xl leading-tight font-semibold tracking-tight">{spot.code}</h2>
          <p className="text-[13px] text-muted">{zoneName(spot.zoneId)}</p>
        </div>
        <div className="flex items-center gap-1.5">
          <StatusBadge status={spot.status} />
          <IconButton label="Cerrar" size={28} tip={false} onClick={onClose} className="-mr-1.5">
            <X size={16} />
          </IconButton>
        </div>
      </header>

      {alert && <AlertNotice alert={alert} />}

      {spot.status === 'OCCUPIED' && (
        <div>
          <p className="text-[13px] text-muted">{spot.arrivalKnown ? 'Tiempo de ocupación' : 'Observado durante'}</p>
          <p className="tabular text-[30px] leading-tight font-semibold tracking-tight">{since ? formatTimer(seconds) : '--:--:--'}</p>
        </div>
      )}

      <dl className="flex flex-col gap-1.5 text-[13px]">
        {spot.status === 'OCCUPIED' &&
          (spot.arrivalKnown && spot.occupiedSince ? (
            <Row label="Entrada">{formatClock(spot.occupiedSince)}</Row>
          ) : (
            <>
              <p className="font-medium">Hora de llegada desconocida</p>
              {spot.observedSince && <Row label="Observado desde">{formatClock(spot.observedSince)}</Row>}
            </>
          ))}
        {amount !== null && <Row label="Importe estimado">{formatMoney(amount)}</Row>}
        {spot.status === 'AVAILABLE' && spot.availableSince && (
          <Row label="Libre desde hace">{formatDuration(elapsedSeconds(spot.availableSince, now))}</Row>
        )}
        {(spot.status === 'UNKNOWN' || manual) && spot.statusReason && <p className="text-[#52525b]">{reasonText(spot.statusReason)}</p>}
        <Row label="Última lectura">{formatAgo(spot.lastUpdate, now)}</Row>
        {mode === 'live' && spot.stateConfidence !== null && <Row label="Confianza del estado">{Math.round(spot.stateConfidence * 100)} %</Row>}
        {mode === 'live' && spot.detectionConfidence !== null && <Row label="Confianza del detector">{Math.round(spot.detectionConfidence * 100)} %</Row>}
      </dl>

      {managing && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Fijar estado manualmente">
          {MANUAL.map((option) => (
            <Button key={option.value} small onClick={() => setStatus(option.value)}>
              {option.label}
            </Button>
          ))}
        </div>
      )}

      <footer className="flex gap-2">
        <Button small variant="primary" className="flex-1" onClick={() => go('cameras', { cameraId: spot.cameraId })}>
          <Camera size={15} aria-hidden /> Ver cámara
        </Button>
        {spot.status === 'AVAILABLE' || manual ? (
          <Button small className="flex-1" onClick={() => (manual ? setStatus('AUTO') : setManaging(!managing))}>
            {manual ? <RotateCcw size={14} aria-hidden /> : <LockKeyhole size={14} aria-hidden />}
            {manual ? 'Liberar' : 'Gestionar'}
          </Button>
        ) : (
          <Button small className="flex-1" onClick={() => go('history', { spotId })}>
            <History size={15} aria-hidden /> Ver historial
          </Button>
        )}
      </footer>
    </section>
  )
}

export const closeSelection = () => useSelectionStore.getState().select(null)
export const statusColor = (status: keyof typeof STATUS) => STATUS[status].color

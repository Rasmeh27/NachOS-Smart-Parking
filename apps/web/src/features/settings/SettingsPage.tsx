import { useEffect, useState, type ReactNode } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { Button, Segmented, Switch } from '@/components/ui'
import { site } from '@/config/site'
import { formatMoney } from '@/lib/billing'
import { PageHeader } from '@/pages/PageHeader'
import { API_URL, VISION_URL } from '@/services/liveSource'
import { currentSource } from '@/services/useSource'
import { requestFrame } from '@/scene/runtime'
import { useParkingStore } from '@/stores/parkingStore'
import { useSceneStore } from '@/stores/sceneStore'
import { reportError, useUiStore } from '@/stores/uiStore'
import type { Settings } from '@/types/domain'

function Group({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="grid gap-x-10 gap-y-4 border-t border-line py-6 first:border-t-0 first:pt-0 lg:grid-cols-[260px_minmax(0,1fr)]">
      <div>
        <h2 className="font-semibold">{title}</h2>
        {note && <p className="mt-1 text-[13px] text-muted">{note}</p>}
      </div>
      <div className="flex max-w-[560px] flex-col gap-4">{children}</div>
    </section>
  )
}

function Line({ label, note, children }: { label: string; note?: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-6">
      <div>
        <p className="text-sm font-medium">{label}</p>
        {note && <p className="text-[13px] text-muted">{note}</p>}
      </div>
      {children}
    </div>
  )
}

function NumberField({ label, value, onChange, min, max, step = 1, unit }: { label: string; value: number; onChange: (value: number) => void; min: number; max: number; step?: number; unit: string }) {
  const [text, setText] = useState(String(value))
  useEffect(() => setText(String(value)), [value])
  const commit = () => {
    const parsed = Number(text.replace(',', '.'))
    if (text.trim() === '' || !Number.isFinite(parsed)) return setText(String(value))
    const next = Math.min(max, Math.max(min, parsed))
    setText(String(next))
    onChange(next)
  }
  return (
    <span className="flex shrink-0 items-center gap-2">
      <input
        type="number"
        inputMode="decimal"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => event.key === 'Enter' && commit()}
        className="tabular h-10 w-24 rounded-xl tile px-3 text-right"
      />
      <span className="w-14 text-[13px] text-muted">{unit}</span>
    </span>
  )
}

export function SettingsPage() {
  const { mode, settings } = useParkingStore(useShallow((state) => ({ mode: state.mode, settings: state.settings })))
  const { quality, qualityMode, setQualityMode } = useSceneStore(useShallow((state) => ({ quality: state.quality, qualityMode: state.qualityMode, setQualityMode: state.setQualityMode })))
  const [draft, setDraft] = useState<Settings>(settings)
  const [saving, setSaving] = useState(false)
  useEffect(() => setDraft(settings), [settings])
  const dirty = JSON.stringify(draft) !== JSON.stringify(settings)
  const engine = (patch: Partial<Settings['engine']>) => setDraft({ ...draft, engine: { ...draft.engine, ...patch } })
  const billing = (patch: Partial<Settings['billing']>) => setDraft({ ...draft, billing: { ...draft.billing, ...patch } })
  const save = async () => {
    setSaving(true)
    try {
      await currentSource().updateSettings(draft)
      useUiStore.getState().toast({ tone: 'success', title: 'Configuración guardada' })
    } catch (error) {
      reportError(error)
    } finally {
      setSaving(false)
    }
  }
  const qualityLabel = { high: 'alta', medium: 'media', low: 'baja' }[quality]

  return (
    <div className="p-7 max-md:p-4">
      <PageHeader title="Configuración" description={mode === 'demo' ? 'En la demo, los cambios duran hasta recargar la página.' : 'Los cambios se guardan en la base de datos local.'}>
        <Button disabled={!dirty} onClick={() => setDraft(settings)}>Deshacer</Button>
        <Button variant="primary" disabled={!dirty || saving} onClick={() => void save()}>{saving ? 'Guardando' : 'Guardar cambios'}</Button>
      </PageHeader>

      <Group title="Gráficos" note={`Ahora se dibuja en calidad ${qualityLabel}. Se aplica al instante.`}>
        <Segmented
          label="Calidad gráfica"
          value={qualityMode}
          onChange={(value) => { setQualityMode(value); requestFrame() }}
          options={[{ value: 'auto', label: 'Automática' }, { value: 'high', label: 'Alta' }, { value: 'medium', label: 'Media' }, { value: 'low', label: 'Baja' }]}
        />
      </Group>

      <Group title="Motor de ocupación" note={mode === 'demo' ? 'La demo no usa estos umbrales: se aplican en el modo En vivo.' : 'Valores de partida experimentales. Ajústalos con pruebas reales.'}>
        <Line label="Confirmar ocupación" note="Tiempo estable antes de marcar un espacio como ocupado">
          <NumberField label="Confirmar ocupación" unit="segundos" min={0.5} max={60} step={0.5} value={draft.engine.occupyConfirmSec} onChange={(occupyConfirmSec) => engine({ occupyConfirmSec })} />
        </Line>
        <Line label="Confirmar liberación" note="Tiempo estable antes de marcarlo como disponible">
          <NumberField label="Confirmar liberación" unit="segundos" min={0.5} max={120} step={0.5} value={draft.engine.releaseConfirmSec} onChange={(releaseConfirmSec) => engine({ releaseConfirmSec })} />
        </Line>
        <Line label="Caducidad de lecturas" note="Sin lecturas durante este tiempo, el estado pasa a por verificar">
          <NumberField label="Caducidad de lecturas" unit="segundos" min={3} max={300} value={draft.engine.staleAfterSec} onChange={(staleAfterSec) => engine({ staleAfterSec })} />
        </Line>
        <Line label="Confianza mínima del detector">
          <NumberField label="Confianza mínima del detector" unit="%" min={5} max={95} step={5} value={Math.round(draft.engine.minDetectionConfidence * 100)} onChange={(value) => engine({ minDetectionConfidence: value / 100 })} />
        </Line>
        <Line label="Cobertura mínima del espacio" note="Parte del espacio que debe cubrir la huella del vehículo">
          <NumberField label="Cobertura mínima del espacio" unit="%" min={5} max={95} step={5} value={Math.round(draft.engine.minSpotOverlap * 100)} onChange={(value) => engine({ minSpotOverlap: value / 100 })} />
        </Line>
        <Line label="Invasión de otro espacio" note="Cobertura a partir de la cual se avisa de un posible mal estacionamiento">
          <NumberField label="Invasión de otro espacio" unit="%" min={5} max={95} step={5} value={Math.round(draft.engine.misparkedOverlap * 100)} onChange={(value) => engine({ misparkedOverlap: value / 100 })} />
        </Line>
        <Line label="Detectar motocicletas">
          <Switch label="Detectar motocicletas" checked={draft.engine.detectMotorcycles} onChange={(detectMotorcycles) => engine({ detectMotorcycles })} />
        </Line>
      </Group>

      <Group title="Facturación" note="Apagada por defecto en uso residencial. Solo muestra un importe estimado; no cobra.">
        <Line label="Mostrar importe estimado">
          <Switch label="Mostrar importe estimado" checked={draft.billing.enabled} onChange={(enabled) => billing({ enabled })} />
        </Line>
        {draft.billing.enabled && (
          <>
            <Line label="Tarifa por hora" note={`Una estancia de 1 h 30 min se mostraría como ${formatMoney(Math.max(0, 1.5 - draft.billing.graceMinutes / 60) * draft.billing.ratePerHour)}`}>
              <NumberField label="Tarifa por hora" unit="RD$" min={0} max={10000} step={5} value={draft.billing.ratePerHour} onChange={(ratePerHour) => billing({ ratePerHour })} />
            </Line>
            <Line label="Cortesía inicial">
              <NumberField label="Cortesía inicial" unit="minutos" min={0} max={240} step={5} value={draft.billing.graceMinutes} onChange={(graceMinutes) => billing({ graceMinutes })} />
            </Line>
          </>
        )}
      </Group>

      <Group title="Escenario" note="Se edita en config/residential-demo/site.json.">
        <dl className="grid grid-cols-2 gap-x-8 gap-y-3 text-[13px] sm:grid-cols-3">
          {[
            ['Ubicación', site.publicName],
            ['Espacios', String(site.spots.length)],
            ['Edificios', String(site.buildings.length)],
            ['Medidas', site.dimensionsAreEstimated ? 'Estimadas' : 'Verificadas'],
            ['API', API_URL.replace(/^https?:\/\//, '')],
            ['Visión', VISION_URL.replace(/^https?:\/\//, '')],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="text-muted">{label}</dt>
              <dd className="font-medium break-all">{value}</dd>
            </div>
          ))}
        </dl>
      </Group>
    </div>
  )
}

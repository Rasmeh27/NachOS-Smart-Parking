import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Button, Segmented, SimulatedTag } from '@/components/ui'
import { zoneName } from '@/config/site'
import { RangeFilters, useRange } from '@/features/history/range'
import { formatDuration } from '@/lib/time'
import { PageHeader } from '@/pages/PageHeader'
import { currentSource } from '@/services/useSource'
import { useParkingStore } from '@/stores/parkingStore'
import type { Stats } from '@/types/domain'

const HUE = '#9639fe'
const AXIS = { fontSize: 12, fill: '#6b6b75' }
const hourLabel = (hour: number) => `${hour % 12 === 0 ? 12 : hour % 12} ${hour < 12 ? 'a. m.' : 'p. m.'}`
const dateLabel = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('es-DO', { timeZone: 'UTC', day: 'numeric', month: 'short' })
const pct = (value: number | null) => (value === null ? 'Sin datos' : `${Math.round(value)} %`)

function Card({ title, note, children, className = '' }: { title: string; note?: string; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-card tile p-5 ${className}`}>
      <h2 className="font-semibold">{title}</h2>
      {note && <p className="mt-0.5 text-[13px] text-muted">{note}</p>}
      <div className="mt-4">{children}</div>
    </section>
  )
}

function ChartTip({ active, payload, format }: { active?: boolean; payload?: readonly { payload: Record<string, unknown> }[]; format: (row: never) => [string, string][] }) {
  const row = payload?.[0]?.payload
  if (!active || !row) return null
  return (
    <div className="rounded-xl tile px-3 py-2 text-[13px] shadow-float">
      {format(row as never).map(([label, value], i) => (
        <p key={label} className={i === 0 ? 'font-semibold' : 'text-muted'}>
          {label} {value && <span className="tabular font-medium text-ink">{value}</span>}
        </p>
      ))}
    </div>
  )
}

function peakHours(stats: Stats): string {
  const best = stats.hourly.reduce((a, b) => (b.entries > a.entries ? b : a))
  return best.entries === 0 ? 'Aún no hay entradas en este periodo.' : `Llegan más vehículos entre las ${hourLabel(best.hour)} y las ${hourLabel((best.hour + 1) % 24)}`
}

/** Barras horizontales con el valor escrito: se leen sin leyenda ni color adicional. */
function RankedBars({ rows }: { rows: { id: string; label: string; value: number; text: string; detail: string }[] }) {
  const max = Math.max(1, ...rows.map((row) => row.value))
  return (
    <ul className="flex flex-col gap-3">
      {rows.map((row) => (
        <li key={row.id} title={`${row.label}: ${row.text}, ${row.detail}`}>
          <div className="mb-1 flex justify-between gap-3 text-[13px]">
            <span className="tabular font-medium">{row.label}</span>
            <span className="tabular text-muted"><span className="font-medium text-ink">{row.text}</span>, {row.detail}</span>
          </div>
          <div className="h-2 rounded-full bg-[#f1e8fb]">
            <div className="h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${(row.value / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  )
}

function DataTable({ stats }: { stats: Stats }) {
  const cell = 'px-4 py-2'
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Por hora">
        <table className="tabular w-full text-left text-[13px]">
          <thead className="text-muted"><tr><th className={cell}>Hora</th><th className={cell}>Entradas</th><th className={cell}>Ocupados en promedio</th></tr></thead>
          <tbody>{stats.hourly.map((row) => <tr key={row.hour} className="border-t border-[#f1f1f5]"><td className={cell}>{hourLabel(row.hour)}</td><td className={cell}>{row.entries}</td><td className={cell}>{row.avgOccupied.toFixed(1)}</td></tr>)}</tbody>
        </table>
      </Card>
      <Card title="Por día">
        <table className="tabular w-full text-left text-[13px]">
          <thead className="text-muted"><tr><th className={cell}>Día</th><th className={cell}>Entradas</th><th className={cell}>Ocupación</th></tr></thead>
          <tbody>{stats.daily.map((row) => <tr key={row.date} className="border-t border-[#f1f1f5]"><td className={cell}>{dateLabel(row.date)}</td><td className={cell}>{row.entries}</td><td className={cell}>{pct(row.occupancyPct)}</td></tr>)}</tbody>
        </table>
      </Card>
    </div>
  )
}

export function StatsPage() {
  const mode = useParkingStore((state) => state.mode)
  const revision = useParkingStore((state) => state.revision)
  const filters = useRange('7d')
  const [view, setView] = useState<'charts' | 'table'>('charts')
  const query = { ...filters.range, zoneId: filters.zoneId }
  const { data: stats, isError, error, refetch } = useQuery({
    queryKey: ['stats', mode, query, revision],
    queryFn: () => currentSource().stats(query),
    placeholderData: keepPreviousData,
  })

  return (
    <div className="p-7 max-md:p-4">
      <PageHeader title="Estadísticas" description={mode === 'demo' ? 'Historial inventado para la demostración. No procede de cámaras reales.' : 'Calculadas solo con registros reales de la cámara.'}>
        {mode === 'demo' && <SimulatedTag />}
        <Segmented label="Presentación" value={view} onChange={setView} options={[{ value: 'charts', label: 'Gráficos' }, { value: 'table', label: 'Tabla' }]} />
      </PageHeader>
      <RangeFilters state={filters} />

      {isError && (
        <div className="rounded-card tile p-8 text-center">
          <p className="text-[13px] text-muted">{error.message}</p>
          <Button small className="mt-4" onClick={() => void refetch()}>Reintentar</Button>
        </div>
      )}
      {stats && !isError && (
        <>
          <dl className="mb-4 grid grid-cols-2 overflow-hidden rounded-card tile lg:grid-cols-4">
            {[
              ['Ocupación media', pct(stats.occupancyPct), 'del tiempo observado'],
              ['Estancia media', formatDuration(stats.avgDurationSec), 'por sesión terminada'],
              ['Entradas', String(stats.entries), `${stats.exits} salidas`],
              ['Alertas', String(stats.alerts.total), `${stats.alerts.confirmed} confirmadas, ${stats.alerts.dismissed} descartadas`],
            ].map(([label, value, note], i) => (
              <div key={label} className={`p-5 ${i % 2 === 1 ? 'border-l border-line' : ''} ${i > 1 ? 'border-t border-line lg:border-t-0' : ''} ${i === 2 ? 'lg:border-l' : ''}`}>
                <dt className="text-[13px] text-muted">{label}</dt>
                <dd className="mt-1 text-[28px] leading-tight font-semibold tracking-tight">{value}</dd>
                <dd className="mt-0.5 text-xs text-muted">{note}</dd>
              </div>
            ))}
          </dl>
          {view === 'table' ? (
            <DataTable stats={stats} />
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              <Card title="Horas de mayor demanda" note={peakHours(stats)}>
                <div className="h-56">
                  <ResponsiveContainer>
                    <BarChart data={stats.hourly} margin={{ left: -22, right: 4, top: 4 }}>
                      <CartesianGrid vertical={false} stroke="#efeff4" />
                      <XAxis dataKey="hour" tickFormatter={hourLabel} ticks={[0, 6, 12, 18]} tick={AXIS} tickLine={false} axisLine={{ stroke: '#d9d9e2' }} />
                      <YAxis allowDecimals={false} tick={AXIS} tickLine={false} axisLine={false} />
                      <Tooltip cursor={{ fill: '#f7f0ff' }} content={<ChartTip format={(row: Stats['hourly'][number]) => [[hourLabel(row.hour), ''], ['Entradas', String(row.entries)], ['Ocupados en promedio', row.avgOccupied.toFixed(1)]]} />} />
                      <Bar dataKey="entries" fill={HUE} radius={[4, 4, 0, 0]} maxBarSize={18} animationDuration={450} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Card>
              <Card title="Ocupación por día" note="Porcentaje del tiempo con vehículo">
                <div className="h-56">
                  <ResponsiveContainer>
                    <AreaChart data={stats.daily} margin={{ left: -14, right: 10, top: 4 }}>
                      <CartesianGrid vertical={false} stroke="#efeff4" />
                      <XAxis dataKey="date" tickFormatter={dateLabel} minTickGap={34} tick={AXIS} tickLine={false} axisLine={{ stroke: '#d9d9e2' }} />
                      <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickFormatter={(value: number) => `${value} %`} tick={AXIS} tickLine={false} axisLine={false} />
                      <Tooltip cursor={{ stroke: '#c79bff', strokeWidth: 1 }} content={<ChartTip format={(row: Stats['daily'][number]) => [[dateLabel(row.date), ''], ['Ocupación', pct(row.occupancyPct)], ['Entradas', String(row.entries)]]} />} />
                      <Area dataKey="occupancyPct" type="monotone" stroke={HUE} strokeWidth={2} fill={HUE} fillOpacity={0.1} dot={stats.daily.length <= 8 ? { r: 4, fill: HUE, stroke: '#fff', strokeWidth: 2 } : false} activeDot={{ r: 5, stroke: '#fff', strokeWidth: 2 }} connectNulls={false} animationDuration={450} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </Card>
              <Card title="Rotación por espacio" note="Sesiones iniciadas en el periodo">
                <RankedBars rows={stats.turnover.map((row) => ({ id: row.spotId, label: row.spotId, value: row.sessions, text: `${row.sessions} ${row.sessions === 1 ? 'sesión' : 'sesiones'}`, detail: row.avgDurationSec === null ? 'sin estancias completas' : `${formatDuration(row.avgDurationSec)} de media` }))} />
              </Card>
              <Card title="Ocupación por zona">
                <RankedBars rows={stats.byZone.map((row) => ({ id: row.zoneId, label: zoneName(row.zoneId), value: row.occupancyPct ?? 0, text: pct(row.occupancyPct), detail: `${row.entries} entradas` }))} />
              </Card>
            </div>
          )}
        </>
      )}
    </div>
  )
}

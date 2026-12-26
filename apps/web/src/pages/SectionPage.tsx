import { lazy, Suspense } from 'react'
import { CalibrationEditor } from '@/features/cameras/CalibrationEditor'
import { CamerasPage } from '@/features/cameras/CamerasPage'
import { HistoryPage } from '@/features/history/HistoryPage'
import { SettingsPage } from '@/features/settings/SettingsPage'
import { site } from '@/config/site'
import { useUiStore, type Section } from '@/stores/uiStore'

const StatsPage = lazy(() => import('@/features/stats/StatsPage').then((module) => ({ default: module.StatsPage })))

export function SectionPage({ section }: { section: Section }) {
  const calibrating = useUiStore((state) => state.calibrating)
  const cameraId = useUiStore((state) => state.cameraId) ?? site.cameras[0]!.id
  switch (section) {
    case 'cameras':
      return calibrating ? <CalibrationEditor cameraId={cameraId} /> : <CamerasPage />
    case 'history':
      return <HistoryPage />
    case 'stats':
      return (
        <Suspense fallback={<p className="p-8 text-muted">Cargando estadísticas</p>}>
          <StatsPage />
        </Suspense>
      )
    case 'settings':
      return <SettingsPage />
    case 'overview':
      return null
  }
}

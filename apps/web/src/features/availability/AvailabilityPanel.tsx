import { PanelLeftClose } from 'lucide-react'
import { motion } from 'motion/react'
import { IconButton, SimulatedTag } from '@/components/ui'
import { useParkingStore } from '@/stores/parkingStore'
import { useUiStore } from '@/stores/uiStore'
import { OccupancyStrip, SpotList, StatusTabs, ZoneFilter } from './AvailabilityList'

export function AvailabilityPanel() {
  const setPanelOpen = useUiStore((state) => state.setPanelOpen)
  const demo = useParkingStore((state) => state.mode === 'demo')
  return (
    <motion.aside
      aria-label="Disponibilidad"
      initial={{ opacity: 0, x: -24 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -24 }}
      transition={{ duration: 0.3, ease: [0.22, 0.8, 0.26, 1] }}
      className="panel pointer-events-auto flex max-h-full w-[320px] flex-col gap-4 p-4"
    >
      <header className="flex items-center justify-between">
        <h1 className="text-[15px] font-semibold">Disponibilidad</h1>
        <div className="flex items-center gap-1">
          {demo && <SimulatedTag />}
          <IconButton label="Contraer panel" size={32} tip="bottom" onClick={() => setPanelOpen(false)}>
            <PanelLeftClose size={17} />
          </IconButton>
        </div>
      </header>
      <StatusTabs />
      <OccupancyStrip />
      <ZoneFilter />
      <div className="scroll-soft -mx-1 min-h-0 flex-1 px-1 pb-1">
        <SpotList />
      </div>
    </motion.aside>
  )
}

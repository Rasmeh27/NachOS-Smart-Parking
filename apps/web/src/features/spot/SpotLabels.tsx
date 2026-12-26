import { useRef } from 'react'
import { cx } from '@/components/ui'
import { site } from '@/config/site'
import { STATUS } from '@/config/status'
import { useAnchor } from '@/scene/interactions/anchors'
import { useParkingStore } from '@/stores/parkingStore'
import { useSelectionStore } from '@/stores/selectionStore'
import { useStudioStore } from '@/stores/studioStore'
import type { SpotConfig } from '@/types/site'

function SpotLabel({ spot }: { spot: SpotConfig }) {
  const node = useRef<HTMLButtonElement>(null)
  const status = useParkingStore((state) => state.spots[spot.id]?.status ?? 'UNKNOWN')
  const alerted = useParkingStore((state) => state.alerts.some((alert) => alert.spotIds.includes(spot.id)))
  const selected = useSelectionStore((state) => state.selectedId === spot.id)
  const hovered = useSelectionStore((state) => state.hoveredId === spot.id)
  const { select, hover } = useSelectionStore.getState()
  const quiet = status === 'OCCUPIED' && !selected && !hovered && !alerted
  const { icon: Icon, color, label } = STATUS[status]

  useAnchor([spot.position[0], status === 'AVAILABLE' ? 0.5 : 2.15, spot.position[1]], ({ x, y, distance, visible }) => {
    const element = node.current
    if (!element) return
    const { active, uiScale } = useStudioStore.getState()
    const scale = Math.min(1.08, Math.max(0.74, 46 / distance)) * (active ? uiScale : 1)
    element.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%) scale(${scale.toFixed(3)})`
    element.style.visibility = visible ? 'visible' : 'hidden'
  })

  return (
    <button
      ref={node}
      type="button"
      onClick={() => select(spot.id)}
      onPointerEnter={() => hover(spot.id)}
      onPointerLeave={() => hover(null)}
      aria-label={`${spot.id}, ${label}`}
      className={cx(
        'tabular pointer-events-auto absolute top-0 left-0 flex h-7 origin-bottom items-center gap-1.5 rounded-full border text-xs font-semibold whitespace-nowrap transition-[background-color,color,border-color,opacity] duration-200',
        selected
          ? 'tint border-white/40 px-2.5'
          : quiet
            ? 'border-white/70 bg-white/65 px-2 text-[#334155] shadow-[inset_0_1px_0_rgb(255_255_255/0.9)]'
            : 'border-white bg-white/92 px-2.5 text-ink shadow-[inset_0_1px_0_#fff,0_6px_16px_-6px_rgb(30_12_60/0.45)]',
        selected ? 'z-20' : 'z-10',
      )}
    >
      <Icon size={13} strokeWidth={2.6} style={{ color: selected ? '#fff' : alerted ? '#B4690E' : color }} aria-hidden />
      {spot.id}
    </button>
  )
}

export function SpotLabels() {
  return site.spots.map((spot) => <SpotLabel key={spot.id} spot={spot} />)
}

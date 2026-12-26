import { Check, CircleAlert, Info, X } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect } from 'react'
import { useParkingStore } from '@/stores/parkingStore'
import { useSelectionStore } from '@/stores/selectionStore'
import { useUiStore, type Toast } from '@/stores/uiStore'

const TONES: Record<Toast['tone'], { icon: typeof Check; color: string }> = {
  neutral: { icon: Info, color: '#64748B' },
  success: { icon: Check, color: '#16A36A' },
  warning: { icon: CircleAlert, color: '#C27A15' },
  error: { icon: CircleAlert, color: '#E05252' },
}

/** Convierte los eventos del sistema en avisos breves. */
export function useEventToasts(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return
    let last = useParkingStore.getState().lastEvent
    return useParkingStore.subscribe(({ lastEvent }) => {
      if (!lastEvent || lastEvent === last) return
      last = lastEvent
      const { toast } = useUiStore.getState()
      const spotId = lastEvent.spotId ?? undefined
      if (lastEvent.type === 'entry') toast({ tone: 'neutral', title: `${spotId} ocupado`, detail: 'Comenzó el cronómetro', spotId })
      else if (lastEvent.type === 'exit') toast({ tone: 'success', title: `${spotId} disponible`, detail: 'El espacio quedó libre', spotId })
      else if (lastEvent.type === 'alert') toast({ tone: 'warning', title: lastEvent.message, spotId })
      else if (lastEvent.type === 'signal_lost') toast({ tone: 'warning', title: lastEvent.message })
      else if (lastEvent.type === 'signal_restored') toast({ tone: 'success', title: lastEvent.message })
    })
  }, [enabled])
}

export function Toasts({ className }: { className?: string }) {
  const toasts = useUiStore((state) => state.toasts)
  const dismiss = useUiStore((state) => state.dismissToast)
  const select = useSelectionStore((state) => state.select)
  return (
    <div role="status" aria-live="polite" className={className}>
      <AnimatePresence initial={false}>
        {toasts.map((toast) => {
          const { icon: Icon, color } = TONES[toast.tone]
          return (
            <motion.div
              key={toast.id}
              layout
              initial={{ opacity: 0, y: -14, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, scale: 0.97 }}
              transition={{ duration: 0.25 }}
              className="pointer-events-auto mb-2 flex max-w-[400px] items-center gap-2.5 rounded-2xl panel py-2 pr-2 pl-3"
            >
              <span className="grid size-6 shrink-0 place-items-center rounded-full" style={{ background: `${color}1f`, color }}>
                <Icon size={14} strokeWidth={2.6} aria-hidden />
              </span>
              <button type="button" disabled={!toast.spotId} onClick={() => toast.spotId && select(toast.spotId)} className="min-w-0 text-left disabled:cursor-default!">
                <span className="block text-[13px] leading-snug font-medium">{toast.title}</span>
                {toast.detail && <span className="block text-xs text-muted">{toast.detail}</span>}
              </button>
              <button type="button" aria-label="Cerrar aviso" onClick={() => dismiss(toast.id)} className="grid size-7 shrink-0 place-items-center rounded-lg text-muted hover:bg-white/65">
                <X size={14} />
              </button>
            </motion.div>
          )
        })}
      </AnimatePresence>
    </div>
  )
}

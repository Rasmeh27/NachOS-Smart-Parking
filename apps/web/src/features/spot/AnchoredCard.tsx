import { AnimatePresence, motion } from 'motion/react'
import { useLayoutEffect, useRef } from 'react'
import { spotById } from '@/config/site'
import { useAnchor, type AnchorUpdate } from '@/scene/interactions/anchors'
import { requestFrame } from '@/scene/runtime'
import { useSceneStore } from '@/stores/sceneStore'
import { useParkingStore } from '@/stores/parkingStore'
import { useSelectionStore } from '@/stores/selectionStore'
import { useStudioStore } from '@/stores/studioStore'
import { closeSelection, SpotDetails } from './SpotDetails'

const WIDTH = 288
const GAP = 12

/** Tarjeta sujeta al espacio: sigue a la camara, evita los paneles y conserva una linea guia. */
function Card({ spotId, compact }: { spotId: string; compact?: boolean }) {
  const spot = spotById.get(spotId)!
  const occupied = useParkingStore((state) => state.spots[spotId]?.status === 'OCCUPIED')
  const scale = useStudioStore((state) => (state.active ? state.uiScale : 1))
  const card = useRef<HTMLDivElement>(null)
  const line = useRef<SVGPathElement>(null)
  const dot = useRef<SVGGElement>(null)
  const side = useRef<1 | -1>(1)
  // Leer el tamano en cada cuadro obligaria al navegador a recalcular toda la pagina
  const size = useRef({ w: 0, h: 0 })
  useLayoutEffect(() => {
    const element = card.current
    if (!element) return
    const measure = () => {
      size.current = { w: element.offsetWidth, h: element.offsetHeight }
      requestFrame()
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const height = occupied ? 1.55 : 0.05

  useAnchor([spot.position[0], height, spot.position[1]], ({ x, y, distance, viewport }: AnchorUpdate) => {
    const element = card.current
    if (!element || !line.current || !dot.current) return
    const { insets } = useSceneStore.getState()
    const { w, h } = size.current
    const minX = insets.left + GAP
    const maxX = viewport.width - insets.right - GAP - w
    const minY = insets.top + GAP
    const maxY = viewport.height - insets.bottom - GAP - h
    // Unos tres metros de separacion para no tapar el propio vehiculo
    const metre = viewport.height / (2 * Math.tan((15 * Math.PI) / 180)) / distance
    const reach = Math.max(compact ? 46 : 84, Math.min(metre * (compact ? 1.6 : 2.7), 260))
    // Antes de cambiar de lado se acepta acortar la separacion
    const right = Math.min(x + reach, Math.max(maxX, x + reach * 0.5))
    const left = Math.max(x - reach - w, Math.min(minX, x - reach * 0.5 - w))
    // Cambia de lado solo cuando no cabe, para no saltar durante la animacion
    if (side.current === 1 && right > maxX && left >= minX) side.current = -1
    else if (side.current === -1 && left < minX) side.current = 1
    const px = Math.round(Math.min(Math.max(side.current === 1 ? right : left, minX), Math.max(minX, maxX)))
    const py = Math.round(Math.min(Math.max(y - h - 34, minY), Math.max(minY, maxY)))
    element.style.transform = `translate3d(${px}px, ${py}px, 0)`
    const edgeX = side.current === 1 ? px : px + w
    const edgeY = Math.min(Math.max(y - 40, py + 26), py + h - 26)
    const covered = x > px && x < px + w && y > py && y < py + h
    line.current.setAttribute('d', covered ? '' : `M ${x} ${y} L ${x + (edgeX - x) * 0.45} ${edgeY} L ${edgeX} ${edgeY}`)
    dot.current.setAttribute('transform', `translate(${x} ${y})`)
    dot.current.style.display = covered ? 'none' : ''
  })

  return (
    <>
      <svg className="pointer-events-none absolute inset-0 z-30 size-full" aria-hidden>
        <path ref={line} fill="none" stroke="#9639fe" strokeWidth="1.6" strokeLinejoin="round" />
        <g ref={dot}>
          <circle r="8" fill="#9639fe" opacity="0.2" />
          <circle r="4" fill="#9639fe" stroke="#fff" strokeWidth="1.6" />
        </g>
      </svg>
      <div ref={card} className="absolute top-0 left-0 z-30 will-change-transform" style={{ width: (compact ? 236 : WIDTH) * scale }}>
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 8 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.97 }}
          transition={{ duration: 0.26, ease: [0.22, 0.8, 0.26, 1] }}
          className="panel pointer-events-auto rounded-[20px]!"
          style={{ zoom: scale }}
        >
          <SpotDetails spotId={spotId} onClose={closeSelection} />
        </motion.div>
      </div>
    </>
  )
}

export function AnchoredCard({ compact }: { compact?: boolean }) {
  const selectedId = useSelectionStore((state) => state.selectedId)
  return <AnimatePresence>{selectedId && <Card key={selectedId} spotId={selectedId} compact={compact} />}</AnimatePresence>
}

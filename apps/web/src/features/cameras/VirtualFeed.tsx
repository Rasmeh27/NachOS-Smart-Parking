import { useEffect, useRef } from 'react'
import { cx } from '@/components/ui'
import { subscribeFeed } from '@/scene/cameras/virtualFeed'

/** Imagen de la camara simulada, dibujada por la propia escena. */
export function VirtualFeed({ cameraId, className, canvasRef }: { cameraId: string; className?: string; canvasRef?: (canvas: HTMLCanvasElement | null) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (!canvas.current) return
    canvasRef?.(canvas.current)
    const release = subscribeFeed(cameraId, canvas.current)
    return () => {
      release()
      canvasRef?.(null)
    }
  }, [cameraId, canvasRef])
  return <canvas ref={canvas} width={1280} height={720} role="img" aria-label="Vista simulada de la cámara" className={cx('block size-full bg-[#2a2a30] object-cover', className)} />
}

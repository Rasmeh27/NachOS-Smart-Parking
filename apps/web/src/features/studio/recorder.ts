import { LOGO, type VectorArt } from '@/config/brand'
import type { BufferTarget, CanvasSource, Mp4OutputFormat, Output } from 'mediabunny'

/**
 * Graba en este equipo un video con la escena 3D y los rotulos esenciales. La imagen de la camara nunca
 * entra en el archivo: es la opcion segura para publicar.
 */
export interface RecordingOverlay {
  logo: boolean
  indicators: { available: number; occupied: number } | null
  simulated: boolean
}

export const RECORD_FPS = 60
const CODECS = ['avc', 'hevc', 'vp9', 'vp8'] as const

export const recordingSupported = () => typeof VideoEncoder !== 'undefined'

/** Codifica con WebCodecs (por hardware si existe) y empaqueta en MP4, todo en este equipo. */
class SceneRecorder {
  private canvas: HTMLCanvasElement | null = null
  private context: CanvasRenderingContext2D | null = null
  private output: Output<Mp4OutputFormat, BufferTarget> | null = null
  private source: CanvasSource | null = null
  private overlay: () => RecordingOverlay = () => ({ logo: true, indicators: null, simulated: true })
  private frames = 0

  get active() {
    return this.output !== null
  }

  async start(width: number, height: number, overlay: () => RecordingOverlay): Promise<void> {
    // Se descarga solo al grabar: no pesa en la carga inicial
    const { BufferTarget, CanvasSource, getFirstEncodableVideoCodec, Mp4OutputFormat, Output } = await import('mediabunny')
    const bitrate = 16_000_000
    const codec = await getFirstEncodableVideoCodec([...CODECS], { width, height, bitrate })
    if (!codec) throw new Error('Este navegador no puede crear video. Usa Chrome o Edge actualizados.')
    this.canvas = Object.assign(document.createElement('canvas'), { width, height })
    this.context = this.canvas.getContext('2d', { alpha: false })
    this.overlay = overlay
    this.frames = 0
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() })
    this.source = new CanvasSource(this.canvas, { codec, bitrate, keyFrameInterval: 2, hardwareAcceleration: 'prefer-hardware' })
    output.addVideoTrack(this.source, { frameRate: RECORD_FPS })
    await output.start()
    this.output = output
  }

  /**
   * Copia el lienzo recien dibujado. Debe llamarse en el mismo cuadro; la promesa se resuelve cuando el
   * codificador puede recibir otro.
   */
  capture(image: HTMLCanvasElement, seconds: number): Promise<void> {
    const { canvas, context, source } = this
    if (!canvas || !context || !source) return Promise.resolve()
    const { width, height } = canvas
    // Recorte centrado por si el lienzo no coincide al pixel con el formato
    const scale = Math.max(width / image.width, height / image.height)
    const w = image.width * scale
    const h = image.height * scale
    context.drawImage(image, (width - w) / 2, (height - h) / 2, w, h)
    this.drawOverlay(context, width, height)
    this.frames++
    return source.add(seconds, 1 / RECORD_FPS)
  }

  private drawOverlay(c: CanvasRenderingContext2D, width: number, height: number) {
    const { logo, indicators, simulated } = this.overlay()
    const u = Math.min(width, height) / 1080
    const pad = 48 * u
    // En vertical se deja libre la franja que cubre la interfaz de la red social
    const top = height > width ? 150 * u : pad
    const font = (size: number, weight = 600) => `${weight} ${size * u}px "Geist Variable", sans-serif`
    const pill = (x: number, y: number, w: number, h: number, fill: string) => {
      c.fillStyle = fill
      c.beginPath()
      c.roundRect(x, y, w, h, h / 2)
      c.fill()
    }
    c.save()
    c.textBaseline = 'middle'
    if (logo) {
      const markHeight = 50 * u
      const wordHeight = 25 * u
      const markWidth = (LOGO.mark.width / LOGO.mark.height) * markHeight
      const wordWidth = (LOGO.wordmark.width / LOGO.wordmark.height) * wordHeight
      const h = 78 * u
      c.font = font(28, 500)
      const product = 'Smart Parking'
      pill(pad, top, 28 * u + markWidth + 16 * u + wordWidth + 11 * u + c.measureText(product).width + 32 * u, h, 'rgba(255,255,255,0.94)')
      const draw = (art: VectorArt, x: number, y: number, height: number) => {
        c.save()
        c.translate(x, y)
        c.scale(height / art.height, height / art.height)
        for (const { color, d } of art.paths) {
          c.fillStyle = color
          c.fill(new Path2D(d), 'evenodd')
        }
        c.restore()
      }
      const x = pad + 28 * u
      draw(LOGO.mark, x, top + (h - markHeight) / 2, markHeight)
      draw(LOGO.wordmark, x + markWidth + 16 * u, top + (h - wordHeight) / 2, wordHeight)
      c.fillStyle = '#121214'
      c.fillText(product, x + markWidth + 16 * u + wordWidth + 11 * u, top + h / 2 + 2 * u)
    }
    if (indicators) {
      const items = [
        { dot: '#16A36A', text: `${indicators.available} ${indicators.available === 1 ? 'disponible' : 'disponibles'}` },
        { dot: '#64748B', text: `${indicators.occupied} ${indicators.occupied === 1 ? 'ocupado' : 'ocupados'}` },
      ]
      const h = 60 * u
      let x = pad
      const y = top + (logo ? 92 * u : 0)
      c.font = font(28)
      for (const item of items) {
        const w = c.measureText(item.text).width + 78 * u
        pill(x, y, w, h, 'rgba(255,255,255,0.94)')
        c.fillStyle = item.dot
        c.beginPath()
        c.arc(x + 30 * u, y + h / 2, 8 * u, 0, Math.PI * 2)
        c.fill()
        c.fillStyle = '#18181B'
        c.fillText(item.text, x + 50 * u, y + h / 2 + 1 * u)
        x += w + 14 * u
      }
    }
    if (simulated) {
      c.font = font(22, 500)
      const text = 'Datos simulados'
      const w = c.measureText(text).width + 40 * u
      const y = height > width ? height - 330 * u : height - pad - 44 * u
      pill(pad, y, w, 44 * u, 'rgba(255,255,255,0.88)')
      c.fillStyle = '#7a1fdf'
      c.fillText(text, pad + 20 * u, y + 23 * u)
    }
    c.restore()
  }

  async stop(): Promise<Blob | null> {
    const { output, frames } = this
    this.output = null
    this.source = null
    this.canvas = null
    this.context = null
    if (!output) return null
    if (frames === 0) {
      await output.cancel()
      return null
    }
    await output.finalize()
    return new Blob([output.target.buffer!], { type: 'video/mp4' })
  }
}

export const sceneRecorder = new SceneRecorder()

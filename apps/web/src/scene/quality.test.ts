import { describe, expect, it } from 'vitest'
import type { Quality } from '@/stores/sceneStore'
import { QualityGovernor } from './quality'

function run(governor: QualityGovernor, start: Quality, frames: Iterable<number>, from = 0) {
  let now = from
  let level = start
  for (const delta of frames) {
    now += delta
    level = governor.frame(now, level) ?? level
  }
  return { level, now }
}
const repeat = (delta: number, times: number) => Array<number>(times).fill(delta)

describe('calidad automática', () => {
  it('el reposo no cuenta como lentitud', () => {
    // Una hora de lecturas cada 4 s, con unos pocos cuadros en cada una
    const frames = Array.from({ length: 900 }, () => [4000, 8, 8, 8]).flat()
    expect(run(new QualityGovernor(), 'high', frames).level).toBe('high')
  })
  it('una ventana oculta, con un cuadro por segundo, tampoco', () => {
    expect(run(new QualityGovernor(), 'high', repeat(1000, 600)).level).toBe('high')
  })
  it('baja si el equipo no sostiene la fluidez', () => {
    expect(run(new QualityGovernor(), 'high', repeat(25, 200)).level).toBe('medium')
    expect(run(new QualityGovernor(), 'high', repeat(45, 400)).level).toBe('low')
  })
  it('un tirón aislado no cambia nada', () => {
    expect(run(new QualityGovernor(), 'high', [...repeat(8, 80), 150, 140, ...repeat(8, 200)]).level).toBe('high')
  })
  it('se recupera una vez y no oscila', () => {
    const governor = new QualityGovernor()
    let state = run(governor, 'medium', repeat(16.7, 700))
    expect(state.level).toBe('high')
    state = run(governor, 'high', repeat(25, 200), state.now)
    expect(state.level).toBe('medium')
    expect(run(governor, 'medium', repeat(16.7, 3000), state.now).level).toBe('medium')
  })
})

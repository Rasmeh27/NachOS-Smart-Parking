import { Building2, Maximize, Minimize, Minus, Plus, RotateCcw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { cx, IconButton, Segmented } from '@/components/ui'
import { director } from '@/scene/cameras/director'
import { HOME, TOP } from '@/scene/cameras/shots'
import { requestFrame } from '@/scene/runtime'
import { useSceneStore, type ViewMode } from '@/stores/sceneStore'
import { useSelectionStore } from '@/stores/selectionStore'
import { reportError } from '@/stores/uiStore'

export function setView(mode: ViewMode) {
  useSceneStore.getState().setViewMode(mode)
  useSelectionStore.setState({ selectedId: null })
  director.fly(mode === 'top' ? TOP : HOME)
}

export function toggleBuildings() {
  const { buildingMode, setBuildingMode } = useSceneStore.getState()
  setBuildingMode(buildingMode === 'hidden' ? 'auto' : 'hidden')
  requestFrame()
}

export function useFullscreen(): [boolean, () => void] {
  const [active, setActive] = useState(() => document.fullscreenElement !== null)
  useEffect(() => {
    const sync = () => setActive(document.fullscreenElement !== null)
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])
  const toggle = () => {
    const task = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()
    task.catch(() => reportError(new Error('Este navegador no permite la pantalla completa.')))
  }
  return [active, toggle]
}

const Divider = () => <span className="mx-1 h-6 w-px bg-line" aria-hidden />

export function SceneControls() {
  const { viewMode, buildingMode } = useSceneStore(useShallow((state) => ({ viewMode: state.viewMode, buildingMode: state.buildingMode })))
  const [fullscreen, toggleFullscreen] = useFullscreen()
  const hidden = buildingMode === 'hidden'
  return (
    <div role="toolbar" aria-label="Controles de la vista" className="panel pointer-events-auto flex items-center rounded-2xl! p-1.5">
      <Segmented
        label="Tipo de vista"
        value={viewMode}
        onChange={setView}
        options={[{ value: 'perspective', label: 'Vista 3D' }, { value: 'top', label: 'Superior' }]}
      />
      <Divider />
      <button
        type="button"
        aria-pressed={hidden}
        onClick={toggleBuildings}
        className={cx(
          'flex h-10 items-center gap-2 rounded-xl px-3 text-[13px] font-medium whitespace-nowrap transition-colors duration-150',
          hidden ? 'bg-[#f4eaff] text-primary-dark' : 'text-[#3f3f46] hover:bg-[#f1f0f6]',
        )}
      >
        <Building2 size={17} aria-hidden />
        {hidden ? 'Mostrar edificios' : 'Ocultar edificios'}
      </button>
      <Divider />
      <IconButton label="Alejar" onClick={() => director.zoom(1.25)}><Minus size={18} /></IconButton>
      <IconButton label="Acercar" onClick={() => director.zoom(0.8)}><Plus size={18} /></IconButton>
      <IconButton label="Restablecer cámara" onClick={() => setView('perspective')}><RotateCcw size={17} /></IconButton>
      <IconButton label={fullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'} onClick={toggleFullscreen}>
        {fullscreen ? <Minimize size={17} /> : <Maximize size={17} />}
      </IconButton>
    </div>
  )
}

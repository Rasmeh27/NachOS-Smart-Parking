import { EffectComposer, N8AO, SMAA, ToneMapping, Vignette } from '@react-three/postprocessing'
import { ToneMappingMode } from 'postprocessing'
import { useSceneStore } from '@/stores/sceneStore'

/**
 * Oclusion ambiental, mapeo tonal filmico y antialiasing. Sin bloom ni desenfoque.
 *
 * El multimuestreo, en el lienzo o en el buffer intermedio, duplica el tiempo por cuadro en una grafica
 * integrada: solo se usa en alta. Los demas niveles suavizan con SMAA. Todos comparten la misma cadena, asi que
 * cambiar de nivel no recompila los materiales de la escena.
 */
export function Effects() {
  const quality = useSceneStore((state) => state.quality)
  const high = quality === 'high'
  return (
    <EffectComposer key={quality} multisampling={high ? 4 : 0} enableNormalPass={false}>
      {quality === 'low' ? (
        <></>
      ) : (
        <N8AO aoRadius={1.5} distanceFalloff={0.7} intensity={2.3} color="#2a2140" quality="performance" halfRes={!high} />
      )}
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <Vignette eskil={false} offset={0.32} darkness={0.26} />
      {high ? <></> : <SMAA />}
    </EffectComposer>
  )
}

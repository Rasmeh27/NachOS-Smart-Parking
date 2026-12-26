# Estado del proyecto

26 de diciembre de 2026. Se separa el avance visual del avance de IA porque están en puntos distintos.

## Resumen

- **Demostración visual: lista.** Funciona con `pnpm install` y `pnpm dev`, sin otros servicios.
- **Integración en vivo: funciona con fotos y video, sin validar con una webcam.** El recorrido completo, de la imagen al
  mapa 3D, se probó con la foto real de la Zona A.

## Demostración visual

| Criterio de aceptación | Estado | Evidencia |
| --- | --- | --- |
| Residencial reconocible | Cumple, a criterio de quien lo conozca | Comparado con las fotos: toldos, franjas verde agua, distribución de A y B |
| Detalle arquitectónico real | Cumple | Vanos retraídos, balcones, rejas, toldos con faldón, climatizadores, azoteas |
| Vehículos identificables | Cumple | Cinco tipos procedurales |
| Selección y navegación | Cumple | Flujos automáticos, incluido el clic directo sobre el 3D |
| Entradas, salidas y cronómetros | Cumple | Las 16 maniobras (8 espacios) se comprueban sin choques |
| Estados distinguibles sin depender del color | Cumple | Texto, icono y patrón en cada estado |
| Modo presentación | Cumple | Cuatro formatos; exportación verificada en 1080 × 1920: 1802 cuadros a 60 FPS |
| Adaptación a móvil | Cumple en emulación | 390 × 844. **No se probó en un teléfono real** |
| Sin controles decorativos ni errores | Cumple | 12 flujos en la versión de producción, sin errores de consola |

## Integración real

| Criterio de aceptación | Estado |
| --- | --- |
| Conectar la webcam | **Sin validar.** Programado y probado con una cámara simulada; no se abrió ninguna física |
| Calibrar los espacios | Cumple, con imagen local, captura y archivo importado |
| Detectar vehículos reales | Cumple en las dos fotos: 8 de 8 espacios correctos, con B-04 en confianza baja |
| Actualizar estados automáticamente | Cumple con foto y con video hecho a partir de una foto |
| Gestionar la pérdida de señal | Cumple: pasa a «Por verificar», nunca a disponible |
| Registrar sesiones | Cumple en SQLite y PostgreSQL 17 |
| Documentar pruebas y errores | Cumple: [VISION.md](VISION.md) |

Dos fotos no permiten afirmar un porcentaje de acierto. Hacen falta horas de video real, con noche, lluvia y contraluz.

## Pruebas automáticas

| Conjunto | Resultado |
| --- | --- |
| Interfaz (`pnpm test`) | 49 pasan |
| API | 65 pasan |
| Visión | 99 pasan; 6 usan las fotos privadas y se omiten si faltan |
| Flujos en Chrome (`pnpm e2e`) | 12 pasan |
| En vivo con API y visión reales (`apps/web/scripts/e2e-live.mjs`) | Pasa |

## Rendimiento medido

1920 × 1080, escena en rotación continua, calidad alta con paneles de vidrio. Navegador sin ventana.

| Equipo | FPS | Antes de optimizar |
| --- | --- | --- |
| RTX 5060 portátil, Edge con escala 125 % | 120, el límite de la pantalla | 120 |
| AMD Radeon 780M integrada, Edge | 76 de mediana | 41 |

Las cifras de la gráfica integrada varían bastante entre pasadas, según lo que haga el equipo en ese momento.

| Interacción | Ahora | Antes |
| --- | --- | --- |
| Seleccionar un espacio, peor cuadro | 50 ms | 142 ms |
| Entrada simulada completa | 8 a 14 s | 12 a 23 s |
| En reposo | 0 cuadros por segundo | 0 |
| Primera carga con `pnpm dev`, sin caché | 4,4 s en Edge | 7,9 s en Chrome |

- La interfaz se puede usar mientras el escenario termina de prepararse.
- Para repetir las mediciones, en `apps/web`: `node scripts/bench.mjs low` y `node scripts/idle.mjs`.
- **El objetivo de 30 FPS en móviles no está comprobado.**

## Pendiente

1. Validar una webcam real: apertura, desconexión y varias horas seguidas.
2. Medir en teléfonos reales.
3. Verificar en sitio medidas, orientación y número total de espacios.
4. Probar el aviso de mal estacionamiento con un caso real.
5. Autenticación, si algún día se usa fuera del propio equipo.

## Limitaciones conocidas

- Solo una captura a la vez: con una cámara en la Zona A, la Zona B queda por verificar.
- Si la cámara se mueve, el sistema no lo detecta: hay que recalibrar.
- El difuminado automático de personas y matrículas puede fallar. No publiques imagen de cámara sin revisarla.
- En vivo, los vehículos del mapa son genéricos: la cámara no identifica modelo ni color.
- La exportación de video necesita Chrome o Edge.

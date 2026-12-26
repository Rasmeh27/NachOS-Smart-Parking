# Arquitectura

```
                      config/residential-demo/site.json
                     (edificios, espacios, zonas, cámaras)
                        │                         │
┌───────────────────────▼──────────┐    ┌─────────▼────────┐    ┌──────────────────────┐
│ apps/web                         │    │ apps/api         │    │ services/vision      │
│                                  │ WS │                  │HTTP│                      │
│ escena 3D ◄─ estado ◄─ fuente ◄──┼────┤ sesiones, alertas│◄───┤ cámara → YOLOX →     │
│                        ▲         │HTTP│ estadísticas     │    │ asignación → motor   │
│              simulación (Demo)   │    │ PostgreSQL/SQLite│    │ de ocupación         │
└──────────────────────────────────┘    └──────────────────┘    └──────────────────────┘
              ▲                                                            │
              └──────────────── imagen MJPEG, solo en este equipo ─────────┘
```

## Ideas principales

**Una sola interfaz para Demo y En vivo.** `ParkingSource` (`services/source.ts`) define consultas y comandos. La
simulación y la API emiten los mismos mensajes (`WsMessage`), así que ninguna pantalla distingue el origen salvo para
rotularlo. Los datos simulados llevan `origin: 'simulated'` y nunca llegan a la base de datos.

**No saber es un estado.** Sin cámara, sin calibrar, con datos viejos o con mala visibilidad, un espacio queda en
`UNKNOWN`. Nunca pasa a disponible por falta de información. La ocupación se calcula solo sobre espacios evaluables.

**La cámara no inventa.** Un vehículo que ya estaba al iniciar figura con «Hora de llegada desconocida». En vivo, un
cambio se muestra con un fundido y un modelo neutro: la cámara no observó ni la trayectoria ni la marca.

**Dos sistemas de coordenadas que no se mezclan.** El mundo 3D usa metros (`site.json`). La detección usa coordenadas
de imagen de 0 a 1 (`Calibration`). Solo los une el código del espacio y, en la visión, una homografía calculada.

## Frontend

| Carpeta | Responsabilidad |
| --- | --- |
| `scene/buildings` | Genera los edificios desde la configuración y resuelve el corte arquitectónico |
| `scene/vehicles` | Vehículos procedurales: una malla por tipo y un material que pinta cristales, luces y juntas |
| `scene/environment` | Suelo, vegetación y entorno urbano abstracto |
| `scene/parking` | Marcadores de los espacios |
| `scene/cameras` | Encuadre, límites, planos y cámara simulada |
| `simulation` | Planificador de maniobras, reloj, historial y motor de la demo. No importa Three.js |
| `stores` | Estado con Zustand, dividido por tema |
| `features` | Pantallas y paneles |
| `services` | Fuentes de datos y selección de modo |

**Renderizado bajo demanda.** Si nada cambia, no se dibuja. Lo que se anima pide cuadros con `requestFrame()`, y las
sombras se recalculan solo cuando algo se mueve (`requestShadows()`). Las etiquetas y la tarjeta siguen a la cámara
escribiendo en el DOM, sin pasar por React en cada cuadro.

**Corte arquitectónico.** Cada edificio tiene su plano de corte. Si tapa el patio o el espacio elegido, baja hasta
mostrar la planta y vuelve a subir cuando deja de estorbar. La planta interior es ilustrativa.

**Maniobras.** `pathPlanner.ts` usa A* híbrido con curvas de Dubins y un radio de giro real. Comprueba cada pose contra
muros, aceras, jardineras, postes y vehículos. Si entrar de frente exige demasiadas maniobras, entra en reversa. Corre
en un Web Worker para no congelar la escena.

**Exportación de video.** La demo se graba con un reloj propio, cuadro a cuadro, por lo que el resultado no depende de
la velocidad del equipo. En vivo se graba en tiempo real.

**Calidad gráfica.** Tres niveles cambian resolución, sombras, antialiasing y el material de los paneles. En automático,
`scene/quality.ts` baja un nivel si el equipo no sostiene la fluidez y se recupera una vez. Solo cuenta cuadros
consecutivos: la escena se detiene en reposo y esa pausa no es lentitud.

**Vidrio.** Los paneles usan la utilidad `panel` (`index.css`). En calidad alta, `lib/glass.ts` añade refracción en el
borde con un filtro SVG hecho a la medida de cada panel; solo funciona en Chrome y Edge. En media queda el desenfoque y
en baja un relleno casi opaco. Las piezas interiores (`tile`, `well`) no llevan filtro propio: anidarlos es caro.

**Marca.** `config/brand.ts` contiene los colores y el trazado vectorial del logo, obtenidos de los archivos originales.

## Servicios de Python

La API guarda y publica; la visión observa. El motor de ocupación (`services/vision/occupancy`) es Python puro con reloj
inyectable: no conoce ni OpenCV ni el modelo, y se prueba sin imágenes. Detalles y límites en [VISION.md](VISION.md).

## Decisiones

| Decisión | Motivo |
| --- | --- |
| YOLOX en vez de Ultralytics YOLO | Apache-2.0. Ultralytics es AGPL-3.0 y exige licencia comercial para un producto cerrado |
| Vehículos y texturas procedurales | Sin licencias dudosas, sin descargas y sin marcas reales |
| SQLite si no hay `DATABASE_URL` | Probar en vivo no debe exigir Docker. Las migraciones se prueban en ambos |
| Three.js 0.187 y no 0.188 | `postprocessing` aún no admite la 0.188 |
| Una captura a la vez | Suficiente para el MVP con una webcam. Cambiar de cámara deja la otra zona por verificar |

## Seguridad local

Los servicios escuchan en `127.0.0.1`, aceptan solo los orígenes configurados y la entrada de datos de la visión exige
una clave generada en cada instalación. No hay usuarios ni sesiones: **no los expongas a internet tal como están**.

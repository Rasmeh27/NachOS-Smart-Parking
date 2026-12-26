# Modificar el residencial

El escenario sale de [`config/residential-demo/site.json`](../config/residential-demo/site.json). Al guardar con
`pnpm dev` activo, la página se actualiza. Si algo no cuadra (un módulo fuera de la fachada, una zona inexistente), la
aplicación indica qué corregir en lugar de dibujar mal.

Las medidas actuales son **estimaciones a partir de fotografías**. Cuando midas en sitio, corrígelas y cambia
`dimensionsAreEstimated` a `false`.

## Coordenadas

En metros. `x` crece hacia el este, `z` hacia el sur, `y` hacia arriba. El origen es el centro del patio.
Los rectángulos se escriben como rangos: `"x": [oeste, este], "z": [norte, sur]`.

## Espacios

```json
{ "id": "A-05", "zoneId": "A", "position": [6.1, 3.3], "rotationDeg": 90, "size": [2.6, 5.0] }
```

`position` es el centro `[x, z]`, `rotationDeg` el rumbo de la nariz del vehículo (0 norte, 90 este) y `size` es
`[ancho, largo]`. Las líneas compartidas se pintan una sola vez.

Tras añadir o mover espacios:

1. Define su estado inicial de demo en `demo-initial.json`. Si falta, empieza disponible.
2. Ejecuta `pnpm test`: comprueba que se pueda entrar y salir de cada espacio sin chocar.
3. Reinicia la API para que registre los nuevos espacios y calíbralos en la cámara.

## Edificios

```json
{
  "id": "norte", "name": "Edificio Norte",
  "footprint": { "x": [-10, 9], "z": [-21, -10] },
  "floors": 4, "floorHeight": 2.9,
  "awning": "awningRed",
  "cutHeight": 1.15,
  "facades": { "south": [ ... ] }
}
```

`cutHeight` es la altura a la que se corta cuando estorba. Para quitar un edificio, borra su bloque.

Cada fachada es una lista de módulos. `at` son los metros desde la esquina izquierda, **mirando la fachada desde
fuera**. Con `floors` limitas los pisos (0 es la planta baja); sin él, aparece en todos.

| Módulo | Campos | Notas |
| --- | --- | --- |
| `window` | `width`, `height`, `sill`, `awning`, `grille` | `awning`: `slope` (faldón) o `barrel` (curvo) |
| `windowRow` | los de `window`, más `count` y `spacing` | Fila de ventanas iguales |
| `balcony` | `width`, `depth`, `rail` | `rail`: `belly`, `bars` o `solidCorner`. Incluye su toldo |
| `entrance` | `width` | Franja verde agua con puerta y ventanas de escalera |
| `ac` | `y` | Altura del equipo respecto al piso |

Los colores están en `palette`.

## Suelo y circulación

- `ground`: asfalto, aceras, jardineras y césped. `plants` puede ser `hedge`, `tropical`, `mixed`, `flowers` o `none`.
- `traffic.drivable`: zonas por donde circulan los vehículos de la demo. Debe cubrir los espacios y el acceso.
- `traffic.entry` y `traffic.exit`: poses de entrada y salida, `[x, z, rumbo]`.

## Cámaras

`cameras` define la posición de la cámara **simulada** y el nombre que se muestra. No afecta a la cámara real: su
encuadre se define al [calibrar](CALIBRACION.md). `zones[].cameraId` indica qué cámara cubre cada zona.

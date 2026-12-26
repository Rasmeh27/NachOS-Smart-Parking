# Servicio de visión

Convierte la imagen de una cámara en el estado de cada espacio. Todo ocurre en este equipo: ninguna
imagen sale de él ni se guarda en disco.

```
cámara / video / foto → detector → seguimiento → asignación a espacios → confirmación en el tiempo → API
      camera/          detection/    tracking/      occupancy/assignment     occupancy/engine     app/ingest
```

## Qué está comprobado y qué no

| Aspecto | Estado |
| --- | --- |
| Detección en las dos fotos reales, con GPU y CPU | Comprobado: los 7 vehículos visibles y el casi oculto de B-04 |
| Asignación a los 8 espacios | Comprobado en esas fotos y en un escenario sintético con todas las combinaciones |
| Llegada, salida y pérdida de señal con la API real | Comprobado con un video hecho a partir de una foto |
| **Webcam física** | **Sin validar.** Está programada y probada con una cámara simulada, pero no se ha abierto ninguna real |
| Noche, lluvia, contraluz, sombras fuertes | Sin validar: no hay material |
| Vehículos en movimiento reales, varias horas seguidas | Sin validar |
| Aviso de mal estacionado con un caso real | Sin validar: solo casos sintéticos. En las dos fotos no da falsos avisos |

Dos fotos bastan para detectar errores graves, no para dar un porcentaje de acierto del sistema.

## Detector

[YOLOX](https://github.com/Megvii-BaseDetection/YOLOX) 0.1.1rc0 (Apache-2.0), entrenado con COCO, sobre
ONNX Runtime 1.32. Se descartó Ultralytics por su licencia AGPL-3.0. `scripts/download_model.py` descarga los
archivos, comprueba su SHA-256 y no ejecuta nada de su contenido.

Usa CUDA si funciona de verdad (hace una inferencia de prueba) y si no, la CPU. `/health` y `/status` indican
el dispositivo en uso, no el solicitado. Con `VISION_MODEL=auto` se usa `yolox_m` en GPU y `yolox_s` en CPU.

Latencia por fotograma en una RTX 5060 portátil, con preparación de la imagen y filtrado incluidos. Es la
mediana de 30 repeticiones; el rango abarca varias ejecuciones, porque la GPU cambia de frecuencia:

| Modelo | GPU (CUDA) | CPU |
| --- | --- | --- |
| `yolox_m` | 16–31 ms | 220–253 ms |
| `yolox_s` | 12–15 ms | 88–102 ms |

La asignación a los espacios añade entre 3 y 10 ms.

### Resultado en las fotos

Confianza del detector / confianza del estado:

| Espacio | Realidad | `yolox_m` | `yolox_s` |
| --- | --- | --- | --- |
| A-01 | ocupado | 0.86 / 0.93 | 0.64 / 0.82 |
| A-02 | ocupado | 0.90 / 0.95 | 0.82 / 0.91 |
| A-03 | libre | libre / 0.81 | libre / 0.81 |
| A-04 | ocupado | 0.77 / 0.88 | 0.76 / 0.88 |
| B-01 | ocupado | 0.92 / 0.96 | 0.88 / 0.94 |
| B-02 | ocupado | 0.91 / 0.95 | 0.73 / 0.86 |
| B-03 | ocupado | 0.93 / 0.96 | 0.64 / 0.82 |
| B-04 | ocupado, casi tapado por un toldo | 0.66 / **0.45** | 0.49 / **0.40** |

- `yolox_s` ve además un vehículo inexistente (0.42) en un toldo oscuro. No cae en ningún espacio y se ignora.
- Las jeepetas suelen salir como `truck`: COCO no tiene una clase para ellas.

## A qué espacio pertenece cada vehículo

Desde un balcón, un vehículo alto tapa parte del espacio que tiene detrás. Por eso no sirve preguntar cuánto
espacio cubre su recuadro: en la zona A, el recuadro de la jeepeta de A-02 cubre más de la mitad del suelo de A-01.

Se compararon cuatro métodos:

- **Cobertura de la caja**: parte del polígono cubierta por el recuadro.
- **IoU**: intersección entre unión de recuadro y polígono.
- **A. Banda inferior**: la mitad baja del recuadro representa las ruedas.
- **B. Plano del suelo**: con las medidas de los espacios (`site.json`) y su posición en la imagen se calcula la
  homografía suelo → imagen y, de ella, la dirección vertical. Así se busca en qué punto del suelo un vehículo
  *con altura* produciría ese recuadro, y las superficies se comparan en metros.

Solape de cada vehículo con su espacio y con el vecino más afectado:

| Método | Propio (mínimo) | Vecino (máximo) |
| --- | --- | --- |
| IoU | 0.35 | 0.28 |
| A. Banda inferior | 0.78 | 0.12 |
| B. Plano del suelo | 1.00 | 0.00 |

Con un umbral de 0.30, el IoU acierta por muy poco. Para medirlo mejor se quitaron todos los subconjuntos
posibles de vehículos (la respuesta correcta se conoce) y se movió cada borde de los recuadros al azar:

| Método | Ruido | Zona A: aciertos / falsos ocupados / sin dato | Zona B: aciertos / falsos ocupados / sin dato |
| --- | --- | --- | --- |
| Cobertura de la caja | 0 % | 93.8 / 6.2 / 0 | 87.5 / 12.5 / 0 |
| IoU | 0 % | 100 / 0 / 0 | 100 / 0 / 0 |
| IoU | 6 % | 94.9 / 3.0 / 0 | 99.6 / 0 / 0 |
| A. Banda inferior | 6 % | 94.0 / 0 / 6.0 | 87.3 / 0 / 12.7 |
| **B. Plano del suelo** | 6 % | **100 / 0 / 0** | **87.5 / 0 / 12.5** |

El 12.5 % «sin dato» de la zona B es deliberado: es B-04 sin vehículo detectado. Los otros métodos lo dan por
libre sin poder verlo, y aquí cuenta como acierto porque el vehículo se quitó a propósito.

**Decisión**: B como método principal y A como respaldo, vehículo a vehículo, cuando B no puede aplicarse:
menos de dos polígonos de cuatro puntos, error de reproyección mayor que el 3 % de la diagonal, espacio que no
está en `site.json` o recuadro que ningún vehículo de tamaño real explicaría (como el trozo visible de B-04).

Después, el algoritmo húngaro reparte los vehículos entre los espacios de una sola vez: un vehículo nunca ocupa
dos. La puntuación suma solape (70 %), punto central dentro del polígono (20 %) y confianza (10 %).

### Si la calibración se dibuja con descuido

Aciertos al mover cada esquina al azar (porcentaje del lado mayor de la imagen):

| Error por esquina | A. Banda inferior (zona A / B) | B. Plano del suelo (zona A / B) | B consigue calcular el plano |
| --- | --- | --- | --- |
| 1 % | 99.8 / 100 | 100 / 100 | 100 / 100 % |
| 2 % | 97.2 / 100 | 99.8 / 99.7 | 94 / 100 % |
| 3 % | 94.8 / 99.0 | 96.0 / 99.0 | 36 / 56 % |

### Límites conocidos

- `site.json` tiene medidas **estimadas**. El plano encajó con un error del 1.2 % (zona A) y del 0.3 % (zona B) de
  la diagonal, pero las distancias en metros no son un levantamiento.
- Se supone que el vehículo está paralelo al espacio. Uno atravesado se ubica peor.
- Se supone una lente sin distorsión apreciable. Un gran angular necesitaría corregirla antes.
- Sin plano del suelo y con una vista muy lateral, la banda inferior llega a invadir el espacio vecino. Por eso
  exige más solape para avisar de un mal estacionado y nunca lo da por seguro (`pending_review`).

## Cuándo se dice «libre»

«No se detecta un vehículo» no significa «está libre». Solo se afirma si el espacio se puede ver:

| Situación | Resultado |
| --- | --- |
| Se dibujó menos de la mitad del espacio porque algo lo tapa | `UNKNOWN` · `low_visibility` |
| Hay una detección dudosa (entre 0.10 y el mínimo configurado) | `UNKNOWN` · `low_visibility` |
| Otro vehículo taparía el 60 % o más de un auto estacionado ahí, o lo invade | `UNKNOWN` · `occluded` |
| No llegan imágenes | `UNKNOWN` · `camera_disconnected` |
| Hay imágenes, pero no análisis recientes | `UNKNOWN` · `stale_data` |

Los tres primeros casos mantienen el último estado durante `staleAfterSec` antes de cambiar.

**Lo que no puede detectar**: si se dibuja completo un espacio que está tapado por un toldo, el sistema no sabe
que está tapado. Hay que dibujar solo la parte visible (ver [CALIBRACION.md](CALIBRACION.md)).

## Confirmación en el tiempo

- Un cambio debe durar `occupyConfirmSec` o `releaseConfirmSec`, con al menos 3 fotogramas y el 80 % a favor. Un
  fotograma aislado no cambia nada.
- La hora de llegada es la del primer fotograma en que se vio el vehículo, y solo existe si antes se vio libre.
  Si ya estaba, `arrivalObserved=false`.
- Si se pierde de vista un espacio ocupado y al volver sigue ocupado, continúa la misma estadía. No se distingue
  si es otro vehículo: el sistema no identifica vehículos ni lee matrículas.
- Un mal estacionado se avisa tras `misparkedConfirmSec`. Es `possible` solo si la geometría se ve completa.

`detectionConfidence` es la puntuación del detector. `stateConfidence` combina detector, solape y visibilidad, y
baja mientras la evidencia contradice al estado. Es una guía para comparar, **no una probabilidad calibrada**.

## Privacidad

- Los fotogramas viven solo en memoria. Los archivos subidos se guardan en `services/vision/data/uploads`, con
  un nombre generado, y se borran al detener la captura, al cerrar el servicio y al volver a iniciarlo.
- El servicio escucha en `127.0.0.1` y rechaza peticiones de páginas que no estén en `CORS_ORIGINS`.
- Listar las cámaras no las enciende. Solo lo hacen `?probe=true` e iniciar una captura.

| Modo | Qué oculta |
| --- | --- |
| `off` | Nada |
| `masks` | Las máscaras dibujadas en la calibración |
| `auto` (por defecto) | Las máscaras, las personas detectadas y la mitad inferior de los vehículos |

**`auto` no es una garantía.** Depende del detector, que no ve a todas las personas ni todos los vehículos, y una
matrícula puede quedar fuera de la zona pixelada. Para publicar imágenes, dibuja máscaras fijas sobre ventanas,
balcones y accesos, y revisa el resultado. Si un fotograma aún no se ha analizado, `auto` lo pixela entero.

El pixelado se aplica a la imagen que se muestra; el detector trabaja con la original, en memoria.

## Probar y medir

Desde `services/vision`:

```powershell
.\.venv\Scripts\python -m pytest                     # pruebas
.\.venv\Scripts\python -m scripts.evaluate_photos    # tablas de este documento
```

La segunda orden, y las pruebas con fotos reales, necesitan `private/reference` y `private/calibration`, que no
forman parte del repositorio. Sin ellas, esas pruebas se omiten.

Para usar otro modelo basta una clase con `info` y `detect(imagen)` (protocolo `Detector` en
`detection/base.py`) y crearla en `open_detector`.

## Licencias

| Componente | Licencia | Nota |
| --- | --- | --- |
| YOLOX 0.1.1rc0 (código y modelos) | Apache-2.0 | Entrenado con COCO: anotaciones CC BY 4.0, fotos con las condiciones de Flickr |
| ONNX Runtime | MIT | |
| OpenCV (`opencv-python-headless`) | Apache-2.0 | El paquete incluye FFmpeg (LGPL-2.1) |
| NumPy, SciPy | BSD-3-Clause | |
| FastAPI, Pydantic | MIT | |
| Uvicorn, Starlette, HTTPX | BSD-3-Clause | |
| CUDA y cuDNN (`nvidia-*`) | Propietaria de NVIDIA | Solo con GPU. Leer sus condiciones antes de redistribuir |

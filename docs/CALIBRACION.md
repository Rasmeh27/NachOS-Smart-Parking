# Calibrar una cámara

Calibrar es dibujar dónde está cada espacio en la imagen. Se hace una vez por cámara y se repite solo si la
cámara se mueve. Lleva unos cinco minutos.

> La captura con una webcam física todavía no se ha validado con hardware real. Prueba primero con una foto o un
> video tomado desde el mismo lugar: el procedimiento es idéntico.

## 1. Colocar la cámara

- Fíjala bien. Si se mueve unos centímetros, los polígonos dejan de coincidir.
- Ponla lo más alta posible y de frente a los espacios. Cuanto más lateral la vista, más se tapan los vehículos.
- Incluye completos los espacios, con sus líneas pintadas, y evita que toldos o plantas los cubran.
- Evita el contraluz. Los vidrios producen reflejos: mejor fuera o pegada al vidrio.
- Desactiva el zoom y el encuadre automáticos si la cámara los tiene: cambian la imagen sin avisar.
- Encuadra solo lo necesario. Ventanas, balcones y zonas de paso ajenas deben quedar fuera o cubiertas con una
  máscara. Consulta las normas del residencial antes de instalarla.

## 2. Iniciar la captura

1. Inicia los servicios con `.\infrastructure\dev-all.ps1`.
2. Cambia a **En vivo**, abre **Cámaras** y elige «Cámara Zona A» o «Cámara Zona B».
3. Elige la fuente, webcam o archivo, y pulsa **Iniciar captura**. La lista de webcams no las enciende.
4. Pulsa **Calibrar espacios**. El mapa 3D queda a la izquierda: elige allí cada espacio y márcalo en la imagen.

Para practicar sin cámara, en la **Demo** usa **Practicar calibración**.

Solo funciona una captura a la vez. Al cambiar de cámara, los espacios de la anterior quedan sin dato.

## 3. Dibujar los espacios

Dibuja la **superficie del suelo** de cada espacio, no el vehículo:

- **Cuatro puntos, uno por esquina**, siguiendo las líneas pintadas. Con cuatro puntos en al menos dos espacios, el
  sistema calcula el plano del suelo y acierta mejor. El orden de las esquinas no importa.
- Si un vehículo tapa una línea, continúala a ojo. Es más fácil con el estacionamiento vacío.
- Los espacios vecinos comparten línea: haz coincidir sus esquinas.
- **Si algo fijo tapa parte del espacio (un toldo, una planta), dibuja solo la parte visible**, con los puntos que
  hagan falta. Si queda a la vista menos de la mitad, el sistema nunca dirá que está libre: dirá que no lo sabe.
  Si lo dibujas completo creerá que lo ve y puede darlo por libre sin estarlo.
- Comprueba que cada polígono tenga el código correcto (`A-01`, `A-02`…): los códigos ligan la imagen con el plano 3D.

Un error de hasta el 1 % del lado mayor de la imagen (unos 20 píxeles en 1920×1080) no afecta. A partir del 3 % ya
se nota.

## 4. Dibujar las máscaras de privacidad

Cubre ventanas, balcones, puertas y zonas de paso. Las máscaras se aplican a la imagen que se muestra, en los modos
`masks` y `auto`. No afectan a la detección. El modo automático ayuda, pero no es fiable por sí solo.

## 5. Guardar y comprobar

Al guardar, la API revisa los polígonos y aumenta la versión. La visión la aplica en unos tres segundos, sin
reiniciar. Se rechaza un polígono si tiene menos de 3 puntos, sale del encuadre, se cruza consigo mismo, es
diminuto o pertenece a otra cámara.

Con la superposición activada, comprueba:

- Los polígonos siguen las líneas pintadas.
- El contorno blanco, que es la base calculada de cada vehículo, queda **bajo** el vehículo y dentro de su espacio.
- Los espacios vacíos aparecen como libres y los ocupados como ocupados, tras unos segundos.

## Cuándo repetirla

- Si se mueve la cámara o cambia el zoom. El sistema **no detecta** un desplazamiento: revísalo de vez en cuando.
- Si cambia la proporción de la imagen, por ejemplo de 4:3 a 16:9. Esto sí se detecta: los espacios pasan a «no
  calibrado» y se muestra un aviso. Cambiar la resolución con la misma proporción no afecta.

## Ajustes

| Ajuste | Por defecto | Cuándo cambiarlo |
| --- | --- | --- |
| `occupyConfirmSec` | 3 s | Súbelo si vehículos que solo pasan marcan ocupado |
| `releaseConfirmSec` | 5 s | Súbelo si un espacio ocupado aparece libre por momentos |
| `staleAfterSec` | 10 s | Tiempo sin datos antes de pasar a desconocido |
| `minDetectionConfidence` | 0.35 | Bájalo si no detecta vehículos; súbelo si ve vehículos donde no hay |
| `minSpotOverlap` | 0.30 | Parte del vehículo que debe estar en el espacio |
| `misparkedOverlap` | 0.25 | Parte del vehículo sobre el espacio vecino para avisar |
| `misparkedConfirmSec` | 6 s | Tiempo que debe durar antes de avisar |
| `detectMotorcycles` | no | Actívalo si las motocicletas ocupan espacios |

## Problemas frecuentes

| Síntoma | Causa probable |
| --- | --- |
| «No se pudo abrir la cámara» | Otra aplicación la está usando, o Windows bloquea el acceso: Configuración → Privacidad y seguridad → Cámara |
| Todos los espacios en «no calibrado» | Falta calibrar esa cámara o cambió la proporción de la imagen |
| Un espacio siempre en `low_visibility` | Se ve menos de la mitad, o su polígono es mucho más pequeño que el espacio real |
| Un espacio siempre en `occluded` | El vehículo vecino lo tapa desde ese ángulo: sube la cámara o cámbiala de lado |
| El contorno blanco no coincide con los vehículos | Revisa las esquinas y que los códigos no estén intercambiados |
| Va lento | Comprueba en el estado si usa `cuda` o `cpu`. Con CPU, `VISION_MODEL=yolox_s` |

## Guardar y cargar calibraciones

En la pantalla de calibración, **Exportar** descarga el archivo e **Importar** lo carga y lo valida. También se puede
hacer por consola.

Una calibración es un JSON con el formato `Calibration` de [API_CONTRACT.md](API_CONTRACT.md): coordenadas de 0 a 1
con origen arriba a la izquierda. Para guardar una copia y volver a cargarla, desde `services/vision`:

```powershell
Invoke-RestMethod http://127.0.0.1:8000/api/v1/calibrations/cam-01 | ConvertTo-Json -Depth 10 |
    Out-File ..\..\private\calibration\cam-01.json -Encoding ascii
.\.venv\Scripts\python -m scripts.push_calibration ..\..\private\calibration\cam-01.json
```

Sin argumentos, carga todos los archivos de `private/calibration`. Esa carpeta no se sube al repositorio.

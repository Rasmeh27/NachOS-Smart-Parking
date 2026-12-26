# Registro de progreso

Avance por módulo. El detalle de lo probado y lo pendiente está en [REPORTE.md](REPORTE.md).

| Módulo | Estado | Notas |
| --- | --- | --- |
| M00 Inicialización | Completo | Monorepo con pnpm, contrato entre servicios, configuración declarativa |
| M01 Escenario 3D | Completo | 5 edificios, 5 tipos de vehículo, vegetación, entorno, corte arquitectónico |
| M02 Dashboard | Completo | Escritorio, tableta y móvil con navegación propia |
| M03 Simulación | Completo | Maniobras con planificador, demo de 30 s repetible |
| M04 Studio Mode | Completo | Cuatro formatos, comparación y exportación MP4 a 60 FPS |
| M05 Backend | Completo | API, WebSocket, migraciones; probado con SQLite y PostgreSQL 17 |
| M06 Webcam | **Falta validar** | Captura, selección y calibración hechas. No se ha abierto una webcam física |
| M07 Inteligencia artificial | Validado con fotos | YOLOX en GPU y CPU, asignación y estabilidad temporal. Falta video real |
| M08 Alertas y estadísticas | Completo en demo | En vivo, el mal estacionamiento solo se probó con casos sintéticos |
| M09 QA | Hecho en este equipo | 225 comprobaciones automáticas y revisión visual. Falta un teléfono real y pruebas de larga duración |

## Suposiciones

- **Orientación.** Las fotos se tomaron desde el edificio de toldos rojos, al norte del patio. La Zona A queda al este y
  la B al oeste. Encaja con la vista satelital, pero no se verificó en sitio.
- **Medidas.** Estimadas a partir de espacios de unos 2,6 × 5 m y pisos de 2,9 m.
- **Sin evidencia en las fotos:** fachadas exteriores, plantas interiores, azoteas, muro perimetral, portón y barrio.
  Son ilustrativos.
- **Dos cámaras lógicas**, una por zona: desde un solo punto no se ven bien ambas.
- **B-03 en la demo** aparece con hora de llegada desconocida para mostrar ese caso.

## Problemas encontrados y resueltos

| Problema | Solución |
| --- | --- |
| Dos espacios de la Zona B eran inalcanzables de frente | El planificador compara entrar en reversa, como el vehículo B-01 de la foto |
| La primera carga congelaba la página más de 5 s | Compilación de shaders en paralelo, con la interfaz ya visible |
| La cámara simulada alteraba las sombras del mapa | Buffer propio, sin recalcular sombras |
| La grabación en tiempo real daba 13 FPS | Exportación cuadro a cuadro con reloj propio |
| Importar una calibración antes de terminar la carga la descartaba | La importación tiene prioridad |
| La calidad gráfica caía a «baja» sin motivo y no se recuperaba | Control propio que distingue reposo de lentitud |
| La tarjeta de detalle medía su tamaño en cada cuadro | Se mide solo cuando cambia |
| Un tercio de los triángulos eran árboles del fondo | Copas más simples y una sola geometría |
| `dev-all.ps1` lo apagaba todo si la página ya estaba abierta | Revisa los puertos antes y reutiliza la página |

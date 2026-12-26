# NachOS Smart Parking

Gestión de estacionamientos con visión artificial y un gemelo digital 3D. Funciona en tu equipo: el video no sale de
él ni se guarda.

Tiene dos modos con la misma interfaz:

- **Demo**: datos simulados, siempre rotulados. No necesita cámara, base de datos ni GPU.
- **En vivo**: una cámara, un video o una foto se analizan en local y el mapa 3D refleja lo detectado.

## Iniciar la demo

Necesitas Node 22.12 o posterior y pnpm.

```powershell
pnpm install
pnpm dev
```

Abre <http://127.0.0.1:5173>. Chrome o Edge con aceleración gráfica dan el mejor resultado.

## Iniciar el sistema completo

Necesitas además Python 3.12. La GPU NVIDIA es opcional: sin ella, el análisis usa la CPU.

```powershell
.\infrastructure\setup.ps1
```

```powershell
.\infrastructure\dev-all.ps1
```

`setup.ps1` se ejecuta una sola vez: crea los entornos, instala dependencias y descarga el modelo (unos 3 GB con GPU).
Si PowerShell bloquea los scripts, antepone `powershell -ExecutionPolicy Bypass -File`.

| Quiero iniciar | Comando |
| --- | --- |
| Solo la demo | `pnpm dev` |
| Interfaz y API, sin visión | `.\infrastructure\dev-all.ps1 -NoVision` |
| Todo | `.\infrastructure\dev-all.ps1` |
| Todo, con PostgreSQL en Docker | `.\infrastructure\dev-all.ps1 -Database` |

Sin configurar nada, la API guarda en SQLite. Para PostgreSQL, copia `.env.example` como `.env` y activa `DATABASE_URL`.

## Conectar una webcam

1. Inicia todo y cambia a **En vivo** en la esquina superior derecha.
2. Abre **Cámaras**, elige la webcam e inicia la captura.
3. Pulsa **Calibrar espacios** y marca cada espacio en la imagen. Guía: [docs/CALIBRACION.md](docs/CALIBRACION.md).

> La captura desde una webcam física está programada pero **sin validar** con hardware. Lo comprobado son fotos y video.

## Grabar para redes

Abre **Studio Mode** desde el panel de demostración, o directamente con `/?studio=9:16`.

- Formatos 16:9, 9:16, 4:5 y 1:1. La cámara recompone cada formato; no recorta.
- **Grabar 3D** exporta la demo de 30 segundos en MP4 a 60 FPS exactos. No incluye la imagen de la cámara.
- `H` oculta los controles, `Espacio` reproduce o pausa y `Esc` sale.
- La vista de comparación muestra la cámara junto al modelo 3D. La imagen real sale difuminada, pero ese difuminado
  puede fallar: revisa el material antes de publicarlo.

## Pruebas

| Comando | Qué comprueba |
| --- | --- |
| `pnpm test` | Lógica: maniobras sin choques, estadísticas, polígonos, oclusión |
| `pnpm typecheck` | Tipos |
| `pnpm e2e` | 12 flujos reales en Chrome (con la app iniciada) |
| `pnpm visual` | Capturas de todas las pantallas en `.artifacts/visual` |
| `.\.venv\Scripts\python -m pytest` en `apps/api` o `services/vision` | API y visión |

## Documentación

- [Estado del proyecto: qué está hecho, probado y pendiente](docs/REPORTE.md)
- [Arquitectura](docs/ARQUITECTURA.md)
- [Modificar el residencial](docs/EDITAR_RESIDENCIAL.md)
- [Calibrar una cámara](docs/CALIBRACION.md)
- [Servicio de visión y sus límites](docs/VISION.md)
- [Contrato entre servicios](docs/API_CONTRACT.md)
- [Licencias de terceros](docs/LICENCIAS.md)
- [Registro de progreso](docs/PROGRESS.md)

## Privacidad

Las fotografías reales, las calibraciones hechas sobre ellas y los videos de prueba viven en `private/` y
`services/vision/data/`, excluidos de Git. No los subas a un repositorio público. El producto no reconoce rostros,
personas ni matrículas.

# Licencias de terceros

El proyecto **no incluye modelos 3D, texturas, HDRI ni imágenes de terceros**. Edificios, vehículos, plantas, texturas
e iluminación se generan por código. Los vehículos son genéricos y no llevan marcas ni matrículas.

## Interfaz

| Componente | Licencia |
| --- | --- |
| React, React DOM, react-is | MIT |
| Three.js, React Three Fiber, Drei, React Postprocessing | MIT |
| postprocessing | Zlib |
| N8AO | CC0-1.0 |
| Zustand, Motion, TanStack Query, Recharts, Tailwind CSS | MIT |
| Lucide | ISC |
| Mediabunny | MPL-2.0 |
| Tipografía Geist (incluida en la aplicación) | OFL-1.1 |
| Vite, Vitest | MIT |
| TypeScript, Playwright | Apache-2.0 |

MPL-2.0 permite el uso comercial cerrado. Solo obliga a publicar los cambios hechos **a los archivos de Mediabunny**;
aquí se usa sin modificar.

## Python

| Componente | Licencia |
| --- | --- |
| YOLOX, código y pesos | Apache-2.0 |
| FastAPI, Pydantic, SQLAlchemy, Alembic, ONNX Runtime | MIT |
| OpenCV | Apache-2.0. El paquete incluye FFmpeg, LGPL-2.1 |
| NumPy, SciPy, Uvicorn, Starlette, HTTPX, websockets | BSD-3-Clause |
| psycopg 3 | LGPL-3.0 |
| certifi | MPL-2.0 |
| python-multipart, tzdata | Apache-2.0 |
| CUDA y cuDNN (solo con GPU) | Propietaria de NVIDIA |
| PostgreSQL | PostgreSQL License |

## Antes de distribuir comercialmente

Esto es un inventario, no asesoría legal. Conviene que alguien cualificado revise:

- **CUDA y cuDNN**: sus condiciones de redistribución. Se evita el asunto si cada cliente las instala por su cuenta.
- **YOLOX y COCO**: los pesos son Apache-2.0, pero se entrenaron con COCO, cuyas anotaciones son CC BY 4.0 y cuyas
  imágenes conservan las condiciones de Flickr.
- **LGPL** (psycopg y FFmpeg): permite uso comercial si el usuario puede sustituir la biblioteca, como ocurre al
  instalarla con pip.
- **Ultralytics YOLO** se descartó por ser AGPL-3.0. No lo añadas sin una licencia comercial.

Las licencias de la interfaz proceden de los metadatos de cada paquete. Las de FFmpeg, COCO y PostgreSQL, del
conocimiento general de esos proyectos.

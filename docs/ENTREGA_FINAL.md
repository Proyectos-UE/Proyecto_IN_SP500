# Entrega final

## 1. Resultado entregado

El proyecto ofrece un explorador web del S&P 500 respaldado por una API REST en FastAPI. Permite buscar y filtrar empresas, consultar fundamentales y precios históricos, comparar series, marcar favoritos y exportar el histórico visible. La obtención de datos está desacoplada de la API y publica versiones validadas de manera atómica.

La entrega incluye:

- API, interfaz web, ingesta y persistencia de eventos.
- 88 pruebas automatizadas independientes del dataset real.
- Configuración reproducible local y mediante Docker.
- Integración continua en GitHub Actions.
- Documentación de arquitectura, contrato de datos, decisiones, flujo Git, uso de IA y propuesta de despliegue en AWS.

## 2. Requisitos cubiertos

| Área | Evidencia |
|---|---|
| Proyecto íntegro y lógico | `api/`, `frontend/`, `ingesta/`, `scripts/` y `tests/` |
| Documentación de desarrollo | `README.md` y carpeta `docs/` |
| Decisiones técnicas | [DECISIONES.md](DECISIONES.md) |
| Uso de IA | [USO_IA.md](USO_IA.md) |
| Diagramas del sistema | [ARQUITECTURA.md](ARQUITECTURA.md) |
| Diagrama de despliegue AWS | [DESPLIEGUE_AWS.md](DESPLIEGUE_AWS.md) |
| Flujo Git | [FLUJO_GIT.md](FLUJO_GIT.md), ramas, commits y PR del repositorio |
| Calidad | `tests/`, `pytest.ini` y `.github/workflows/ci.yml` |
| Configuración sin secretos | `.env.example`; el `.env` real se entrega fuera de Git |
| Datos y procedencia | [CONTRATO_DATOS.md](CONTRATO_DATOS.md) y manifiestos de ingesta |

## 3. Ejecución evaluada

```bash
git clone https://github.com/Proyectos-UE/Proyecto_IN_SP500.git
cd Proyecto_IN_SP500
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
cp .env.example .env
# Sustituir WEBHOOK_SECRET en .env
python -m pytest -q
python -m uvicorn api.app:app --reload
```

Abrir `http://127.0.0.1:8000`. Swagger está en `http://127.0.0.1:8000/docs`.

Alternativa con contenedor:

```bash
cp .env.example .env
# Sustituir WEBHOOK_SECRET en .env y colocar los datos en data/
docker compose up --build
```

## 4. Archivos que se entregan fuera de GitHub

El enunciado indica subir únicamente lo que Git no debe contener:

1. `.env` con una clave propia y no reutilizada.
2. Los datos, solo si el tamaño y las condiciones de uso lo permiten.

El `.env` no se versiona. El dataset completo tampoco se versiona por tamaño y por las condiciones de la fuente. Si no es viable adjuntarlo, puede generarse con `python -m ingesta.sp500_yahoo`. También puede generarse una muestra trazable con `python -m ingesta.sp500_yahoo muestra` después de completar una ingesta.

## 5. Comprobación antes de entregar

- [ ] La PR de esta entrega está revisada y fusionada en `main`.
- [ ] GitHub Actions termina en verde, incluida la construcción de la imagen Docker.
- [ ] `python -m pytest -q` devuelve 88 pruebas superadas.
- [ ] El `.env` entregado contiene `WEBHOOK_SECRET` y no está en Git.
- [ ] `data/current.json` apunta a una versión presente en `data/published/`, o se adjuntan los dos CSV en `data/` para compatibilidad.
- [ ] La portada, `/health`, `/docs` y una consulta de precios funcionan.
- [ ] No hay claves, bases SQLite, entornos virtuales ni datasets completos en el historial nuevo.
- [ ] Los miembros del equipo han revisado el registro de IA y añadido cualquier uso anterior que no sea verificable desde Git.

## 6. Estado conocido

La versión académica es funcional y está cubierta por pruebas. No se presenta como un sistema financiero de producción: los datos no son cotizaciones en tiempo real, la fuente es externa y el almacenamiento local limita el escalado horizontal. La evolución necesaria para producción se describe de forma explícita en el documento de AWS.

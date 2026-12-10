# Explorador S&P 500 — interfaz mejorada

Interfaz web sin frameworks y sin dependencias frontend. Conserva las rutas existentes de FastAPI (`/health`, `/v1/sectors`, `/v1/companies` y `/v1/companies/{ticker}/prices`) y envía la cabecera `x-origen: web`.

## Contenido

- `frontend/index.html`: estructura de la página, controles y tablas.
- `frontend/styles.css`: diseño responsive, estados skeleton, contraste, resaltado de fila, scroll y cabeceras fijas.
- `frontend/app.js`: consultas a la API, filtros, ordenación, favoritos, rangos de fecha, SVG del gráfico, comparación y exportación CSV.

## Integración

Copia `frontend/` a la raíz del repositorio. En `api/app.py`, añade:

```python
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
```

Define junto a `DATA`:

```python
FRONTEND = Path(__file__).resolve().parent.parent / "frontend"
```

Inmediatamente después de crear `app = FastAPI(...)` dentro de `create_app`, monta los archivos y sirve `index.html`:

```python
    app.mount("/static", StaticFiles(directory=str(FRONTEND)), name="static")

    @app.get("/", include_in_schema=False)
    def interfaz():
        return FileResponse(FRONTEND / "index.html")
```

Arranca como indica el repositorio (`python -m uvicorn api.app:app --reload`) con `WEBHOOK_SECRET` configurado. Abre `http://127.0.0.1:8000/`. La interfaz debe servirse desde FastAPI para que las rutas relativas de la API funcionen. No expongas `WEBHOOK_SECRET` en el navegador.

## Mejoras incluidas

1. Contenedor hasta 1440 px, márgenes laterales reducidos y textos secundarios más oscuros.
2. Traducción visible de sectores; el `value` original en inglés se mantiene para el filtro de la API.
3. Esqueletos animados al cargar/cambiar de empresa.
4. Fila seleccionada resaltada.
5. Tabla con cierre, variación, sparkline y favorito persistido en `localStorage`.
6. Encabezados ordenables; los favoritos permanecen al principio.
7. KPIs con contexto, cambio absoluto y tarjeta/color del gráfico dependientes del resultado.
8. Comparación de otra empresa sobre las fechas comunes, normalizando ambas series respecto a su primer cierre.
9. Rangos rápidos 1S, 1M, 3M, 6M, YTD, 1A y Máx, además de 30 sesiones.
10. Gráfico SVG con área degradada, precio inicial, máximos y mínimos, volumen y tooltip de sesión con fecha, cierre, cambio diario y volumen.
11. Tabla histórica con números alineados a la derecha, cabecera fija y scroll interno.
12. Exportación del periodo visible a CSV.

## Decisiones sobre los datos

El endpoint de listado devuelve `current_price`, pero no el histórico por empresa. Por eso se usa como cierre de referencia si existe. La variación y el sparkline de la empresa seleccionada se calculan con su serie histórica. Las demás filas muestran guion en esos dos campos y en su sparkline: no se lanzan cientos de llamadas al histórico durante la carga inicial. El valor puede ser nulo según los fundamentales.

El endpoint de precios devuelve hasta 5.000 puntos y no proporciona un endpoint para consultar los extremos de calendario; «Máx» solicita ese máximo permitido. Una serie que exceda 5.000 observaciones queda truncada al límite de la API. El botón «Actualizar datos» vuelve a consultar la API; no inicia la ingesta.

La comparación se reescala frente al primer cierre de cada serie y solo se dibuja cuando las fechas coinciden. El tooltip interactivo describe la serie principal. El CSV contiene fecha, ticker, cierre, variación diaria y volumen; no añade la serie comparada. Cierre y volumen siguen las unidades/datos de origen, no son precios en tiempo real.

No se añade ninguna librería o dependencia nueva. Los cambios de backend se limitan a servir la carpeta estática y la página raíz.

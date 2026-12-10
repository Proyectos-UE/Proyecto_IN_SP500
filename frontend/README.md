# Interfaz sencilla del proyecto S&P 500

HTML, CSS y JavaScript sin frameworks ni dependencias externas. Hecha para poder
explicar el código en clase: consultas con `fetch`, funciones, arrays y eventos.

## Qué incluye

- Búsqueda por nombre o símbolo sobre todas las empresas, filtro por sector y
  paginación de 10 filas. La descarga del catálogo usa lotes de 100, como exige la API.
- Ficha de empresa con capitalización, PER y fecha de descarga.
- Últimas 30 sesiones o un rango de fechas, gráfico SVG y tabla de precios.
- Variación porcentual entre el primer y último cierre devueltos; no es una
  variación diaria ni una rentabilidad anualizada. Con una sola sesión se muestra «—».
- Estado de la API y versión publicada. «Actualizar datos» consulta de nuevo la API;
  no lanza una descarga a Yahoo. Al actualizar se restablece el periodo a 30 sesiones.
- Mensajes de carga, error y ausencia de datos; diseño adaptable a móvil.

`frontend/index.html` contiene la estructura; `styles.css`, el diseño;
`app.js`, las consultas y la actualización de la pantalla. Las consultas incluyen
`x-origen: web`. No hay claves ni llamadas al webhook en el navegador.

## Cambios revisados en GitHub

Base: rama `test`, commit `868bea78cd8305bea3c69754d4c326fa46a766f2`,
PR #12 «Ingesta validada con publicación por versiones y muestra de procedencia».

La descarga trabaja en `data/staging/`. Se validan precios y fundamentales;
la publicación exige descarga completa y cobertura mínima del 95 % en ambos.
Cada publicación guarda CSV, rechazos y manifiesto en `data/published/<version>/`.
Se actualiza `data/current.json` al final y se conservan las dos últimas versiones.
Hay historial de ingestas y un comando para exportar una muestra.

La API detecta cambios del puntero en las consultas y en `/health`, que ahora
devuelve `data_version`. Si no hay puntero, admite los CSV antiguos de `data/`.
El README del repositorio aún contiene afirmaciones antiguas sobre la falta de
validación y la necesidad de reiniciar: este frontend sigue el código actual.

## Integración (unos minutos)

### 1. Actualizar tu rama

Desde la raíz del repositorio y estando en tu rama `feature/interfaz`:

```bash
git status
git fetch origin
git merge origin/test
```

Si tienes cambios propios, guárdalos antes de integrar. Este ZIP no modifica tu
repositorio automáticamente. Copia su carpeta `frontend/` a la raíz del proyecto.
Si ya existe, conserva una copia de tu trabajo antes de sustituir los tres archivos.

### 2. Servir la interfaz con FastAPI

En `api/app.py`, añade estos imports junto a los demás:

```python
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
```

Debajo de la constante `DATA`, añade:

```python
FRONTEND = Path(__file__).resolve().parent.parent / "frontend"
```

Dentro de `create_app()`, justo después de `app = FastAPI(...)`, añade el siguiente
bloque con cuatro espacios de indentación. No crees una segunda aplicación:

```python
    app.mount("/static", StaticFiles(directory=str(FRONTEND)), name="static")

    @app.get("/", include_in_schema=False)
    def interfaz():
        return FileResponse(FRONTEND / "index.html")
```

No montes toda la raíz del proyecto como carpeta estática. Solo `frontend/`.

### 3. Preparar el entorno y arrancar

Si ya tienes un entorno del proyecto, actívalo y actualiza las dependencias.
Para crear uno desde cero (macOS/Linux):

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
```

Configura `WEBHOOK_SECRET` en el `.env` del proyecto si aún no existe. Puedes generar
su valor con `python -c "import secrets; print(secrets.token_urlsafe(32))"`.
No incluyas esa clave en HTML, JavaScript o Git.

Con los datos ya disponibles:

```bash
python -m uvicorn api.app:app --reload
```

Abre **http://127.0.0.1:8000/**. No abras el HTML con doble clic ni con Live Server:
la página utiliza `/static/` y `/v1/` del mismo servidor FastAPI.

Si falta el dataset, ejecuta `python -m ingesta.sp500_yahoo` (puede tardar bastante).
Para desarrollar sin descargar, también puedes copiar los dos CSV del checkpoint
a `data/` y arrancar la API: funciona si no existe `current.json`. En ese caso se
muestra «CSV sin versionar». Modificar esos CSV antiguos requiere reiniciar;
las publicaciones nuevas mediante `current.json` sí se recargan automáticamente.

## Prueba manual

1. Comprueba el estado conectado y la versión; busca «Apple» y selecciona AAPL.
2. Prueba otro sector, limpia la búsqueda y cambia de página.
3. Selecciona una empresa; revisa gráfico, tabla y fecha de la ficha.
4. Aplica un rango con datos, otro sin datos y otro con fechas invertidas.
5. Prueba «Últimas 30 sesiones» y «Actualizar datos».
6. Detén la API y actualiza: debe aparecer un error, nunca datos inventados.
7. Abre la página con un ancho de móvil y comprueba los controles.

El backend revisado pasa sus **90 pruebas** en un entorno aislado con las
dependencias del proyecto. Puedes repetirlas con `python -m pytest -q`.
La interfaz se ha probado en Chrome con la API de esa versión y los CSV locales
pasados por la publicación validada: búsqueda, selección, filtros, paginación,
rango de fechas, rango invertido, periodo vacío y vista estrecha.

## Límites de esta primera versión

No incluye comparaciones entre empresas, rankings, autenticación ni despliegue.
Los datos no son en tiempo real. El cierre y la variación corresponden al periodo
devuelto; la ficha tiene su propia fecha de descarga. En rangos largos se solicitan
hasta 5.000 sesiones. El gráfico adapta su escala vertical al periodo: consulta
las etiquetas o la tabla para comparar valores. Se utilizan USD para las acciones.

El catálogo se carga completo para simplificar la búsqueda (unas seis peticiones
para 503 símbolos). La API puede cambiar de versión entre consultas; esta interfaz
no bloquea una instantánea común ni consulta los manifiestos de validación porque
no existe un endpoint público para ello. La versión mostrada es la de `/health`
al pulsar Actualizar, no una garantía de que todas las respuestas sean de esa versión.

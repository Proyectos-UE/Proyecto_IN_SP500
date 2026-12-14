# Proyecto IN SP500

API REST construida con **FastAPI** que sirve datos de las empresas del **S&P 500**: información de cada empresa, sectores y precios diarios históricos. Los datos se obtienen de Yahoo Finance mediante un proceso de ingesta separado de la API. Además, la API incluye un **webhook** firmado con HMAC que guarda los eventos recibidos en una base de datos SQLite sin duplicarlos.

## Índice

1. [Estructura del proyecto](#estructura-del-proyecto)
2. [Instalación](#instalación)
3. [Configuración](#configuración)
4. [Obtención de datos](#obtención-de-datos)
5. [Arrancar la API](#arrancar-la-api)
6. [Endpoints](#endpoints)
7. [Ejemplos de peticiones](#ejemplos-de-peticiones)
8. [Webhook y verificación de firma](#webhook-y-verificación-de-firma)
9. [Guardado de eventos](#guardado-de-eventos)
10. [Tests](#tests)
11. [Limitaciones conocidas](#limitaciones-conocidas)

---

## Estructura del proyecto

```
Proyecto_IN_SP500/
├── api/                    ← la API (lo que arranca uvicorn)
│   ├── app.py              # endpoints, webhook y validaciones
│   ├── models.py           # modelos Pydantic de entrada y salida
│   ├── datos.py            # carga en memoria de los CSV
│   └── inbox.py            # base de datos SQLite de eventos
├── frontend/               ← interfaz web pública
│   ├── app.js              # backend de la interfaz
│   ├── index.html          # frontend de la interfaz
│   └── styles.css          # estilos de la interfaz
├── ingesta/                ← obtención de los datos
│   └── sp500_yahoo.py      # descarga desde Yahoo Finance
├── scripts/                ← utilidades que se ejecutan a mano
│   └── ver_eventos.py      # muestra los eventos guardados
├── tests/                  ← pruebas automáticas (pytest)
├── data/                   ← datos generados (no se suben a Git)
├── .env.example            # plantilla de configuración
├── requirements.txt
└── pytest.ini
```

La API y la ingesta están separadas: la API **nunca llama a Yahoo**, solo lee los CSV que deja la ingesta. Así, un fallo o una lentitud de la fuente externa no afecta a las consultas.

## Instalación

Requisitos: **Python 3.10 o superior**.

```bash
python3 -m venv .venv
source .venv/bin/activate          # macOS / Linux
# .venv\Scripts\activate           # Windows
python3 -m pip install -r requirements.txt
python3 -m pip install lxml        # necesario para leer la lista de empresas de Wikipedia
```

## Configuración

La API necesita la variable `WEBHOOK_SECRET`, que es la clave con la que se firman las peticiones al webhook. **Si no está definida, la API no arranca.**

1. Crea un archivo `.env` en la raíz del proyecto, al mismo nivel que `requirements.txt`.
2. Escribe en él una sola línea, sin espacios alrededor del `=` ni comillas:

   ```
   WEBHOOK_SECRET=tu_clave
   ```

   Puedes generar una clave segura con:

   ```bash
   python3 -c "import secrets; print(secrets.token_urlsafe(32))" 
   ```

`.env` está en `.gitignore`, así que **nunca se sube al repositorio**. Si una clave llega a publicarse, hay que cambiarla por otra nueva.

## Obtención de datos

Los datos se descargan de **Yahoo Finance** con la librería `yfinance`. La lista de empresas del índice se obtiene de Wikipedia (*List of S&P 500 companies*). Ejecuta desde la raíz del proyecto:

```bash
mkdir -p data
python3 -m ingesta.sp500_yahoo                 # precios + fundamentales
python3 -m ingesta.sp500_yahoo precios         # solo precios
python3 -m ingesta.sp500_yahoo fundamentales   # solo datos de empresa
```

El resultado son dos archivos:

| Archivo | Contenido |
|---|---|
| `data/sp500_precios.csv` | Precios diarios (apertura, máximo, mínimo, cierre y volumen) de cada empresa desde 2015 |
| `data/sp500_fundamentales.csv` | Datos de cada empresa: nombre, sector, industria, capitalización, PER, dividendo… |

- **La primera ejecución tarda más de 1 h 30 min.** Yahoo limita el número de peticiones, así que la descarga se hace por lotes y con pausas. El progreso se guarda por lotes para no perderlo si algo falla.
- **Las ejecuciones siguientes tardan unos minutos**, porque continúan desde la última fecha descargada.
- **Si Yahoo bloquea las peticiones**, el script guarda lo que lleva y se detiene. Al volver a ejecutarlo, continúa donde se quedó.

La API carga los CSV **al arrancar**. Si se actualizan los datos, hay que reiniciar la API para que los vea.

## Arrancar la API

Desde la raíz del proyecto:

```bash
python3 -m uvicorn api.app:app --reload
```

| URL | Para qué sirve |
|---|---|
| http://127.0.0.1:8000/docs | Documentación interactiva (Swagger UI) para probar los endpoints |
| http://127.0.0.1:8000/redoc | Documentación en formato ReDoc |
| http://127.0.0.1:8000/openapi.json | Especificación OpenAPI |
| http://127.0.0.1:8000/health | Estado del servicio y si los datos están cargados |

`--reload` es solo para desarrollo, porque reinicia la API cada vez que cambias el código.

## Endpoints

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/health` | Estado del servicio (`data_loaded` indica si hay datos) |
| GET | `/v1/companies` | Lista de empresas, con filtro por `sector` y paginación (`limit` de 1 a 100, `offset` ≥ 0) |
| GET | `/v1/companies/{ticker}` | Datos de una empresa, por ejemplo `AAPL` o `BRK-B` |
| GET | `/v1/companies/{ticker}/prices` | Precios diarios, con `start` y `end` (AAAA-MM-DD) opcionales y `limit` de 1 a 5000 |
| GET | `/v1/sectors` | Sectores y número de empresas en cada uno |
| POST | `/verificacion` | Webhook: recibe eventos firmados y los guarda |

**Origen de las consultas públicas.** Los GET de empresas, sectores y precios no requieren `x-origen`. El servidor asigna automáticamente el origen `peticion-publica` al registrar cada llamada, e ignora cualquier cabecera `x-origen` que envíe el visitante. Esto evita que el cliente elija el valor que queda registrado y poder dar permiso solo a las peticiones con clave establecida por el servidor.

**Detalles del contrato:**

- El ticker se acepta en mayúsculas o minúsculas (`aapl` = `AAPL`).
- El filtro `sector` usa el nombre exacto en inglés de Yahoo (`Technology`, `Healthcare`…). La lista completa está en `/v1/sectors`.
- Un filtro sin coincidencias devuelve **200 con una lista vacía**. Una empresa que no existe devuelve **404**.
- Los datos que Yahoo no tiene se devuelven como `null`, nunca como `0`.
- En `/prices`, si hay más días que `limit`, se devuelven los más recientes. Los días sin precio de cierre se descartan.

### Códigos de respuesta

| Código | Cuándo |
|---|---|
| 200 / 202 | Operación correcta (202 en el webhook: evento aceptado y guardado) |
| 403 | Firma del webhook ausente o incorrecta |
| 404 | La empresa no existe |
| 409 | Se ha reutilizado un `event_id` con un contenido distinto |
| 413 | El cuerpo de la petición supera los 64 KB |
| 422 | Parámetros inválidos, inválida cabecera de `x-origen` del webhook, `start` es posterior a `end` o el esquema del evento no es válido |
| 503 | No hay datos cargados (falta ejecutar la ingesta) o no se pudo guardar el evento |

## Ejemplos de peticiones

### Casos correctos

```bash
curl "http://127.0.0.1:8000/v1/companies?limit=5"                                    # 200
curl "http://127.0.0.1:8000/v1/companies?sector=Technology&limit=5"                  # 200
curl http://127.0.0.1:8000/v1/companies/AAPL                                         # 200
curl "http://127.0.0.1:8000/v1/companies/AAPL/prices?start=2025-01-01&end=2025-01-31" # 200
curl http://127.0.0.1:8000/v1/sectors                                                # 200
curl "http://127.0.0.1:8000/v1/companies?sector=NoExiste"                            # 200, lista vacía
```

### Casos inválidos

```bash
curl http://127.0.0.1:8000/v1/companies/ZZZZ                                          # 404 empresa inexistente
curl 'http://127.0.0.1:8000/v1/companies/AA$PL'                                       # 422 ticker mal formado
curl "http://127.0.0.1:8000/v1/companies?limit=0"                                     # 422 fuera de rango
curl "http://127.0.0.1:8000/v1/companies/AAPL/prices?start=hola"                      # 422 fecha inválida
curl "http://127.0.0.1:8000/v1/companies/AAPL/prices?start=2025-05-01&end=2025-01-01" # 422 rango invertido
curl http://127.0.0.1:8000/v1/sectors                                                                       # 200; el servidor registra peticion-publica
```

### Acceso no autorizado (webhook)

```bash
# Sin firma -> 403
curl -X POST http://127.0.0.1:8000/verificacion \
  -H "Content-Type: application/json" -H "x-origen: mi-mac" \
  -d '{"event_id": "evt-001", "event_type": "verification.simple"}'

# Firma falsa -> 403
curl -X POST http://127.0.0.1:8000/verificacion \
  -H "Content-Type: application/json" -H "x-origen: mi-mac" -H "x-signature: sha256=falsa" \
  -d '{"event_id": "evt-001", "event_type": "verification.simple"}'
```

Para el caso correcto (202), consulta el apartado siguiente.

## Webhook y verificación de firma

`POST /verificacion` solo acepta eventos firmados con la clave `WEBHOOK_SECRET`. Las comprobaciones se hacen en este orden:

1. **Tamaño:** el cuerpo no puede superar los 64 KB. Si los supera, responde **413**.
2. **Firma:** la cabecera `x-signature` debe ser `sha256=` seguido del HMAC-SHA256 del cuerpo, calculado con `WEBHOOK_SECRET`. Si falta o no coincide, responde **403**. La firma se calcula sobre los bytes exactos del cuerpo, así que cualquier cambio, aunque sea un espacio, la invalida.
3. **Origen:** la cabecera `x-origen` de /verificacion es obligatoria, de 1 a 100 caracteres. Si no se cumple, responde **422**. Este valor es obligatorio y funciona como clave solo para los emisores establecidos por el servidor; solo verifica un x-origen con formato valido ya que que de momento no hay scrips que lo requieran.
4. **Esquema:** el cuerpo debe cumplir el modelo `ValidacionBase` de `api/models.py`, sin campos extra:

   ```json
   {"event_id": "evt-001", "event_type": "verification.simple"}
   ```

   Si no lo cumple, responde **422**.

Si todo es correcto, guarda el evento y responde **202**.

### Enviar un evento firmado con Python

```python
import hashlib, hmac, json, os
import requests
from dotenv import load_dotenv

load_dotenv()
secret = os.environ["WEBHOOK_SECRET"].encode()
body = json.dumps({"event_id": "evt-001", "event_type": "verification.simple"}).encode()
firma = "sha256=" + hmac.new(secret, body, hashlib.sha256).hexdigest()

r = requests.post(
    "http://127.0.0.1:8000/verificacion",
    data=body,  # data y no json=, para enviar exactamente los bytes firmados
    headers={"Content-Type": "application/json", "x-signature": firma, "x-origen": "mi-mac"},
    timeout=10,
)
print(r.status_code, r.json())
```

### Enviar un evento firmado con Postman

En la pestaña **Scripts → Pre-request**:

```javascript
const secret = "TU_WEBHOOK_SECRET";            // la misma clave que en .env
const body = pm.request.body.toString();
const hash = CryptoJS.HmacSHA256(body, secret).toString(CryptoJS.enc.Hex);
pm.variables.set("computed_signature", "sha256=" + hash);
```

Después, en **Headers**, añade `x-signature` con el valor `{{computed_signature}}` y `x-origen` con el nombre de tu dispositivo.

## Guardado de eventos

Los eventos aceptados se guardan en una base **SQLite** (`data/inbox.db`), que se crea sola si no existe. El evento se guarda **antes** de responder 202: si no se puede guardar, la respuesta es 503 y el emisor puede volver a intentarlo.

- **Clave del evento:** `origen` (la cabecera `x-origen`) más `event_id`. El mismo `event_id` enviado desde otro dispositivo es un evento distinto.
- **Reenvío idéntico:** se detecta comparando el hash del contenido. Responde 202 con `"status": "duplicado"` y **no se guarda dos veces**.
- **Mismo `event_id` con otro contenido:** responde **409** y no se guarda.
- **Peticiones rechazadas:** por firma, tamaño o esquema. No se guardan.
- **Llamadas a los GET:** cada consulta se registra con su origen, un identificador generado y el método y la ruta (por ejemplo `GET /v1/companies`).

Para ver los eventos guardados:

```bash
python3 scripts/ver_eventos.py        # los últimos 20
python3 scripts/ver_eventos.py 50     # los últimos 50
```

## Autenticación y autorización

Los endpoints de datos (`/v1/...`) y `/health` son públicos: son datos de mercado
públicos y los usa el frontend desde el navegador, donde una clave quedaría expuesta.

Los endpoints de administración exigen una API key en la cabecera `X-API-Key`.
Cada clave tiene un rol:

| Endpoint | lector | admin |
|---|---|---|
| `GET /admin/eventos` | ✅ | ✅ |
| `GET /admin/ingestas` | ✅ | ✅ |
| `POST /admin/recargar` | ❌ 403 | ✅ |

- Sin clave o con una clave incorrecta → **401** (cabecera `WWW-Authenticate: ApiKey`).
- Clave válida sin permiso para la operación → **403**.
- Las claves se definen en `.env` (`API_KEY_LECTOR`, `API_KEY_ADMIN`), que no se sube a Git.
  Para generar una: `python3 -c "import secrets; print(secrets.token_urlsafe(32))"`.
- Se comparan con `secrets.compare_digest` (tiempo constante).
- Si no hay claves configuradas, nadie puede acceder a `/admin` (falla de forma segura).

En `/docs`, usa el botón **Authorize** para introducir la clave.

## Tests

```bash
python3 -m pytest -v
```

Los tests **no necesitan la API arrancada ni los CSV reales**: crean datos de ejemplo en una carpeta temporal y usan una clave de prueba propia. Cubren:

- **Casos correctos:** listado, filtros, paginación, detalle, precios por rango, sectores y valores vacíos como `null`.
- **Casos inválidos:** parámetros fuera de rango, ticker mal formado, fechas inválidas, empresa inexistente (404), falta de `x-origen` en el /verificacion (422) y ausencia de datos (503).
- **Origen de las consultas:** los GET no requieren cabecera y siempre registran `peticion-publica`, incluso si el cliente intenta enviar otro valor.
- **Acceso no autorizado al webhook:** sin firma, firma con otra clave y cuerpo modificado después de firmar (403), además de esquema inválido (422) y tamaño excesivo (413).
- **Bandeja de eventos:** guardado, duplicados, conflicto de contenido (409), eventos de distintos orígenes y persistencia al reabrir la base.

## Limitaciones conocidas

- **Datos en memoria:** la API carga los CSV al arrancar y necesita reiniciarse para ver datos nuevos. Cada proceso tiene su propia copia.
- **Ingesta sin validación de esquema:** los datos de Yahoo se guardan tal como llegan. Si la descarga se interrumpe, se conserva lo descargado hasta ese momento.
- **Uso de los datos:** Yahoo Finance permite su uso personal. Por eso el dataset completo no se incluye en el repositorio (`data/` está en `.gitignore`).
- **Sin autenticación en las consultas:** los GET son públicos y el servidor registra su origen fijo como `peticion-publica`. No se identifica individualmente a los visitantes. El webhook sí exige firma HMAC y una cabecera `x-origen` declarada por el emisor.
- **Una sola instancia:** la base de eventos es un archivo SQLite local y no está pensada para varias instancias en paralelo.

## Simulador de cartera de inversión

El proyecto incorpora un simulador de inversión histórica que
permite analizar el comportamiento de una cartera formada por
empresas pertenecientes al S&P 500.

La simulación utiliza una estrategia Buy and Hold, adquiriendo
las posiciones al inicio del periodo y manteniéndolas hasta
la fecha final.

### Funcionalidades

- Selección de múltiples empresas.
- Configuración del capital inicial.
- Asignación personalizada de pesos.
- Distribución equitativa automática.
- Selección del intervalo temporal.
- Cálculo de rentabilidad y riesgo.
- Visualización interactiva de resultados.
- Exportación de resultados en CSV.

### Endpoint

POST /v1/portfolio/simulate

Ejemplo de solicitud:

```json
{
  "capital": 10000,
  "pesos": {
    "AAPL": 50,
    "MSFT": 50
  },
  "fecha_inicio": "2026-11-25",
  "fecha_fin": "2026-12-09"
}
```

### Indicadores financieros

| Indicador | Descripción |
|---|---|
| Capital final | Valor de la cartera al finalizar el periodo |
| Beneficio | Diferencia entre capital final e inicial |
| Rentabilidad | Variación porcentual del patrimonio |
| Volatilidad anualizada | Desviación típica de los rendimientos diarios multiplicada por la raíz cuadrada de 252 |
| Maximum Drawdown | Mayor caída porcentual desde un máximo anterior |

### Consideraciones metodológicas

- Se utilizan precios de cierre ajustados.
- Se permite la adquisición de acciones fraccionadas.
- Los pesos deben sumar el 100 %.
- Se utilizan exclusivamente sesiones comunes a todas las empresas.
- Se requieren al menos dos sesiones comunes.
- Se excluyen comisiones, impuestos y costes de transacción.
- La cartera mantiene las posiciones iniciales sin rebalanceo.
- La simulación se basa en datos históricos.

### Acceso a la interfaz

http://127.0.0.1:8000/static/cartera.html

### Pruebas automatizadas

El simulador dispone de 13 pruebas automatizadas que verifican
los cálculos financieros, la validación de parámetros y el
comportamiento del endpoint ante solicitudes incorrectas.

Para ejecutarlas:

```bash
python -m pytest tests/test_cartera.py -v
```
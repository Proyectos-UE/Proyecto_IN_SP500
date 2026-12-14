import hashlib
import hmac
import os
import sqlite3
from datetime import date
from pathlib import Path
from typing import Annotated
import secrets
import json

import pandas as pd
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi import Path as PathParam, Query
from fastapi import Security                      # auth
from fastapi.security import APIKeyHeader         # auth

#frontend

from api.cartera import simular_cartera
from api.rutas_cartera import SolicitudCartera

from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from fastapi.concurrency import run_in_threadpool
from pydantic import ValidationError

from api.datos import DataStore
from api.inbox import EventConflict, Inbox
from api.models import Company, Evento, PricePoint, PriceSeries, Sector, ValidacionBase

load_dotenv()

DATA = Path(__file__).resolve().parent.parent / 'data'
#frontend
FRONTEND = Path(__file__).resolve().parent.parent / "frontend"

# La API key llega en la cabecera X-API-Key. Con auto_error=False la comprobamos
# nosotros para responder 401 con un mensaje claro. En /docs aparece el botón "Authorize".
APIKey = APIKeyHeader(name='X-API-Key', auto_error=False,
                      description='Clave de acceso (API_KEY_LECTOR o API_KEY_ADMIN del .env)')


# Ticker válido: letras, números, punto o guion (AAPL, BRK-B), de 1 a 10 caracteres
Ticker = Annotated[str, PathParam(pattern=r'^[A-Za-z0-9.\-]{1,10}$', description='Símbolo, p. ej. AAPL')]

def valid_signature(body: bytes, received: str, secretWH: bytes) -> bool:
    """Verifica la firma en forma de cadena de Bytes."""
    expected = 'sha256=' + hmac.new(secretWH, body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, received)

# Las consultas públicas de la web no autentican un origen valido.
# El origen se asigna en el servidor y no se acepta desde una cabecera del cliente.
ORIGEN_PUBLICO = "peticion-publica"

# El webhook sí recibe una clave declarada per el que hace la petición.
XOrigenWebhook = Annotated[str | None, Header(description="Origen declarado por el emisor de la petición (1 a 100 caracteres)")]


def comprobar_origen(valor: str | None) -> str:
    origen = (valor or "").strip()
    if not 1 <= len(origen) <= 100:
        raise HTTPException(422, "Cabecera x-origen obligatoria (1 a 100 caracteres)")
    return origen


def to_company(row: dict) -> Company:
    """Traduce las columnas de Yahoo (modelo externo) a nuestro modelo público."""
    return Company(
        ticker=row['Ticker'],
        name=row.get('longName') or row.get('shortName'),
        sector=row.get('sector'),
        industry=row.get('industry'),
        country=row.get('country'),
        market_cap=row.get('marketCap'),
        current_price=row.get('currentPrice'),
        trailing_pe=row.get('trailingPE'),
        dividend_yield=row.get('dividendYield'),
        updated_at=row.get('FechaDescarga'),
    )


def nan_to_none(value):
    """pandas usa NaN para los huecos; en JSON tiene que ser null."""
    return None if pd.isna(value) else value

def create_app(dataDir: Path, secretWH: bytes, inboxPath: Path | None = None,
               apiKeys: dict[str, str] | None = None) -> FastAPI:
    """Crea la app. Los eventos recibidos se guardan en inboxPath (por defecto dataDir/inbox.db)."""
    if not secretWH:
        raise ValueError('La variable WebhookSecret es necesaria')

    store = DataStore(dataDir)
    store.load()
    inbox = Inbox(inboxPath or dataDir / 'inbox.db')


    
    # Claves válidas -> rol. Las vacías se ignoran: si no hay claves configuradas, nadie entra.
    claves = {clave: rol for clave, rol in (apiKeys or {}).items() if clave}

    def usuario_actual(clave: str | None = Security(APIKey)) -> str:
        """AUTENTICACIÓN: comprueba la API key y devuelve su rol (401 si falta o no vale)."""
        if not clave:
            raise HTTPException(401, 'Falta la cabecera X-API-Key',
                                headers={'WWW-Authenticate': 'ApiKey'})
        for valida, rol in claves.items():
            # compare_digest tarda lo mismo acierte o falle: no da pistas sobre la clave
            if secrets.compare_digest(clave.encode(), valida.encode()):
                return rol
        raise HTTPException(401, 'API key no válida', headers={'WWW-Authenticate': 'ApiKey'})

    def requiere_rol(*roles: str):
        """AUTORIZACIÓN: solo deja pasar a los roles indicados (403 si no)."""
        def comprobar(rol: Annotated[str, Depends(usuario_actual)]) -> str:
            if rol not in roles:
                raise HTTPException(403, f'El rol "{rol}" no tiene permiso para esta operación')
            return rol
        return comprobar

    ERRORES_AUTH = {401: {'description': 'Falta la API key o no es válida'},
                    403: {'description': 'La clave no tiene permiso para esta operación'}}


    

    app = FastAPI(title='API_SP500', version="0.1.0")

    #frontend
    app.mount("/static", StaticFiles(directory=str(FRONTEND)), name="static")

    @app.get("/", include_in_schema=False)
    def interfaz():
        return FileResponse(FRONTEND / "index.html")


    def guardar_llamada(request: Request, origen: str) -> None:
        """Guarda en la bandeja que ha llegado esta llamada: (origen, id generado, 'MÉTODO /ruta')."""
        evento = Evento(origen=origen, event_id=os.urandom(16).hex(),
                        event_type=f'{request.method} {request.url.path}'[:100])
        try:
            inbox.store(evento, 'recibido')
        except sqlite3.Error:
            raise HTTPException(503, 'No se pudo guardar el evento')

    def require_data() -> None:
        store.refresh_if_changed()  # si la ingesta ha publicado una versión nueva, se carga
        if not store.loaded:
            raise HTTPException(503, 'Datos no disponibles: ejecuta antes la ingesta')

    def find_company(ticker: str) -> dict:
        require_data()
        row = store.companies.get(ticker.upper())
        if row is None:
            raise HTTPException(404, 'Empresa no encontrada')
        return row
    
    @app.get("/health", tags=['sistema'])
    def health():
        store.refresh_if_changed()
        return {"status": "ok", "data_loaded": store.loaded, "data_version": store.version}

    #Al pedir directamente el request no se muestra la información a rellenar en docs
    async def validacionesBase(request: Request, x_origen: XOrigenWebhook = None) -> dict: 
        """Comprueba tamaño, firma (WEBHOOK_SECRET), cabecera x-origen y valida el cuerpo de la petición"""
        
        content_length = request.headers.get('content-length')
        if content_length and int(content_length) > 65536:
            raise HTTPException(413, 'Payload too large')

        bodyRaw = await request.body()
        
        if len(bodyRaw) > 65536:
            raise HTTPException(413, 'Payload too large')

        secret_recibido = request.headers.get('x-signature', '')    
        if not valid_signature(bodyRaw, secret_recibido, secretWH):
            raise HTTPException(403, 'Firma Invalida')

        # Dispositivo que envía el evento: junto con event_id forma la clave del evento. Se asigna "peticion-publica"
        origen = comprobar_origen(x_origen)

        try:
            data_salida = ValidacionBase.model_validate_json(bodyRaw)
        except ValidationError:
            raise HTTPException(422, 'Esquema de la petición invalido')

        return {'accepted': True, 'origen': origen, 'output': data_salida.model_dump()}

    
    @app.post('/verificacion', status_code=202, tags=['webhook'])
    async def verificacion(data_salida: dict = Depends(validacionesBase)) -> dict:
        """Valida el evento, lo guarda en la bandeja y solo entonces confirma (202).

        La clave del evento es (cabecera x-origen, event_id). Un reenvío idéntico
        devuelve status='duplicado' sin guardarlo otra vez.
        """
        evento = Evento(origen=data_salida['origen'], **data_salida['output'])
        try:
            estado = await run_in_threadpool(inbox.store, evento)
        except EventConflict:
            raise HTTPException(409, 'event_id reutilizado con contenido distinto')
        except sqlite3.Error:
            # Si no se pudo guardar no se confirma: el emisor reintentará
            raise HTTPException(503, 'No se pudo guardar el evento')
        return {**data_salida, 'status': estado}

    @app.get('/v1/companies', response_model=list[Company], tags=['empresas'])
    def list_companies(
        request: Request,
        sector: Annotated[str | None, Query(max_length=60)] = None,
        limit: Annotated[int, Query(ge=1, le=100)] = 20,
        offset: Annotated[int, Query(ge=0)] = 0,
    ) -> list[Company]:
        """Lista las empresas, con filtro por sector y paginación."""
        guardar_llamada(request, ORIGEN_PUBLICO)
        require_data()
        rows = list(store.companies.values())
        if sector:
            rows = [r for r in rows if (r.get('sector') or '').lower() == sector.lower()]
        return [to_company(r) for r in rows[offset:offset + limit]]

    @app.get('/v1/companies/{ticker}', response_model=Company, tags=['empresas'],
             responses={404: {'description': 'Empresa no encontrada'}})
    def get_company(request: Request, ticker: Ticker) -> Company:
        """Datos de una empresa."""
        guardar_llamada(request, ORIGEN_PUBLICO)
        return to_company(find_company(ticker))

    @app.get('/v1/sectors', response_model=list[Sector], tags=['empresas'])
    def list_sectors(request: Request) -> list[Sector]:
        """Sectores y número de empresas de cada uno."""
        guardar_llamada(request, ORIGEN_PUBLICO)
        require_data()
        counts: dict[str, int] = {}
        for r in store.companies.values():
            if r.get('sector'):
                counts[r['sector']] = counts.get(r['sector'], 0) + 1
        return [Sector(sector=s, companies=n) for s, n in sorted(counts.items())]

    @app.get('/v1/companies/{ticker}/prices', response_model=PriceSeries, tags=['precios'],
             responses={404: {'description': 'Empresa no encontrada'}})
    def get_prices(
        request: Request,
        ticker: Ticker,
        start: Annotated[date | None, Query(description='Desde (AAAA-MM-DD)')] = None,
        end: Annotated[date | None, Query(description='Hasta (AAAA-MM-DD)')] = None,
        limit: Annotated[int, Query(ge=1, le=5000)] = 1000,
    ) -> PriceSeries:
        """Precios diarios de una empresa. Si hay más de `limit`, devuelve los más recientes."""
        guardar_llamada(request, ORIGEN_PUBLICO)
        if start and end and start > end:
            raise HTTPException(422, 'start no puede ser posterior a end')
        find_company(ticker)

        df = store.prices.get(ticker.upper(), pd.DataFrame(columns=['Date']))
        if start:
            df = df[df['Date'] >= pd.Timestamp(start)]
        if end:
            df = df[df['Date'] <= pd.Timestamp(end)]
        df = df.tail(limit)

        prices = [
            PricePoint(
                date=r.Date.date(), open=nan_to_none(r.Open), high=nan_to_none(r.High),
                low=nan_to_none(r.Low), close=r.Close,
                volume=None if pd.isna(r.Volume) else int(r.Volume),
            )
            for r in df.itertuples()
        ]
        return PriceSeries(ticker=ticker.upper(), count=len(prices), prices=prices)

    @app.get('/admin/eventos', tags=['admin'], responses=ERRORES_AUTH)
    def ver_eventos(
        rol: Annotated[str, Depends(requiere_rol('lector', 'admin'))],
        limit: Annotated[int, Query(ge=1, le=200)] = 20,
    ) -> list[dict]:
        """Últimos eventos y llamadas guardados en la bandeja. Roles: lector, admin."""
        try:
            return inbox.ultimos(limit)
        except sqlite3.Error:
            raise HTTPException(503, 'No se pudo leer la bandeja de eventos')

    @app.get('/admin/ingestas', tags=['admin'], responses=ERRORES_AUTH)
    def ver_ingestas(
        rol: Annotated[str, Depends(requiere_rol('lector', 'admin'))],
        limit: Annotated[int, Query(ge=1, le=100)] = 10,
    ) -> list[dict]:
        """Últimas ejecuciones de la ingesta, publicadas o no. Roles: lector, admin."""
        historial = dataDir / 'ingestion_history.jsonl'
        if not historial.exists():
            return []
        lineas = historial.read_text(encoding='utf-8').splitlines()[-limit:]
        return [json.loads(linea) for linea in reversed(lineas) if linea.strip()]

    @app.post('/admin/recargar', tags=['admin'], responses=ERRORES_AUTH)
    def recargar(rol: Annotated[str, Depends(requiere_rol('admin'))]) -> dict:
        """Vuelve a cargar la versión publicada de los datos. Solo rol admin."""
        store.load()
        return {'data_loaded': store.loaded, 'data_version': store.version}


    # ==========================================
    # SIMULADOR DE CARTERA DE INVERSIÓN
    # ==========================================

    @app.post(
        "/v1/portfolio/simulate",
        tags=["Cartera"],
        summary="Simular una cartera de inversión"
    )
    def simulate_portfolio(
        solicitud: SolicitudCartera,
        request: Request
    ) -> dict:
        """
        Simula una cartera mediante la estrategia Buy and Hold.

        Calcula la rentabilidad, volatilidad, máxima caída,
        evolución histórica y resultados individuales.
        """

        guardar_llamada(request, ORIGEN_PUBLICO)

        # Comprobar que existen datos disponibles
        require_data()

        # Normalizar los símbolos de las empresas
        pesos = {}

        for ticker, peso in solicitud.pesos.items():
            simbolo = ticker.strip().upper()

            if simbolo in pesos:
                raise HTTPException(
                    status_code=422,
                    detail=f"Empresa repetida: {simbolo}"
                )

            if simbolo not in store.companies:
                raise HTTPException(
                    status_code=404,
                    detail=f"Empresa no encontrada: {simbolo}"
                )

            pesos[simbolo] = peso

        # Ejecutar la simulación
        try:
            resultado = simular_cartera(
                precios=store.prices,
                capital=solicitud.capital,
                pesos=pesos,
                fecha_inicio=solicitud.fecha_inicio,
                fecha_fin=solicitud.fecha_fin
            )

            return resultado

        except ValueError as error:
            raise HTTPException(
                status_code=422,
                detail=str(error)
            ) from error
    
    return app

def elegir_carpeta_datos(base: Path = DATA) -> Path:
    """Datos que sirve la API: la ingesta publicada si existe; si no, la muestra del repo."""
    if (base / 'current.json').exists() or (base / 'sp500_precios.csv').exists():
        return base
    return base / 'sample'
    

def create_from_env() -> FastAPI:
    """Requiere WEBHOOK_SECRET. Las API keys son opcionales: sin ellas, /admin responde 401."""
    secretWH = os.environ.get('WEBHOOK_SECRET')
    if not secretWH:
        raise RuntimeError('Asigna WEBHOOK_SECRET antes de iniciar la app')
    claves = {
        os.environ.get('API_KEY_LECTOR', ''): 'lector',
        os.environ.get('API_KEY_ADMIN', ''): 'admin',
    }
    carpeta = elegir_carpeta_datos()
    if carpeta != DATA:
        print('Aviso: no hay ingesta publicada; se usan los datos de muestra de data/sample')
    # La bandeja de eventos va siempre en data/ para no escribir dentro de la muestra
    return create_app(carpeta, secretWH.encode(), inboxPath=DATA / 'inbox.db', apiKeys=claves)

app = create_from_env()
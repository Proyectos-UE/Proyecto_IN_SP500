"""Validación, publicación por versiones y procedencia de los datos del S&P 500.

Flujo:  staging (descarga en curso) -> validar -> published/<versión> -> current.json
La API solo lee la versión a la que apunta current.json.
"""
import json
import os
import shutil
from datetime import datetime, timezone
from pathlib import Path

import pandas as pd
from pydantic import BaseModel, ConfigDict, Field, ValidationError

DATA_DIR = Path(__file__).resolve().parent.parent / "data"
PRICES_FILE = "sp500_precios.csv"
FUNDAMENTALS_FILE = "sp500_fundamentales.csv"

CONNECTOR_VERSION = "1.0.0"
TICKER_PATTERN = r"^[A-Z0-9.\-]{1,10}$"
MIN_COVERAGE = 0.95      # % mínimo de tickers del índice con datos válidos para publicar
VERSIONS_TO_KEEP = 2     # versiones publicadas que se conservan (para poder volver atrás)
SAMPLE_TICKERS = ("AAPL", "MSFT", "NVDA", "JPM", "XOM")
SAMPLE_DAYS = 10


# ------------------------------------------------------------------ rutas
def staging_dir(data_dir: Path = DATA_DIR) -> Path:
    return data_dir / "staging"


def published_dir(data_dir: Path = DATA_DIR) -> Path:
    return data_dir / "published"


def current_file(data_dir: Path = DATA_DIR) -> Path:
    return data_dir / "current.json"


def version_actual(data_dir: Path = DATA_DIR) -> str | None:
    """Versión publicada a la que apunta current.json (None si no hay ninguna)."""
    try:
        return json.loads(current_file(data_dir).read_text(encoding="utf-8"))["version"]
    except (FileNotFoundError, KeyError, json.JSONDecodeError):
        return None


def preparar_staging(data_dir: Path = DATA_DIR) -> None:
    """Crea data/staging y, si está vacío, parte de lo último que ya se tenía.

    Así no se vuelve a descargar todo (1 h 30 min) al pasar a este sistema.
    """
    staging = staging_dir(data_dir)
    staging.mkdir(parents=True, exist_ok=True)
    version = version_actual(data_dir)
    for nombre in (PRICES_FILE, FUNDAMENTALS_FILE):
        if (staging / nombre).exists():
            continue
        candidatos = [data_dir / nombre]                      # CSV del sistema antiguo
        if version:
            candidatos.insert(0, published_dir(data_dir) / version / nombre)
        for origen in candidatos:
            if origen.exists():
                shutil.copy2(origen, staging / nombre)
                break


# ------------------------------------------------------------------ validación
def validar_precios(df: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Devuelve (válidos, rechazados). Cada rechazado lleva la columna 'motivo'.

    Se usan reglas vectorizadas de pandas porque son ~1,4 millones de filas:
    validar fila a fila con Pydantic sería demasiado lento.
    """
    df = df.copy()
    df["Date"] = pd.to_datetime(df["Date"], errors="coerce")
    for col in ("Open", "High", "Low", "Close", "Volume"):
        df[col] = pd.to_numeric(df[col], errors="coerce")
    hoy = pd.Timestamp.today().normalize()

    reglas = [  # (motivo, máscara de filas que lo incumplen); se guarda el primero que falla
        ("ticker_invalido", ~df["Ticker"].astype(str).str.fullmatch(TICKER_PATTERN)),
        ("fecha_invalida", df["Date"].isna()),
        ("fecha_futura", df["Date"] > hoy),
        ("sin_cierre", df["Close"].isna()),
        ("cierre_no_positivo", df["Close"] <= 0),
        ("precio_negativo", (df[["Open", "High", "Low"]] < 0).any(axis=1)),
        ("maximo_menor_que_minimo", df["High"] < df["Low"] - 1e-6),
        ("volumen_negativo", df["Volume"] < 0),
    ]
    motivo = pd.Series(None, index=df.index, dtype="object")
    for nombre, mascara in reglas:
        motivo = motivo.mask(motivo.isna() & mascara.fillna(False), nombre)

    rechazados = df[motivo.notna()].assign(motivo=motivo[motivo.notna()])
    validos = (df[motivo.isna()]
               .drop_duplicates(subset=["Date", "Ticker"], keep="last")   # un precio por día y empresa
               .sort_values(["Ticker", "Date"]))
    return validos.reset_index(drop=True), rechazados.reset_index(drop=True)


class Fundamental(BaseModel):
    """Contrato mínimo de una fila de fundamentales. Las demás columnas se conservan."""

    model_config = ConfigDict(extra="allow")
    Ticker: str = Field(pattern=TICKER_PATTERN)
    FechaDescarga: datetime
    sector: str | None = None
    marketCap: float | None = Field(default=None, ge=0)
    currentPrice: float | None = Field(default=None, gt=0)
    dividendYield: float | None = Field(default=None, ge=0)
    fullTimeEmployees: int | None = Field(default=None, ge=0)


def validar_fundamentales(df: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Valida cada empresa con Pydantic (son ~500 filas). Devuelve (válidos, rechazados)."""
    filas = df.astype(object).where(df.notna(), None).to_dict("records")  # NaN -> None
    validas, rechazadas = [], []
    for fila in filas:
        try:
            Fundamental.model_validate(fila)
            validas.append(fila)
        except ValidationError as error:
            detalle = error.errors()[0]
            campo = ".".join(str(parte) for parte in detalle["loc"])
            rechazadas.append({**fila, "motivo": f"{campo}: {detalle['msg']}"})
    validos = pd.DataFrame(validas, columns=df.columns).drop_duplicates(subset="Ticker", keep="last")
    return validos.reset_index(drop=True), pd.DataFrame(rechazadas)


# ------------------------------------------------------------------ publicación
def _escribir_atomico(ruta: Path, texto: str) -> None:
    """Escribe en un temporal y lo sustituye de golpe: nunca queda un archivo a medias."""
    tmp = ruta.with_name(ruta.name + ".tmp")
    tmp.write_text(texto, encoding="utf-8")
    os.replace(tmp, ruta)


def _registrar(manifiesto: dict, data_dir: Path) -> None:
    """Añade una línea por ejecución (publicada o no) al historial."""
    data_dir.mkdir(parents=True, exist_ok=True)
    with (data_dir / "ingestion_history.jsonl").open("a", encoding="utf-8") as historial:
        historial.write(json.dumps(manifiesto, ensure_ascii=False) + "\n")


def _limpiar_versiones(data_dir: Path) -> None:
    """Conserva solo las VERSIONS_TO_KEEP versiones más recientes."""
    actual = version_actual(data_dir)
    versiones = sorted(p for p in published_dir(data_dir).iterdir()
                       if p.is_dir() and not p.name.startswith("."))
    for carpeta in versiones[:-VERSIONS_TO_KEEP]:
        if carpeta.name != actual:
            shutil.rmtree(carpeta, ignore_errors=True)


def publicar_version(precios, fundamentales, rech_precios, rech_fund, manifiesto, data_dir=DATA_DIR) -> Path:
    """Escribe la versión completa en una carpeta temporal y solo al final la hace visible."""
    version = manifiesto["version"]
    destino = published_dir(data_dir) / version
    tmp = published_dir(data_dir) / f".{version}.tmp"
    shutil.rmtree(tmp, ignore_errors=True)
    tmp.mkdir(parents=True)

    precios.to_csv(tmp / PRICES_FILE, index=False)
    fundamentales.to_csv(tmp / FUNDAMENTALS_FILE, index=False)
    rech_precios.to_csv(tmp / "rechazados_precios.csv", index=False)
    rech_fund.to_csv(tmp / "rechazados_fundamentales.csv", index=False)
    (tmp / "manifest.json").write_text(json.dumps(manifiesto, indent=2, ensure_ascii=False), encoding="utf-8")

    os.replace(tmp, destino)                                   # la carpeta aparece completa o no aparece
    _escribir_atomico(current_file(data_dir), json.dumps({"version": version}))  # el puntero cambia el último
    _limpiar_versiones(data_dir)
    return destino


def validar_y_publicar(tickers: list[str], descarga_completa: bool, motivo: str | None = None,
                       data_dir: Path = DATA_DIR) -> dict:
    """Valida lo descargado en staging y publica una versión nueva solo si todo es correcto.

    Si algo falla, la API sigue con la versión anterior. Devuelve el manifiesto.
    """
    ahora = datetime.now(timezone.utc)
    manifiesto = {
        "version": ahora.strftime("%Y%m%dT%H%M%S%fZ"),
        "fecha": ahora.isoformat(),
        "conector": CONNECTOR_VERSION,
        "fuente": {"precios_y_fundamentales": "Yahoo Finance (librería yfinance)",
                   "lista_de_empresas": "Wikipedia: List of S&P 500 companies"},
        "tickers_esperados": len(tickers),
        "version_anterior": version_actual(data_dir),
    }

    def no_publicar(razon: str) -> dict:
        manifiesto.update(resultado="no_publicado", motivo=razon)
        _registrar(manifiesto, data_dir)
        return manifiesto

    if not descarga_completa:
        return no_publicar(motivo or "descarga incompleta")
    try:
        precios_raw = pd.read_csv(staging_dir(data_dir) / PRICES_FILE)
        fund_raw = pd.read_csv(staging_dir(data_dir) / FUNDAMENTALS_FILE)
    except (FileNotFoundError, pd.errors.EmptyDataError):
        return no_publicar("faltan los archivos descargados en staging")

    precios, rech_p = validar_precios(precios_raw)
    fund, rech_f = validar_fundamentales(fund_raw)
    esperados = set(tickers)
    cobertura_p = len(esperados & set(precios["Ticker"])) / len(esperados) if esperados else 0
    cobertura_f = len(esperados & set(fund["Ticker"])) / len(esperados) if esperados else 0
    manifiesto["precios"] = {
        "recibidos": len(precios_raw), "validos": len(precios), "rechazados": len(rech_p),
        "motivos_rechazo": rech_p["motivo"].value_counts().to_dict() if len(rech_p) else {},
        "cobertura": round(cobertura_p, 4),
        "desde": str(precios["Date"].min().date()) if len(precios) else None,
        "hasta": str(precios["Date"].max().date()) if len(precios) else None,
    }
    manifiesto["fundamentales"] = {
        "recibidos": len(fund_raw), "validos": len(fund), "rechazados": len(rech_f),
        "cobertura": round(cobertura_f, 4),
    }
    if min(cobertura_p, cobertura_f) < MIN_COVERAGE:
        return no_publicar(f"cobertura insuficiente (precios {cobertura_p:.1%}, "
                           f"fundamentales {cobertura_f:.1%}; mínimo {MIN_COVERAGE:.0%})")

    manifiesto["resultado"] = "publicado"
    try:
        publicar_version(precios, fund, rech_p, rech_f, manifiesto, data_dir)
    except OSError as error:
        return no_publicar(f"error al escribir la versión: {error}")
    _registrar(manifiesto, data_dir)
    return manifiesto


# ------------------------------------------------------------------ muestra
PROCEDENCIA = """# Procedencia de la muestra

Muestra pequeña de la versión publicada `{version}` (ver `manifest.json`):
{n_tickers} empresas y sus últimos {dias} días de cotización.

- **Precios y fundamentales:** Yahoo Finance, obtenidos con la librería `yfinance`
  (no oficial ni afiliada a Yahoo). Según los términos de Yahoo, los datos son para
  uso personal; por eso solo se versiona esta muestra y no el dataset completo.
- **Lista de empresas del S&P 500:** Wikipedia, *List of S&P 500 companies*
  (licencia CC BY-SA 4.0).
- **Transformaciones:** precios ajustados (`auto_adjust=True`), símbolos con `-`
  en lugar de `.` (BRK.B -> BRK-B), filas validadas según `ingesta.py`.

Para reproducirla: `python sp500_yahoo.py` y después `python sp500_yahoo.py muestra`.
"""


def exportar_muestra(data_dir: Path = DATA_DIR, tickers=SAMPLE_TICKERS, dias: int = SAMPLE_DAYS) -> Path:
    """Copia a data/sample un extracto pequeño de la versión publicada (sí se sube a Git)."""
    version = version_actual(data_dir)
    if version is None:
        raise RuntimeError("No hay ninguna versión publicada: ejecuta antes la ingesta.")
    origen = published_dir(data_dir) / version
    destino = data_dir / "sample"
    destino.mkdir(parents=True, exist_ok=True)

    precios = pd.read_csv(origen / PRICES_FILE)
    precios = precios[precios["Ticker"].isin(tickers)].groupby("Ticker").tail(dias)
    precios.to_csv(destino / PRICES_FILE, index=False)
    fund = pd.read_csv(origen / FUNDAMENTALS_FILE)
    fund[fund["Ticker"].isin(tickers)].to_csv(destino / FUNDAMENTALS_FILE, index=False)
    rechazados = pd.read_csv(origen / "rechazados_precios.csv")
    rechazados.head(20).to_csv(destino / "rechazados_precios.csv", index=False)
    shutil.copy2(origen / "manifest.json", destino / "manifest.json")
    (destino / "PROCEDENCIA.md").write_text(
        PROCEDENCIA.format(version=version, n_tickers=len(tickers), dias=dias), encoding="utf-8")
    return destino

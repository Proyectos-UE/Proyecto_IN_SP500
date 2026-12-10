"""Pruebas de la ingesta: validación, publicación por versiones y muestra.

Comprueban el ESTADO FINAL (qué versión queda publicada), no solo que no haya errores.
"""
import json

import pandas as pd
import pytest

from ingesta import publicacion as ingesta
from api.datos import DataStore

TICKERS = ["AAPL", "MSFT"]


def precio(ticker="AAPL", date="2026-10-01", close=105.0, **kw):
    fila = {"Date": date, "Open": 100.0, "High": 110.0, "Low": 95.0, "Close": close,
            "Volume": 1000, "Ticker": ticker}
    return {**fila, **kw}


def fundamental(ticker="AAPL", **kw):
    fila = {"Ticker": ticker, "FechaDescarga": "2026-10-29 10:00:00", "sector": "Technology",
            "marketCap": 3.5e12, "currentPrice": 230.0, "dividendYield": 0.4, "fullTimeEmployees": 1000}
    return {**fila, **kw}


def preparar(data_dir, precios, fundamentales):
    """Simula lo que deja sp500_yahoo.py en staging al terminar la descarga."""
    staging = ingesta.staging_dir(data_dir)
    staging.mkdir(parents=True, exist_ok=True)
    pd.DataFrame(precios).to_csv(staging / ingesta.PRICES_FILE, index=False)
    pd.DataFrame(fundamentales).to_csv(staging / ingesta.FUNDAMENTALS_FILE, index=False)


def datos_correctos(data_dir, close=105.0):
    preparar(data_dir,
             [precio(t, d, close) for t in TICKERS for d in ("2026-10-01", "2026-10-02")],
             [fundamental(t) for t in TICKERS])


# ---------------------------------------------------------------- validación
@pytest.mark.parametrize("fila, motivo", [
    (precio(ticker="aa$pl"), "ticker_invalido"),
    (precio(date="no-es-fecha"), "fecha_invalida"),
    (precio(date="2999-01-01"), "fecha_futura"),
    (precio(close=None), "sin_cierre"),
    (precio(close=0), "cierre_no_positivo"),
    (precio(Low=-1), "precio_negativo"),
    (precio(High=90, Low=95), "maximo_menor_que_minimo"),
    (precio(Volume=-5), "volumen_negativo"),
])
def test_precio_invalido_se_rechaza_con_su_motivo(fila, motivo):
    validos, rechazados = ingesta.validar_precios(pd.DataFrame([precio(), fila]))
    assert len(validos) == 1
    assert rechazados["motivo"].tolist() == [motivo]


def test_precio_duplicado_se_queda_el_ultimo():
    df = pd.DataFrame([precio(close=100), precio(close=101)])
    validos, rechazados = ingesta.validar_precios(df)
    assert validos["Close"].tolist() == [101]
    assert rechazados.empty


@pytest.mark.parametrize("fila", [
    fundamental(ticker="aapl"),
    fundamental(marketCap=-1),
    fundamental(currentPrice=0),
    fundamental(FechaDescarga="ayer"),
])
def test_fundamental_invalido_se_rechaza(fila):
    validos, rechazados = ingesta.validar_fundamentales(pd.DataFrame([fundamental("MSFT"), fila]))
    assert validos["Ticker"].tolist() == ["MSFT"]
    assert len(rechazados) == 1 and rechazados.loc[0, "motivo"]


def test_fundamental_con_huecos_es_valido():
    df = pd.DataFrame([fundamental(sector=None, dividendYield=None, marketCap=None)])
    validos, rechazados = ingesta.validar_fundamentales(df)
    assert len(validos) == 1 and rechazados.empty


# ---------------------------------------------------------------- publicación
def test_descarga_correcta_publica_una_version(tmp_path):
    datos_correctos(tmp_path)
    m = ingesta.validar_y_publicar(TICKERS, descarga_completa=True, data_dir=tmp_path)

    assert m["resultado"] == "publicado"
    assert ingesta.version_actual(tmp_path) == m["version"]
    carpeta = ingesta.published_dir(tmp_path) / m["version"]
    manifiesto = json.loads((carpeta / "manifest.json").read_text())
    assert manifiesto["precios"]["validos"] == 4
    assert (carpeta / "rechazados_precios.csv").exists()


def test_descarga_incompleta_no_publica(tmp_path):
    datos_correctos(tmp_path)
    m = ingesta.validar_y_publicar(TICKERS, descarga_completa=False,
                                   motivo="descarga de precios interrumpida", data_dir=tmp_path)
    assert m["resultado"] == "no_publicado"
    assert ingesta.version_actual(tmp_path) is None
    historial = (tmp_path / "ingestion_history.jsonl").read_text().splitlines()
    assert json.loads(historial[-1])["motivo"] == "descarga de precios interrumpida"


def test_cobertura_insuficiente_no_publica(tmp_path):
    datos_correctos(tmp_path)
    m = ingesta.validar_y_publicar(TICKERS + ["NVDA", "JPM"], descarga_completa=True, data_dir=tmp_path)
    assert m["resultado"] == "no_publicado"
    assert "cobertura" in m["motivo"]


def test_fallo_conserva_la_version_anterior(tmp_path):
    datos_correctos(tmp_path)
    primera = ingesta.validar_y_publicar(TICKERS, True, data_dir=tmp_path)["version"]
    ingesta.validar_y_publicar(TICKERS, False, "fuente caída", data_dir=tmp_path)
    assert ingesta.version_actual(tmp_path) == primera
    assert (ingesta.published_dir(tmp_path) / primera / ingesta.PRICES_FILE).exists()


def test_se_conservan_solo_las_ultimas_versiones(tmp_path):
    datos_correctos(tmp_path)
    versiones = [ingesta.validar_y_publicar(TICKERS, True, data_dir=tmp_path)["version"] for _ in range(4)]
    quedan = sorted(p.name for p in ingesta.published_dir(tmp_path).iterdir())
    assert quedan == versiones[-ingesta.VERSIONS_TO_KEEP:]


def test_preparar_staging_reutiliza_los_csv_antiguos(tmp_path):
    pd.DataFrame([precio()]).to_csv(tmp_path / ingesta.PRICES_FILE, index=False)
    ingesta.preparar_staging(tmp_path)
    assert (ingesta.staging_dir(tmp_path) / ingesta.PRICES_FILE).exists()


# ---------------------------------------------------------------- API y muestra
def test_la_api_recarga_al_publicar_una_version_nueva(tmp_path):
    datos_correctos(tmp_path, close=105.0)
    ingesta.validar_y_publicar(TICKERS, True, data_dir=tmp_path)
    store = DataStore(tmp_path)
    store.load()
    assert store.prices["AAPL"]["Close"].iloc[-1] == 105.0

    datos_correctos(tmp_path, close=200.0)
    nueva = ingesta.validar_y_publicar(TICKERS, True, data_dir=tmp_path)["version"]
    store._puntero_mtime = -1          # fuerza a detectar el cambio aunque sea en el mismo instante
    store.refresh_if_changed()
    assert store.version == nueva
    assert store.prices["AAPL"]["Close"].iloc[-1] == 200.0


def test_exportar_muestra(tmp_path):
    datos_correctos(tmp_path)
    ingesta.validar_y_publicar(TICKERS, True, data_dir=tmp_path)
    muestra = ingesta.exportar_muestra(tmp_path, tickers=("AAPL",), dias=1)
    assert len(pd.read_csv(muestra / ingesta.PRICES_FILE)) == 1
    assert (muestra / "PROCEDENCIA.md").exists() and (muestra / "manifest.json").exists()

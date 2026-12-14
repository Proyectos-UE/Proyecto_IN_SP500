"""Pruebas deterministas del simulador con los fixtures de tests/conftest.py."""
from datetime import date

import pandas as pd
import pytest

from api.cartera import simular_cartera


RUTA = "/v1/portfolio/simulate"
SOLICITUD = {
    "capital": 10000,
    "pesos": {"AAPL": 50, "MSFT": 50},
    "fecha_inicio": "2026-10-01",
    "fecha_fin": "2026-10-03",
}


def test_cartera_con_fechas_distintas():
    precios = {
        "AAPL": pd.DataFrame({
            "Date": pd.to_datetime(["2026-01-02", "2026-01-05", "2026-01-06", "2026-01-07"]),
            "Close": [80, 100, 105, 110],
        }),
        "MSFT": pd.DataFrame({
            "Date": pd.to_datetime(["2026-01-05", "2026-01-06", "2026-01-07"]),
            "Close": [200, 190, 210],
        }),
    }
    datos = simular_cartera(precios, 10000, SOLICITUD["pesos"], date(2026, 1, 2), date(2026, 1, 7))
    assert datos["fecha_inicio"] == "2026-01-05"
    assert datos["sesiones"] == 3
    assert [dia["valor"] for dia in datos["evolucion"]] == [10000, 10000, 10750]
    assert datos["capital_final"] == 10750
    assert datos["beneficio"] == 750
    assert datos["rentabilidad"] == 7.5
    assert datos["max_drawdown"] == 0


def test_caida_desde_maximo_y_recuperacion():
    precios = {"AAPL": pd.DataFrame({
        "Date": pd.date_range("2026-01-05", periods=4),
        "Close": [100, 120, 90, 110],
    })}
    datos = simular_cartera(precios, 1000, {"AAPL": 100}, date(2026, 1, 5), date(2026, 1, 8))
    assert datos["max_drawdown"] == -25
    assert datos["rentabilidad"] == 10


def test_api_precios_constantes(client):
    respuesta = client.post(RUTA, json={**SOLICITUD, "pesos": {"aapl": 60, "MSFT": 40}})
    assert respuesta.status_code == 200
    datos = respuesta.json()
    assert datos["capital_final"] == 10000
    assert datos["volatilidad_anual"] == 0
    assert {p["ticker"] for p in datos["detalle"]} == {"AAPL", "MSFT"}


def test_dos_sesiones(client):
    respuesta = client.post(RUTA, json={**SOLICITUD, "fecha_fin": "2026-10-02"})
    assert respuesta.status_code == 200
    assert respuesta.json()["volatilidad_anual"] is None


@pytest.mark.parametrize("cambios, codigo", [
    ({"capital": 0}, 422),
    ({"pesos": {}}, 422),
    ({"pesos": {"AAPL": 60, "MSFT": 30}}, 422),
    ({"pesos": {"AAPL": -10, "MSFT": 110}}, 422),
    ({"pesos": {"AAPL": 40, "aapl": 60}}, 422),
    ({"pesos": {"ZZZZ": 100}}, 404),
    ({"fecha_fin": "2026-09-10"}, 422),
    ({"fecha_inicio": "2026-10-10", "fecha_fin": "2026-10-11"}, 422),
])
def test_solicitud_invalida(client, cambios, codigo):
    assert client.post(RUTA, json={**SOLICITUD, **cambios}).status_code == codigo


def test_sin_datos(client_sin_datos):
    assert client_sin_datos.post(RUTA, json=SOLICITUD).status_code == 503

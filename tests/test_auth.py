"""Autenticación (401) y autorización por roles (403) de los endpoints /admin."""
from fastapi.testclient import TestClient

from api.app import create_app

SECRET = b"secreto-de-prueba"
LECTOR = {"X-API-Key": "clave-lector"}
ADMIN = {"X-API-Key": "clave-admin"}


# ---------- Autenticación: 401 ----------
def test_sin_clave_da_401(client):
    response = client.get("/admin/eventos")
    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "ApiKey"


def test_clave_incorrecta_da_401(client):
    response = client.get("/admin/eventos", headers={"X-API-Key": "inventada"})
    assert response.status_code == 401


def test_sin_claves_configuradas_nadie_entra(data_dir):
    client = TestClient(create_app(data_dir, SECRET))        # sin apiKeys
    assert client.get("/admin/eventos", headers=ADMIN).status_code == 401


# ---------- Autorización: 403 ----------
def test_lector_no_puede_recargar(client):
    assert client.post("/admin/recargar", headers=LECTOR).status_code == 403


# ---------- Casos correctos: 200 ----------
def test_lector_ve_los_eventos(client):
    client.get("/v1/sectors")                                 # esta llamada se guarda en la bandeja
    response = client.get("/admin/eventos", headers=LECTOR)
    assert response.status_code == 200
    assert response.json()[0]["event_type"] == "GET /v1/sectors"


def test_admin_puede_recargar(client):
    response = client.post("/admin/recargar", headers=ADMIN)
    assert response.status_code == 200
    assert response.json()["data_loaded"] is True


def test_ingestas_sin_historial_devuelve_lista_vacia(client):
    response = client.get("/admin/ingestas", headers=LECTOR)
    assert response.status_code == 200
    assert response.json() == []


# ---------- Los datos siguen siendo públicos ----------
def test_datos_no_necesitan_clave(client):
    assert client.get("/v1/sectors").status_code == 200
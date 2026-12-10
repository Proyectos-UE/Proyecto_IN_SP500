"""La API usa la muestra de data/sample cuando no se ha ejecutado la ingesta."""
from pathlib import Path

from api.app import elegir_carpeta_datos
from api.datos import DataStore

MUESTRA = Path(__file__).resolve().parent.parent / "data" / "sample"


def test_sin_ingesta_se_usa_la_muestra(tmp_path):
    # Carpeta vacía (sin current.json ni CSV): la API debe ir a data/sample
    assert elegir_carpeta_datos(tmp_path) == tmp_path / "sample"


def test_con_ingesta_publicada_se_usan_los_datos_publicados(tmp_path):
    # Si hay una versión publicada, se usa esa y no la muestra
    (tmp_path / "current.json").write_text('{"version": "v1"}')
    assert elegir_carpeta_datos(tmp_path) == tmp_path


def test_la_muestra_del_repo_se_puede_cargar():
    # Comprueba la muestra REAL que hay subida en el repo
    store = DataStore(MUESTRA)
    store.load()
    assert store.loaded
    assert len(store.companies) == 5          # si generáis la muestra grande, cambia a: > 400
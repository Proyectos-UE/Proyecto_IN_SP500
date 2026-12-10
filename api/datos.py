"""Carga de los datos publicados (la versión a la que apunta data/current.json)."""

import json
import logging
from pathlib import Path

import pandas as pd

PRICES_FILE = "sp500_precios.csv"
FUNDAMENTALS_FILE = "sp500_fundamentales.csv"

logger = logging.getLogger(__name__)


class DataStore:
    """Guarda en memoria la versión publicada de los datos."""

    def __init__(self, data_dir: Path):
        self.data_dir = Path(data_dir)
        self.companies: dict[str, dict] = {}        # ticker -> fila de fundamentales
        self.prices: dict[str, pd.DataFrame] = {}   # ticker -> precios ordenados por fecha
        self.loaded = False
        self.version: str | None = None             # versión publicada que se está sirviendo
        self._puntero_mtime: float | None = None

    def _carpeta_publicada(self) -> tuple[Path, str | None]:
        """Carpeta de la versión actual. Sin current.json usa los CSV sueltos de data/ (formato antiguo)."""
        puntero = self.data_dir / "current.json"
        if puntero.exists():
            version = json.loads(puntero.read_text(encoding="utf-8"))["version"]
            return self.data_dir / "published" / version, version
        return self.data_dir, None

    def load(self) -> None:
        """Lee los CSV. Si falta alguno, la API arranca pero responde 503 en los datos."""
        puntero = self.data_dir / "current.json"
        self._puntero_mtime = puntero.stat().st_mtime if puntero.exists() else None
        try:
            carpeta, version = self._carpeta_publicada()
            fundamentals = carpeta / FUNDAMENTALS_FILE
            prices = carpeta / PRICES_FILE
            if not fundamentals.exists() or not prices.exists():
                return                       # sin archivos: se conservan los datos que hubiera

            df = pd.read_csv(fundamentals)
            df = df.astype(object).where(df.notna(), None)          # NaN -> None (null en JSON)
            companies = {row["Ticker"]: row for row in df.to_dict("records")}

            p = pd.read_csv(prices, parse_dates=["Date"])
            p = p.dropna(subset=["Close"])                            # sin precio de cierre no sirve
            prices_by_ticker = {t: g.sort_values("Date") for t, g in p.groupby("Ticker")}
        except (OSError, ValueError, KeyError) as error:
            # Una versión ilegible no debe dejar la API sin datos: se sigue con la anterior
            logger.error("No se pudo cargar la versión publicada: %s", error)
            return

        # Se sustituye todo a la vez cuando la nueva versión ya está cargada
        self.companies, self.prices = companies, prices_by_ticker
        self.version, self.loaded = version, True

    def refresh_if_changed(self) -> None:
        """Recarga si la ingesta ha publicado una versión nueva (current.json ha cambiado)."""
        puntero = self.data_dir / "current.json"
        mtime = puntero.stat().st_mtime if puntero.exists() else None
        if mtime != self._puntero_mtime:
            self.load()

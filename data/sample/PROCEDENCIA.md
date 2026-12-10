# Procedencia de la muestra

Muestra pequeña de la versión publicada `20261210T100716214114Z` (ver `manifest.json`):
5 empresas y sus últimos 10 días de cotización.

- **Precios y fundamentales:** Yahoo Finance, obtenidos con la librería `yfinance`
  (no oficial ni afiliada a Yahoo). Según los términos de Yahoo, los datos son para
  uso personal; por eso solo se versiona esta muestra y no el dataset completo.
- **Lista de empresas del S&P 500:** Wikipedia, *List of S&P 500 companies*
  (licencia CC BY-SA 4.0).
- **Transformaciones:** precios ajustados (`auto_adjust=True`), símbolos con `-`
  en lugar de `.` (BRK.B -> BRK-B), filas validadas según `ingesta.py`.

Para reproducirla: `python sp500_yahoo.py` y después `python sp500_yahoo.py muestra`.

# Datos, calidad y procedencia

## Fuentes

| Datos | Fuente | Acceso | Uso en el proyecto |
|---|---|---|---|
| Composición del S&P 500 | Wikipedia, *List of S&P 500 companies* | `requests` + `pandas.read_html` | Lista de símbolos |
| Precios y fundamentales | Yahoo Finance | librería `yfinance` | Series diarias y ficha de empresa |

Yahoo no es una fuente en tiempo real dentro de esta aplicación. El proyecto es académico y no ofrece recomendaciones de inversión.

## Archivos de una versión publicada

| Archivo | Contenido |
|---|---|
| `sp500_precios.csv` | `Date`, OHLC, `Volume` y `Ticker` |
| `sp500_fundamentales.csv` | Ticker, fecha de descarga y campos financieros disponibles |
| `rechazados_precios.csv` | Filas no publicadas y primer motivo de rechazo |
| `rechazados_fundamentales.csv` | Filas no publicadas y error de validación |
| `manifest.json` | Fuente, conector, cobertura, conteos, fechas y resultado |
| `current.json` | Puntero a la versión que puede leer la API |

## Reglas principales

Precios:

- ticker con 1 a 10 letras, números, punto o guion;
- fecha válida y no futura;
- cierre presente y mayor que cero;
- apertura, máximo y mínimo no negativos;
- máximo no menor que mínimo;
- volumen no negativo;
- un registro final por fecha y ticker.

Fundamentales:

- ticker válido y fecha de descarga interpretable;
- magnitudes que no pueden ser negativas se validan;
- valores opcionales ausentes se conservan como `null`;
- un registro final por ticker.

La publicación exige al menos un 95 % de cobertura de tickers tanto en precios como en fundamentales. Un fallo conserva la versión activa anterior.

## Reproducibilidad

```bash
python -m ingesta.sp500_yahoo
python -m ingesta.sp500_yahoo muestra
```

La primera orden descarga o reanuda y publica solo si las reglas se cumplen. La segunda crea `data/sample/` con cinco empresas, los últimos diez días, el manifiesto y una nota de procedencia.

## Política de Git

El dataset completo, SQLite, staging y versiones locales se excluyen. `data/sample/` es la única excepción preparada para versionarse, siempre que se genere y se revise su licencia y tamaño antes de hacer commit.

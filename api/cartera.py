import math
from datetime import date

import pandas as pd


def simular_cartera(
    precios: dict[str, pd.DataFrame],
    capital: float,
    pesos: dict[str, float],
    fecha_inicio: date,
    fecha_fin: date,
) -> dict:
    """
    Simula una cartera de inversión mediante una estrategia Buy and Hold.

    Los pesos se expresan en porcentajes que deben sumar 100.
    """

    # 1. Validación de los parámetros de entrada
    if not math.isfinite(capital) or capital <= 0:
        raise ValueError("El capital debe ser positivo y finito.")

    if fecha_inicio >= fecha_fin:
        raise ValueError("La fecha inicial debe ser anterior a la final.")

    if not pesos:
        raise ValueError("Debes seleccionar al menos una empresa.")

    if any(not math.isfinite(p) or p <= 0 for p in pesos.values()):
        raise ValueError("Todos los porcentajes deben ser positivos y finitos.")

    if not math.isclose(sum(pesos.values()), 100, abs_tol=0.000001):
        raise ValueError("Los porcentajes deben sumar el 100%.")

    # 2. Obtener los precios de cierre de cada empresa
    series = {}

    for ticker in pesos:
        if ticker not in precios:
            raise ValueError(f"No hay datos para {ticker}.")

        df = precios[ticker]

        periodo = df.loc[
            (df["Date"] >= pd.Timestamp(fecha_inicio))
            & (df["Date"] <= pd.Timestamp(fecha_fin)),
            ["Date", "Close"],
        ].copy()

        periodo = periodo.dropna(subset=["Close"])

        if periodo.empty:
            raise ValueError(f"No hay precios de {ticker} en ese periodo.")

        if periodo["Date"].duplicated().any():
            raise ValueError(f"Hay fechas duplicadas para {ticker}.")

        if not periodo["Close"].map(math.isfinite).all() or (
            periodo["Close"] <= 0
        ).any():
            raise ValueError(f"Hay precios inválidos para {ticker}.")

        series[ticker] = periodo.set_index("Date")["Close"]

    # 3. Seleccionar las fechas comunes a todas las empresas
    cierres = pd.DataFrame(series).dropna().sort_index()

    if len(cierres) < 2:
        raise ValueError("Se necesitan al menos dos sesiones comunes.")

    # 4. Calcular la inversión inicial y las acciones adquiridas
    inversiones = pd.Series(pesos, dtype=float) / 100 * capital
    acciones = inversiones / cierres.iloc[0]

    # 5. Calcular el valor diario de la cartera
    valor_empresas = cierres.mul(acciones, axis="columns")
    valor_cartera = valor_empresas.sum(axis=1)

    # 6. Calcular los resultados generales
    capital_final = float(valor_cartera.iloc[-1])
    beneficio = capital_final - capital
    rentabilidad = (beneficio / capital) * 100

    # 7. Calcular la volatilidad anualizada
    rendimientos = valor_cartera.pct_change().dropna()

    volatilidad = None

    if len(rendimientos) >= 2:
        volatilidad = float(rendimientos.std() * math.sqrt(252) * 100)

    # 8. Calcular la máxima caída de la cartera
    maximos = valor_cartera.cummax()
    caidas = (valor_cartera / maximos - 1) * 100
    max_drawdown = float(caidas.min())

    # 9. Obtener los resultados individuales de cada empresa
    detalle = []

    for ticker, peso in pesos.items():
        inversion = float(inversiones[ticker])
        valor_final = float(valor_empresas[ticker].iloc[-1])

        detalle.append({
            "ticker": ticker,
            "peso": peso,
            "inversion_inicial": round(inversion, 2),
            "acciones": round(float(acciones[ticker]), 6),
            "precio_inicial": round(float(cierres[ticker].iloc[0]), 2),
            "precio_final": round(float(cierres[ticker].iloc[-1]), 2),
            "valor_final": round(valor_final, 2),
            "beneficio": round(valor_final - inversion, 2),
            "rentabilidad": round(
                (valor_final / inversion - 1) * 100, 2
            ),
        })

    # 10. Preparar la evolución histórica para el gráfico
    evolucion = [
        {
            "fecha": fecha.date().isoformat(),
            "valor": round(float(valor), 2),
        }
        for fecha, valor in valor_cartera.items()
    ]

    # 11. Devolver los resultados de la simulación
    return {
        "capital_inicial": round(capital, 2),
        "capital_final": round(capital_final, 2),
        "beneficio": round(beneficio, 2),
        "rentabilidad": round(rentabilidad, 2),
        "volatilidad_anual": (
            round(volatilidad, 2) if volatilidad is not None else None
        ),
        "max_drawdown": round(max_drawdown, 2),
        "fecha_inicio": evolucion[0]["fecha"],
        "fecha_fin": evolucion[-1]["fecha"],
        "sesiones": len(evolucion),
        "detalle": detalle,
        "evolucion": evolucion,
    }
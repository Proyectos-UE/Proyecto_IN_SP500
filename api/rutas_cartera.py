from datetime import date

from pydantic import BaseModel, Field, ConfigDict


class SolicitudCartera(BaseModel):
    """Datos necesarios para realizar una simulación."""

    model_config = ConfigDict(
        extra="forbid",
        json_schema_extra={
            "example": {
                "capital": 10000,
                "pesos": {
                    "AAPL": 50,
                    "MSFT": 50
                },
                "fecha_inicio": "2026-11-25",
                "fecha_fin": "2026-12-09"
            }
        }
    )

    capital: float = Field(
        gt=0,
        allow_inf_nan=False,
        description="Capital inicial en dólares"
    )

    pesos: dict[str, float] = Field(
        min_length=1,
        description="Porcentaje invertido en cada empresa"
    )

    fecha_inicio: date = Field(
        description="Fecha inicial de la simulación"
    )

    fecha_fin: date = Field(
        description="Fecha final de la simulación"
    )
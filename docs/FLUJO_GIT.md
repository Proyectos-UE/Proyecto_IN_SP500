# Flujo de trabajo en GitHub

## Modelo utilizado

El historial muestra trabajo por ramas con prefijos `feature/`, `fix/`, `refactor/` y una rama de integración `test`. Los cambios se integran mediante Pull Requests antes de llegar a `main`. La entrega final continúa ese patrón en `feature/entrega-final`.

```mermaid
gitGraph
    commit id: "main estable"
    branch feature
    checkout feature
    commit id: "cambio acotado"
    commit id: "tests y docs"
    checkout main
    merge feature id: "PR revisada"
```

## Evidencia del historial

En la revisión previa a la entrega se observaron, entre otras:

- `feature/ObtenerDatos_YahooFinance`
- `feature/EndpointsEmpresaPrecios`
- `feature/GuardarEventosBD`
- `feature/TestsEndpoints`
- `feature/IngestaValidada`
- `feature/interfaz`
- `fix/AplicandoGuardadoEventos`
- `fix/QuitarDSStore`
- `fix/x-Origen-Opcional`
- `refactor/EstructuraCarpetas`

La contribución es distribuida. Según los commits, Fran Torrós trabajó principalmente en ingesta inicial, webhook, persistencia y documentación; Álvaro Casanova en endpoints, pruebas, estructura e ingesta validada; Marc Joan Rodríguez en la interfaz, visualizaciones y resolución de integraciones; y Fran Perelló participó en integraciones. Esta descripción se basa en autoría y mensajes de commit, no pretende sustituir la explicación personal de cada miembro.

## Convenciones para la entrega

1. Crear una rama desde `main` actualizada.
2. Hacer cambios de una responsabilidad reconocible.
3. Ejecutar `python -m pytest -q` y `node --check frontend/app.js`.
4. Subir la rama y abrir PR hacia `main`.
5. Esperar CI en verde y solicitar al menos una revisión del equipo.
6. Resolver observaciones con commits adicionales, sin reescribir trabajo ajeno.
7. Fusionar y conservar la PR como evidencia de discusión y validación.

## Criterios de una PR aceptable

- Explica problema, solución, pruebas y riesgos.
- No incluye `.env`, `data/`, `.venv`, SQLite ni archivos del sistema.
- Mantiene documentación y comportamiento sincronizados.
- No fusiona si los tests fallan.
- Para cambios de datos, adjunta el manifiesto o una muestra con procedencia, no el dataset completo.

## Recomendación final

Proteger `main` para exigir PR y el check `CI / tests`. No borrar las ramas ni compactar el historial antes de la evaluación: las PR y los commits son parte de la evidencia solicitada.

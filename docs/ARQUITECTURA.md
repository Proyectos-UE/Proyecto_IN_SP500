# Arquitectura del sistema

## Vista de componentes

```mermaid
flowchart TB
    U["Usuario web"] --> F["Frontend HTML/CSS/JS"]
    F --> A["API FastAPI"]
    A --> D["DataStore en memoria"]
    A --> I["Inbox SQLite"]
    Y["Yahoo Finance + Wikipedia"] --> G["Proceso de ingesta"]
    G --> V["Versiones CSV publicadas"]
    V --> D
```

La misma aplicación FastAPI sirve el frontend y el contrato HTTP. La ingesta se ejecuta por separado: una caída o lentitud de Yahoo no bloquea las consultas ya publicadas.

## Flujo de publicación de datos

```mermaid
stateDiagram-v2
    [*] --> Staging: descargar o reanudar
    Staging --> Validacion: descarga completa
    Validacion --> Rechazada: cobertura o esquema inválido
    Validacion --> Publicada: validación correcta
    Publicada --> Activa: cambio atómico de current.json
    Rechazada --> [*]: conservar versión anterior
    Activa --> [*]: API recarga al detectar cambio
```

Cada ejecución deja un manifiesto con versión, fecha, fuentes, cobertura y rechazos. Se conservan las dos últimas versiones para poder volver atrás.

## Flujo del webhook

```mermaid
sequenceDiagram
    participant E as Emisor
    participant A as API
    participant B as Inbox SQLite
    E->>A: POST /verificacion + HMAC + x-origen
    A->>A: tamaño, firma y esquema
    A->>B: guardar por origen + event_id
    alt evento nuevo
        B-->>A: guardado
        A-->>E: 202 guardado
    else reenvío idéntico
        B-->>A: duplicado
        A-->>E: 202 duplicado
    else mismo id y otro contenido
        B-->>A: conflicto
        A-->>E: 409
    end
```

## Responsabilidades

| Componente | Responsabilidad | No hace |
|---|---|---|
| `frontend/` | Navegación, filtros, gráficos, comparación y exportación | No consulta Yahoo directamente |
| `api/` | Contrato REST, validación, lectura de datos y webhook | No ejecuta la ingesta |
| `ingesta/` | Descarga reanudable, validación, trazabilidad y publicación | No expone endpoints |
| `data/` | Versiones publicadas, puntero actual e inbox local | No se versiona completo |
| `tests/` | Verificación de API, inbox e ingesta | No depende de red ni de datos reales |

## Límites de confianza

- Internet y las fuentes de datos son externas y no confiables; la ingesta valida antes de publicar.
- El webhook se considera privado y exige HMAC-SHA256. `x-origen` identifica al emisor, pero no sustituye la firma.
- Los endpoints GET son públicos y registran el origen fijo `peticion-publica` asignado por el servidor.
- Los datos se muestran con fines académicos; no constituyen asesoramiento financiero.

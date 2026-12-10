# Propuesta de despliegue en AWS

Este diseño describe cómo se llevaría el proyecto a un entorno productivo. No pretende afirmar que la infraestructura esté desplegada. La aplicación actual usa CSV locales y SQLite; la propuesta conserva el comportamiento, pero sustituye la persistencia que impediría escalar.

## Diagrama

```mermaid
flowchart TB
    U["Usuario"] --> R["Route 53 + ACM"]
    R --> C["CloudFront + WAF"]
    C --> L["Application Load Balancer"]
    L --> E["ECS Fargate: FastAPI"]
    E --> P["RDS PostgreSQL"]
    E --> S["S3: versiones de datos"]
    T["EventBridge Scheduler"] --> J["ECS Task: ingesta"]
    J --> S
    M["Secrets Manager"] --> E
    G["GitHub Actions + OIDC"] --> Q["ECR"]
    Q --> E
    E --> W["CloudWatch"]
    J --> W
```

## Correspondencia con el proyecto

| Elemento actual | Servicio AWS | Motivo |
|---|---|---|
| Contenedor Docker | ECR + ECS Fargate | Ejecución administrada sin mantener servidores |
| Frontend servido por FastAPI | ALB + CloudFront | HTTPS, caché de estáticos y un solo origen |
| `WEBHOOK_SECRET` | Secrets Manager | Evita secretos en imagen, repositorio o variables visibles |
| CSV versionados | S3 con versionado | Almacenamiento durable, económico y auditable |
| `current.json` | Objeto de puntero en S3 | Publicación atómica mediante cambio del puntero |
| Ingesta manual | Tarea ECS programada por EventBridge | Actualización periódica y aislada de la API |
| SQLite | RDS PostgreSQL | Escrituras concurrentes, copias de seguridad y varias réplicas API |
| Logs locales | CloudWatch Logs y alarmas | Diagnóstico y alertas centralizadas |
| PR y tests | GitHub Actions con OIDC | CI/CD sin claves AWS de larga duración |

## Flujo de despliegue

1. Una PR ejecuta las 88 pruebas y la validación de JavaScript.
2. Al fusionar en `main`, GitHub Actions asume un rol AWS mediante OIDC.
3. Se construye la imagen, se etiqueta con el SHA del commit y se publica en ECR.
4. ECS crea una revisión de tarea y realiza un despliegue progresivo detrás del ALB.
5. El health check consulta `/health`; si falla, ECS revierte la sustitución.
6. Logs y métricas se envían a CloudWatch.

## Flujo de datos

La tarea programada descarga a un prefijo temporal de S3, valida esquema y cobertura, escribe el manifiesto y solo después actualiza el puntero de versión. La API carga la versión activa al iniciar y puede mantener una caché local. Si la ingesta falla, el puntero no cambia y la versión anterior continúa disponible.

## Cambios de código previos a producción

1. Crear una interfaz de repositorio para que `DataStore` pueda leer desde S3 además del disco.
2. Sustituir `Inbox` por una implementación PostgreSQL con la misma restricción única `(origen, event_id)`.
3. Separar dependencias de ejecución y desarrollo y ejecutar la imagen como usuario no privilegiado, ya contemplado en el Dockerfile.
4. Añadir migraciones de base de datos, límites de tasa, CORS explícito si el frontend se separa y pruebas de carga.
5. Definir IaC con Terraform o AWS CDK, presupuestos y alarmas de coste.

## Seguridad y coste

- Solo el ALB queda expuesto; tareas y RDS se sitúan en subredes privadas.
- WAF limita abuso y peticiones anómalas; Security Groups aplican mínimo privilegio.
- Secrets Manager rota la clave; IAM separa lectura de la API y escritura de la ingesta.
- S3 cifra con KMS, RDS cifra discos y las conexiones usan TLS.
- Para una demo académica se usaría una sola tarea Fargate y una base pequeña. En producción, mínimo dos tareas en zonas distintas y Multi-AZ según criticidad.

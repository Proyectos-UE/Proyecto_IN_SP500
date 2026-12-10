# Registro de decisiones técnicas

Las decisiones se documentan con su contexto y consecuencias para que puedan revisarse, no como si fueran soluciones universales.

## D-01. Separar ingesta y API

- **Decisión:** la API solo consume una versión publicada; Yahoo y Wikipedia se consultan desde un proceso separado.
- **Motivo:** la disponibilidad de la web no debe depender de una fuente lenta o limitada.
- **Consecuencia:** hay datos estables y consultas rápidas, a cambio de no ofrecer tiempo real.

## D-02. Publicar versiones completas de forma atómica

- **Decisión:** descargar en `staging`, validar, crear `published/<version>` y cambiar `current.json` al final.
- **Alternativa descartada:** sobrescribir directamente los CSV que lee la API.
- **Motivo:** una descarga interrumpida no debe dejar un dataset parcial visible.
- **Consecuencia:** se necesita espacio para versiones y una política de retención; se guardan las dos últimas.

## D-03. Validación proporcional al volumen

- **Decisión:** pandas vectorizado para aproximadamente 1,4 millones de precios y Pydantic para unas 500 filas de fundamentales.
- **Motivo:** mantener reglas explícitas sin penalizar el volumen grande con validación fila a fila.
- **Consecuencia:** existen dos implementaciones de reglas, cubiertas por pruebas y manifiestos de rechazo.

## D-04. CSV y memoria para la versión académica

- **Decisión:** conservar el intercambio en CSV y cargar índices por ticker en memoria.
- **Motivo:** formato inspeccionable, portable y suficiente para el alcance de clase.
- **Consecuencia:** el arranque consume memoria y el escalado exige S3/Parquet o base analítica si el volumen crece.

## D-05. Idempotencia del webhook

- **Decisión:** clave primaria `(origen, event_id)` y hash del contenido.
- **Motivo:** un reintento idéntico no duplica el evento; reutilizar el identificador con otro contenido se detecta como conflicto.
- **Consecuencia:** SQLite resuelve la demo con transacciones, pero debe cambiarse por PostgreSQL para varias instancias.

## D-06. Firma HMAC-SHA256

- **Decisión:** firmar los bytes exactos del cuerpo con un secreto compartido.
- **Motivo:** verificar integridad y autenticidad con una solución simple para emisores controlados.
- **Consecuencia:** emisor y servidor deben compartir y rotar la clave; en producción se almacenaría en Secrets Manager.

## D-07. GET públicos con origen asignado por el servidor

- **Decisión:** ignorar `x-origen` del visitante en consultas y registrar `peticion-publica`.
- **Motivo:** una cabecera libre no demuestra identidad y no debe contaminar el registro.
- **Consecuencia:** la versión actual no distingue visitantes individuales, una limitación aceptada y probada.

## D-08. Frontend sin framework

- **Decisión:** HTML, CSS, JavaScript y SVG nativos servidos por FastAPI.
- **Motivo:** despliegue sencillo, sin proceso de build y con control directo de la visualización.
- **Consecuencia:** `app.js` concentra más responsabilidades; si el producto crece convendría modularizar o adoptar un framework.

## D-09. Pruebas aisladas

- **Decisión:** pytest crea CSV y SQLite temporales y no llama a Internet.
- **Motivo:** resultados rápidos, deterministas y válidos en CI.
- **Consecuencia:** las 88 pruebas verifican lógica propia, pero no sustituyen una prueba periódica de integración con Yahoo.

## D-10. No versionar secretos ni dataset completo

- **Decisión:** `.env`, `data/` y bases locales quedan ignorados; solo puede versionarse una muestra con procedencia.
- **Motivo:** seguridad, tamaño y condiciones de uso de la fuente.
- **Consecuencia:** el evaluador debe recibir el `.env` y, si es viable, los datos por el canal de entrega indicado.

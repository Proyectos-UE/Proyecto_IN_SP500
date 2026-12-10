# Uso de inteligencia artificial

## Criterio de transparencia

La IA se ha utilizado como apoyo, no como fuente de verdad ni como sustituto de la revisión del equipo. No se atribuyen a IA cambios anteriores que el historial de Git no permite verificar. Si algún miembro utilizó otras herramientas durante el desarrollo, debe añadirlo antes de la entrega.

## Uso documentado en la preparación final

| Fecha | Herramienta | Parte del proyecto | Uso realizado | Verificación humana/técnica |
|---|---|---|---|---|
| 10-12-2026 | OpenAI Codex (GPT-5) | Repositorio completo | Auditoría de ramas, historial, estructura, configuración y coherencia documental | Contraste con código y `git log`; no se asumieron requisitos no demostrables |
| 10-12-2026 | OpenAI Codex (GPT-5) | Calidad | Interpretación del fallo inicial de dependencias y repetición en un entorno virtual limpio | Instalación desde `requirements.txt`; 88 pruebas superadas |
| 10-12-2026 | OpenAI Codex (GPT-5) | `docs/` | Borrador de arquitectura, decisiones, flujo Git, contrato de datos y AWS | Contenido contrastado con rutas, modelos, tests y manifiestos reales |
| 10-12-2026 | OpenAI Codex (GPT-5) | Infraestructura | Borrador de Dockerfile, Compose y CI | Compose validado; build de imagen exigido en CI; revisión del diff |

## Ejemplo de petición utilizada

> Trabaja sobre el repositorio del proyecto S&P 500 y prepara lo necesario para la entrega final: proyecto lógico, documentación del desarrollo y decisiones, uso de IA, diagramas y propuesta de despliegue en AWS.

La petición no se aceptó como especificación suficiente por sí sola. Se revisó el repositorio para distinguir lo implementado de lo propuesto y se etiquetó el despliegue AWS como diseño futuro, no como infraestructura existente.

## Qué partes no se delegaron a la IA

- La fuente de datos y sus resultados no fueron inventados ni sustituidos por datos generados.
- Las pruebas existentes determinan el comportamiento esperado; no se modificaron para ocultar fallos.
- La IA no decidió claves reales, credenciales ni datos de entrega.
- La documentación no afirma que AWS esté desplegado ni que el sistema ofrezca datos en tiempo real.

## Riesgos y mitigaciones

| Riesgo | Mitigación aplicada |
|---|---|
| Documentar funciones inexistentes | Lectura directa del código y ejecución de tests |
| Introducir código no comprendido | Cambios acotados, revisión por diff y PR |
| Exponer secretos | `.env` ignorado y solo `.env.example` versionado |
| Inventar el uso histórico de IA | Solo se registra el uso comprobable de la revisión final |
| Proponer una arquitectura desproporcionada | Separación entre demo académica y producción, con limitaciones explícitas |

## Declaración del equipo

Antes de fusionar, una persona del equipo debe revisar esta página y confirmar en la PR que comprende los cambios. Si hubo más usos de ChatGPT, Copilot, Gemini, Claude u otra herramienta, se deben añadir indicando fecha aproximada, parte afectada, objetivo y método de validación.

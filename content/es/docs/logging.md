---
title: Registros
description: Niveles de registro de Rapira, anulaciones por target, diagnósticos de PHP, registros de la aplicación, formatos y RUST_LOG.
---

Rapira escribe todos los registros en stderr: eventos del servidor, estado de los pools, eventos HTTP y gRPC, diagnósticos de PHP y mensajes de la aplicación. PHP envía sus diagnósticos a este registro cuando `error_log` en `php.ini` está vacío (el valor predeterminado).

El nivel predeterminado es `error`. Cambia `[log]` en `rapira.toml` o define `RUST_LOG` para ajustar la verbosidad.

## Niveles y formato

Configura el registro en stderr bajo `[log]` en `rapira.toml`:

```toml
[log]
level = "error"   # error, warn, info, debug o trace. Por defecto: error.
format = "plain"  # plain o json. Por defecto: plain.
```

`level` establece la verbosidad mínima en todos los targets (`error` es el más silencioso; `trace` registra todo). `format` elige líneas legibles de terminal o un objeto JSON por línea. Consulta [Configuración](/es/docs/configuration).

## Anulaciones por target {#per-target-overrides}

`[log.targets]` anula `level` para targets específicos:

```toml
[log]
level = "error"

[log.targets]
php = "debug"
http = "warn"
```

Las claves coinciden **por prefijo**, de modo que `h2` también coincide con `h2::codec` y `h2::proto`.

| Target | Cobertura |
| --- | --- |
| `rapira` | Arranque del servidor, estado del pool en `SIGUSR1`, ciclo de vida de workers, timeouts del watchdog, fallos de `Future` sin `await()`, apagado |
| `http` | Escuchas HTTP, procesamiento de cabeceras, archivos estáticos, apagado |
| `grpc` | Escuchas gRPC, fallos de transporte, apagado |
| `net` | Bucles de aceptación y errores de aceptación de escuchas (`EMFILE` y `ENFILE` en `error`, una vez cada 5 segundos mientras persistan; otros errores transitorios en `warn`) |
| `observability` | [Escucha de métricas y sondas](/es/docs/observability): escucha, drenaje, fallos |
| `otel` | [OpenTelemetry](/es/docs/opentelemetry/#monitoring): advertencias de ID de span PHP no válido y advertencias de vaciado en el apagado |
| `kv` | [Almacenamiento clave-valor](/es/docs/kv/#logging-and-shutdown): arranque de almacenamientos, advertencias de actualización de Sentinel y advertencias de apagado |
| `php` | Salida y diagnósticos de PHP |
| `app` | Registros de aplicación escritos con `\Rapira\log()` |

Rapira no escribe registros de acceso por petición. Las dependencias emiten registros bajo sus rutas de módulo en Rust, y se aplican las mismas reglas de prefijo.

## Diagnósticos de PHP

Rapira asigna los diagnósticos de PHP al target `php`:

| Diagnóstico | Nivel |
| --- | --- |
| Errores fatales: `E_ERROR`, `E_PARSE`, `E_CORE_ERROR`, `E_COMPILE_ERROR`, `E_USER_ERROR`, `E_RECOVERABLE_ERROR` | `error` |
| Advertencias: `E_WARNING`, `E_CORE_WARNING`, `E_COMPILE_WARNING`, `E_USER_WARNING` | `warn` |
| Avisos: `E_NOTICE`, `E_USER_NOTICE` | `info` |
| Obsolescencias: `E_DEPRECATED`, `E_USER_DEPRECATED` | `debug` |

Las obsolescencias usan `debug` para que las obsolescencias de dependencias no oculten advertencias y errores.

Cuando [`error_reporting`](https://www.php.net/manual/en/function.error-reporting.php) enmascara un diagnóstico, Rapira lo rebaja a `trace`:

```php
<?php
error_reporting(E_ALL & ~E_DEPRECATED & ~E_USER_DEPRECATED);
```

Define `level = "trace"` para registrar diagnósticos enmascarados. Si PHP no registra un diagnóstico, el modo Worker registra el último tras el arranque, tras cada petición y al salir. El modo Dispatcher comprueba solo cuando termina el script de entrada, y el modo Classic no registra diagnósticos enmascarados.

Los errores fatales permanecen en `error` incluso bajo `error_reporting(0)`. `E_CORE_ERROR` y `E_CORE_WARNING` ignoran las máscaras del script porque PHP los genera antes de que se ejecuten los scripts.

> [!NOTE]
> Rapira establece `display_errors = 0` y `log_errors = 1` por defecto para que PHP envíe diagnósticos al registro en lugar de a respuestas HTTP. Un ajuste en `php.ini` sobrescribe ambos valores predeterminados.

La salida de PHP fuera de una respuesta HTTP (como `echo` durante el arranque del modo Worker o cualquier `echo` en [modo Dispatcher](/es/docs/dispatcher)) se registra en `php` con nivel `info`. Define `php = "info"` bajo `[log.targets]` para mostrarla.

## Registro de aplicación

`\Rapira\log()` escribe en el target `app` en todos los modos de ejecución con un mensaje, un `\Rapira\LogLevel` opcional (por defecto `Info`) y un array de contexto opcional:

```php
<?php

\Rapira\log('order placed');
\Rapira\log('payment declined', \Rapira\LogLevel::Warning);
\Rapira\log('cache miss', \Rapira\LogLevel::Debug, ['key' => 'user:42', 'ttl' => 300]);
```

| Caso de `LogLevel` | Nivel de registro |
| --- | --- |
| `Error` | `error` |
| `Warning` | `warn` |
| `Info` | `info` |
| `Debug` | `debug` |
| `Trace` | `trace` |

Como el nivel predeterminado es `error`, define `app = "info"` bajo `[log.targets]` para registrar llamadas `Info`.

Rapira codifica el array de contexto como texto JSON en el campo `context`. En salida de registro JSON, `fields.context` es una cadena JSON, así que analízala en tu recolector de registros si es necesario:

```php
<?php

\Rapira\log('checkout failed', \Rapira\LogLevel::Error, [
    'order' => 41,
    'totals' => ['net' => 1250, 'tax' => 250],
]);
```

Como `json_encode()` convierte un `Throwable` en `{}`, Rapira expande automáticamente los valores `Throwable` de primer nivel. Los objetos expandidos incluyen clase, mensaje, código, archivo, línea y hasta cuatro excepciones `previous` sin traza de pila. Los valores `Throwable` anidados siguen codificándose como `{}`:

```php
<?php

try {
    $gateway->charge($order);
} catch (\Throwable $e) {
    \Rapira\log('charge failed', \Rapira\LogLevel::Error, ['exception' => $e]);
}
```

`\Rapira\log()` nunca lanza excepciones. Si `jsonSerialize()` lanza en un valor, Rapira escribe `null` para esa clave y conserva el resto.

## Formatos

Redirige stderr a un archivo o deja que tu gestor de servicios lo recoja. Consulta [En producción](/es/docs/deployment).

**`plain`** imprime líneas legibles con marca de tiempo, nivel, target y mensaje:

```text
2026-07-30T09:12:34.567890Z ERROR php: …
```

Los colores aparecen solo cuando stderr es un terminal. Define [`NO_COLOR`](https://no-color.org/) con cualquier valor no vacío para desactivar colores.

**`json`** imprime un objeto JSON sin colores por línea con `timestamp` RFC 3339 UTC en microsegundos, `level`, `target` y `fields`:

```text
{"timestamp":…,"level":"ERROR","fields":{"message":…},"target":…}
```

Rapira escapa los saltos de línea en los mensajes (como trazas de pila de PHP) para que cada registro permanezca en una sola línea.

## `RUST_LOG`

Define `RUST_LOG` para anular el filtro de registro sin editar `rapira.toml`:

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
RUST_LOG=info rapira serve rapira.toml
RUST_LOG=error,rapira=debug,php=info rapira serve rapira.toml
RUST_LOG=warn,rapira=trace,http=debug rapira serve rapira.toml
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
$env:RUST_LOG = "info"
rapira serve rapira.toml

$env:RUST_LOG = "error,rapira=debug,php=info"
rapira serve rapira.toml

Remove-Item Env:RUST_LOG
```
{{< /code-tab >}}
{{< /code-group >}}

Los targets omitidos de `RUST_LOG` no emiten nada. Por ejemplo, `RUST_LOG=php=info` oculta los errores de `rapira` y `http`; añade un nivel base sin nombre como `error,php=info` para conservar otros targets.

> [!WARNING]
> Un `RUST_LOG` no vacío **sustituye** completamente tanto `level` como `[log.targets]` (sin cambiar `format`). Elimina `RUST_LOG` o déjalo vacío para restaurar los filtros de `rapira.toml`.

<section class="faq-section">
<details class="faq-item">
<summary>¿Cómo serializa Rapira contextos de registro grandes o no UTF-8?</summary>
<div class="faq-answer">

Rapira normaliza una copia privada del array de contexto sin mutar los datos del llamador y luego la codifica con `JSON_PARTIAL_OUTPUT_ON_ERROR`. Los recursos, las cadenas UTF-8 no válidas, `NAN`, `INF`, `-INF`, los enums puros, los ciclos y los valores demasiado anidados se convierten en `null`. Otras claves permanecen intactas. Rapira no trunca arrays ni cadenas, así que registra identificadores en lugar de objetos grandes.

</div>
</details>
</section>

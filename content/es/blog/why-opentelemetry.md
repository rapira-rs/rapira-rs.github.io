---
title: "Por qué tu aplicación PHP necesita OpenTelemetry"
date: 2026-12-06
description: "Por qué importa el trazado distribuido en PHP, cómo exporta Rapira trazas OTLP nativas sin extensiones .so de APM de proveedores, y ejemplos de configuración y PHP listos para usar."
author: Rapira Team
image: /blog/why-opentelemetry/preview.jpg
imageDark: /blog/why-opentelemetry/preview-dark.jpg
---

Los registros recogen fallos individuales y las métricas muestran picos agregados de latencia. Ninguno sigue una petición a través del proxy, el worker de PHP, la consulta a la base de datos y la API descendente. El trazado distribuido de OpenTelemetry conecta cada salto bajo un único contexto W3C `traceparent` para que veas dónde se consumió el tiempo.

Rapira integra el trazado de OpenTelemetry directamente en el servidor Rust sobre el SDK oficial de OpenTelemetry para Rust (`0.33.1`). El trazado permanece desactivado por defecto con cero sobrecarga en tiempo de ejecución hasta que activas `[otel]` o defines variables de entorno `OTEL_*`.

> [!NOTE]
> El trazado nativo con OpenTelemetry está disponible en Rapira `v0.11.0` y versiones posteriores.

## Prescinde de las extensiones `.so` de APM de proveedores

No necesitas extensiones de PHP independientes de Datadog (`ddtrace.so`) o New Relic (`newrelic.so`) para trazar aplicaciones en Rapira. Activa `[otel]` en `rapira.toml` para enviar trazas OTLP estándar (`http/protobuf`, `http/json` o `grpc`). Exporta directamente a Datadog, New Relic, Honeycomb, Grafana Cloud, Jaeger o a un OpenTelemetry Collector.

- **Cero acoplamiento con la ABI de PHP y menor uso de RAM:** Un único `BatchSpanProcessor` compartido en Rust atiende a todos los hilos worker HTTP y gRPC sin cargar ni recompilar extensiones ZTS `.so` por worker entre actualizaciones de PHP.
- **Sin E/S de sockets bloqueante en los workers de PHP:** Los hilos de PHP permanecen centrados en atender peticiones mientras el runtime de E/S en Rust agrupa en lotes y exporta los spans de forma asíncrona.
- **Sin dependencia de un proveedor:** Cambia de backend de observabilidad actualizando `endpoint` y una cabecera sin tocar el código PHP ni las compilaciones de contenedores.
- **Baja sobrecarga medida:** En benchmarks del dispatcher HTTP con 4 workers fijados (`582,876 req/s` desactivado), los spans del host añaden un `2.42%` de sobrecarga de rendimiento con `OTEL_TRACES_SAMPLER=always_off` (`0%` registrado). El peor caso con un muestreo del `100%` (`always_on`) añade un `4.20%`, y el muestreo por proporción permanece entre esos dos límites.

## Configura `[otel]` en `rapira.toml`

Añade `[otel]` junto a `[http]` o `[grpc]` en `rapira.toml`:

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "index.php"

[otel]
endpoint = "http://127.0.0.1:4318"
protocol = "http/protobuf"
service_name = "orders-api"
```

La sección `[otel]` admite solo cuatro claves: `endpoint`, `protocol` (`"http/protobuf"`, `"http/json"` o `"grpc"`), `service_name` y `[otel.headers]`. Las variables de entorno estándar `OTEL_*` configuran el muestreo (`OTEL_TRACES_SAMPLER`, `OTEL_TRACES_SAMPLER_ARG`), el procesamiento por lotes (`OTEL_BSP_*`), la compresión (`OTEL_EXPORTER_OTLP_COMPRESSION`) y las cabeceras (`OTEL_EXPORTER_OTLP_HEADERS`, que se combinan con las claves de `[otel.headers]` y sobrescriben las coincidentes).

Cuando OpenTelemetry está activo, Rapira crea automáticamente spans `SpanKind::Server` para peticiones HTTP, gRPC, gRPC-Web y Connect. El host sustituye el `traceparent` entrante por su propio contexto de span (`-01` cuando está muestreado o `-00` cuando no está muestreado) mientras conserva `tracestate` y `baggage`.

## Envía trazas a Datadog, New Relic y colectores OTLP

Apunta `[otel]` a tu colector o al endpoint OTLP de tu proveedor. Pasa las credenciales en `OTEL_EXPORTER_OTLP_HEADERS` desde tu gestor de secretos.

### Datadog

La ingesta OTLP directa de Datadog admite únicamente `http/protobuf` y `http/json` (usa un Datadog Agent local en `http://127.0.0.1:4317` para `grpc`). Define la URL base de tu sitio y pasa `dd-api-key`:

```toml
[otel]
endpoint = "https://otlp.datadoghq.com"   # Usa otlp.datadoghq.eu para EU1, o otlp.us3/us5/ap1.datadoghq.com.
protocol = "http/protobuf"
service_name = "orders-api"
```

```bash
OTEL_EXPORTER_OTLP_HEADERS="dd-api-key=<DATADOG_API_KEY>" \
rapira serve rapira.toml
```

Añade `,compute_stats=true` a `OTEL_EXPORTER_OTLP_HEADERS` (por ejemplo, `OTEL_EXPORTER_OTLP_HEADERS="dd-api-key=<DATADOG_API_KEY>,compute_stats=true"`) si quieres que la ingesta directa de Datadog genere métricas de trazas.

### New Relic

New Relic acepta `http/protobuf` (recomendado a través de internet pública) y `grpc` en `https://otlp.nr-data.net` (EE. UU.) o `https://otlp.eu01.nr-data.net` (UE) con la cabecera `api-key`:

```toml
[otel]
endpoint = "https://otlp.nr-data.net"
protocol = "http/protobuf"
service_name = "orders-api"
```

```bash
OTEL_EXPORTER_OTLP_HEADERS="api-key=<NEW_RELIC_LICENSE_KEY>" \
rapira serve rapira.toml
```

### OpenTelemetry Collector, Jaeger, Honeycomb y Grafana Cloud

Para un OpenTelemetry Collector local o Jaeger v2, define `endpoint = "http://127.0.0.1:4318"` con `protocol = "http/protobuf"`. Usa `http://127.0.0.1:4317` cuando exportes con `protocol = "grpc"`.

- **Honeycomb:** Usa `endpoint = "https://api.honeycomb.io"` (o `https://api.eu1.honeycomb.io` para la UE) con `OTEL_EXPORTER_OTLP_HEADERS="x-honeycomb-team=<HONEYCOMB_API_KEY>"`.
- **Grafana Cloud:** Usa `http/protobuf` con `endpoint = "https://otlp-gateway-prod-<region>.grafana.net/otlp/v1/traces"` y `OTEL_EXPORTER_OTLP_HEADERS="Authorization=Basic%20<base64(instance_id:api_token)>"`. Incluye `/v1/traces` porque Rapira lo añade automáticamente solo para rutas TOML vacías o `/`.

## Controla el muestreo de trazas

Define `OTEL_TRACES_SAMPLER` en el entorno del servidor para controlar cuántas peticiones registra y exporta Rapira. Si no está definida, OpenTelemetry Rust SDK `0.33.1` usa `parentbased_always_on` por defecto:

- **`parentbased_always_on` (por defecto):** Sigue el indicador de muestreo de `traceparent` cuando llega en la petición y muestrea el `100%` de las peticiones raíz sin `traceparent`.
- **`always_on`:** Registra y exporta el `100%` de los spans, escribe `-01` en el `traceparent` saliente e ignora las cabeceras entrantes no muestreadas (`-00`). Este modo produce la mayor carga de CPU y exportación OTLP.
- **`always_off`:** Registra el `0%` de los spans y omite los atributos del span y la exportación OTLP. Rapira sigue generando los identificadores de traza y span y escribe `-00` en el `traceparent` saliente.
- **`parentbased_traceidratio`:** Sigue el indicador entrante de `traceparent` y muestrea una fracción fija de las peticiones raíz definida por `OTEL_TRACES_SAMPLER_ARG` (`0.0` a `1.0`). Por ejemplo, `0.1` registra el `10%` de las trazas raíz y mantiene la sobrecarga entre `always_off` y `always_on`.

En servicios en producción con tráfico elevado, añade muestreo por proporción y compresión gzip junto con la cabecera de tu proveedor antes de iniciar Rapira:

```bash
OTEL_TRACES_SAMPLER=parentbased_traceidratio \
OTEL_TRACES_SAMPLER_ARG=0.1 \
OTEL_EXPORTER_OTLP_COMPRESSION=gzip \
OTEL_EXPORTER_OTLP_HEADERS="<HEADER_NAME>=<API_KEY>" \
rapira serve rapira.toml
```

## Emite spans hijos desde PHP

Instala [`rapira/opentelemetry`](https://github.com/rapira-rs/sdk-php) para conectar el SDK oficial de OpenTelemetry para PHP con el servidor Rapira:

```bash
composer require rapira/opentelemetry
```

Para configurar el SDK de OpenTelemetry para PHP automáticamente mediante variables de entorno, activa la autocarga del SDK dentro de `[http.pool.env]` (o `[grpc.pool.env]`):

```toml
[http.pool.env]
OTEL_PHP_AUTOLOAD_ENABLED = "true"
OTEL_TRACES_EXPORTER = "rapira"
OTEL_PHP_TRACES_PROCESSOR = "simple"
OTEL_PROPAGATORS = "tracecontext,baggage"
OTEL_TRACES_SAMPLER = "parentbased_always_on"
OTEL_METRICS_EXPORTER = "none"
OTEL_LOGS_EXPORTER = "none"
```

Las variables del grupo de workers se aplican solo a los workers de PHP y no sobrescriben `OTEL_TRACES_EXPORTER` en el proceso Rust principal. Fija `OTEL_PROPAGATORS` y `OTEL_TRACES_SAMPLER` para que PHP lea el `traceparent` del host y no muestree dos veces las trazas cuando el host usa `traceidratio`. La autocarga del SDK inicializa únicamente el SDK de OpenTelemetry. Para obtener spans automáticos de frameworks o bases de datos, instala la extensión ZTS `opentelemetry` (consulta [Extensiones de PHP](/es/docs/php-extensions/)) y los paquetes `open-telemetry/opentelemetry-auto-*` correspondientes.

> [!WARNING]
> **Modo Worker: crea los proveedores del SDK antes del bucle de peticiones**
>
> El SDK crea sus proveedores en el primer uso y registra una función de shutdown que los detiene. En modo Worker, Rapira ejecuta una [función de shutdown](/es/docs/worker/#shutdown-functions) registrada dentro del handler al final de esa petición. Si el SDK se usa por primera vez en el handler, PHP deja de exportar spans después de la primera petición. Llama a `Globals::tracerProvider()` antes del bucle:
>
> ```php
> \OpenTelemetry\API\Globals::tracerProvider();
>
> while (\Rapira\handle_request($handler)) {
> }
> ```

Cuando crees spans manualmente, configura `SimpleSpanProcessor` con `RapiraSpanExporter` y `ParentBased`. Extrae el contexto W3C entrante con `HeadersGetter::instance()`, compatible con `$_SERVER` (Classic y Worker), `$exchange->getRequest()->headers` (HTTP Dispatcher) y `$call->getContext()->metadata` (gRPC):

```php
<?php

require __DIR__ . '/vendor/autoload.php';

use OpenTelemetry\API\Trace\Propagation\TraceContextPropagator;
use OpenTelemetry\API\Trace\SpanKind;
use OpenTelemetry\SDK\Trace\Sampler\AlwaysOnSampler;
use OpenTelemetry\SDK\Trace\Sampler\ParentBased;
use OpenTelemetry\SDK\Trace\SpanProcessor\SimpleSpanProcessor;
use OpenTelemetry\SDK\Trace\TracerProvider;
use Rapira\Sdk\OpenTelemetry\Propagation\HeadersGetter;
use Rapira\Sdk\OpenTelemetry\RapiraSpanExporter;

$tracerProvider = TracerProvider::builder()
    ->addSpanProcessor(new SimpleSpanProcessor(new RapiraSpanExporter()))
    ->setSampler(new ParentBased(new AlwaysOnSampler()))
    ->build();

$tracer = $tracerProvider->getTracer('orders.db', '1.0.0');

// Pasa $_SERVER (Classic/Worker), $exchange->getRequest()->headers (HTTP Dispatcher)
// o $call->getContext()->metadata (gRPC / gRPC-Web / Connect).
$parent = TraceContextPropagator::getInstance()->extract($_SERVER, HeadersGetter::instance());

$span = $tracer->spanBuilder('db.select.orders')
    ->setParent($parent)
    ->setSpanKind(SpanKind::KIND_CLIENT)
    ->setAttribute('db.system.name', 'postgresql')
    ->setAttribute('order.id', 42)
    ->startSpan();
$scope = $span->activate();
try {
    // Ejecuta aquí consultas a la base de datos o llamadas a APIs externas.
} finally {
    $scope->detach();
    $span->end();
}
```

`ParentBased` sigue automáticamente la decisión de muestreo enviada en `traceparent` sin analizar la cabecera manualmente. `SimpleSpanProcessor` envía los spans muestreados y finalizados mediante `RapiraSpanExporter` hacia `Rapira\OpenTelemetry\export_span()`, que nunca bloquea ni lanza excepciones (y no hace nada si OpenTelemetry está desactivado). Si la cola del host se llena o un span tiene un ID no válido, Rapira lo descarta e incrementa `rapira_otel_spans_dropped_total` en `[observability.metrics]`.

Consulta [Configuración](/es/docs/configuration/), [Métricas y comprobaciones de estado](/es/docs/observability/) y [Registros](/es/docs/logging/) para conocer otros ajustes relacionados del servidor.

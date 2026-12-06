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
> El trazado nativo con OpenTelemetry se incluye en Rapira `v0.11.0` ([`rapira-rs/rapira#53`](https://github.com/rapira-rs/rapira/issues/53)).

## Prescinde de las extensiones `.so` de APM de proveedores

No necesitas extensiones de PHP independientes de Datadog (`ddtrace.so`) o New Relic (`newrelic.so`) para trazar aplicaciones en Rapira. Activa `[otel]` en `rapira.toml` para enviar trazas OTLP estándar (`http/protobuf`, `http/json` o `grpc`). Exporta directamente a Datadog, New Relic, Honeycomb, Grafana Cloud, Jaeger o a un OpenTelemetry Collector.

- **Cero acoplamiento con la ABI de PHP y menor uso de RAM:** Un único `BatchSpanProcessor` compartido en Rust atiende a todos los hilos worker HTTP y gRPC sin cargar ni recompilar extensiones ZTS `.so` por worker entre actualizaciones de PHP.
- **Sin E/S de sockets bloqueante en los workers de PHP:** Los hilos de PHP permanecen centrados en atender peticiones mientras el runtime de E/S en Rust agrupa en lotes y exporta los spans de forma asíncrona.
- **Sin dependencia de un proveedor:** Cambia de backend de observabilidad actualizando `endpoint` y una cabecera sin tocar el código PHP ni las compilaciones de contenedores.
- **Baja sobrecarga medida:** En benchmarks del dispatcher HTTP con 4 workers fijados (`575,416 req/s` desactivado), los spans del host añaden un `2.63%` de sobrecarga de rendimiento con `OTEL_TRACES_SAMPLER=always_off` y un `10.18%` con un muestreo del `100%` (`always_on`).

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

Añade `,compute_stats=true` a `OTEL_EXPORTER_OTLP_TRACES_HEADERS` si quieres que la ingesta directa de Datadog genere métricas de trazas.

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

En servicios en producción con tráfico elevado, añade muestreo por proporción y compresión gzip antes de iniciar Rapira:

```bash
OTEL_TRACES_SAMPLER=parentbased_traceidratio \
OTEL_TRACES_SAMPLER_ARG=0.1 \
OTEL_EXPORTER_OTLP_COMPRESSION=gzip \
OTEL_EXPORTER_OTLP_HEADERS="api-key=<KEY>" \
rapira serve rapira.toml
```

## Emite spans hijos desde PHP

Los workers de PHP reciben la cabecera `traceparent` actualizada en `$_SERVER['HTTP_TRACEPARENT']` (Classic y Worker), `$exchange->getRequest()->headers['traceparent'][0]` (HTTP Dispatcher) o `$call->getContext()->metadata->values('traceparent')[0]` (gRPC). Comprueba el indicador de muestreo `-01` y envía spans hijos mediante `Rapira\OpenTelemetry\export_span()`:

```php
<?php

use Rapira\OpenTelemetry\Scope;
use Rapira\OpenTelemetry\Trace\Event;
use Rapira\OpenTelemetry\Trace\Span;
use Rapira\OpenTelemetry\Trace\SpanKind;
use Rapira\OpenTelemetry\Trace\Status;
use Rapira\OpenTelemetry\Trace\StatusCode;
use function Rapira\OpenTelemetry\export_span;

$parts = explode('-', $_SERVER['HTTP_TRACEPARENT'] ?? '');

// Emite spans hijos solo cuando el host muestreó la traza (-01).
if (count($parts) === 4 && $parts[3] === '01') {
    $startNs = (int) round(microtime(true) * 1_000_000_000);
    $startMono = hrtime(true);

    // Ejecuta aquí consultas a la base de datos o llamadas a APIs externas.
    $eventNs = $startNs + (hrtime(true) - $startMono);
    $endNs = $startNs + (hrtime(true) - $startMono);

    export_span(new Span(
        traceId: $parts[1],
        spanId: bin2hex(random_bytes(8)),
        parentSpanId: $parts[2],
        name: 'db.select.orders',
        kind: SpanKind::Client,
        startTime: $startNs,
        endTime: $endNs,
        scope: new Scope('orders.db', '1.0.0'),
        status: new Status(StatusCode::Ok),
        attributes: ['db.system.name' => 'postgresql', 'order.id' => 42],
        events: [new Event('query.completed', $eventNs)],
    ));
}
```

`export_span()` nunca bloquea ni lanza excepciones para objetos `Span` válidos, y pasa a ser una operación sin efecto cuando OpenTelemetry está desactivado. Si pasas un ID no válido o la cola acotada de `BatchSpanProcessor` se llena, Rapira descarta el span de forma segura. Cada descarte incrementa `rapira_otel_spans_dropped_total` en `[observability.metrics]`.

Consulta [Configuración](/es/docs/configuration/), [Métricas y comprobaciones de estado](/es/docs/observability/) y [Registros](/es/docs/logging/) para conocer otros ajustes relacionados del servidor, o sigue [`rapira-rs/rapira#53`](https://github.com/rapira-rs/rapira/issues/53) para ver los detalles de implementación.

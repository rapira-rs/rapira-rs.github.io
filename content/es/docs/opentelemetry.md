---
title: OpenTelemetry
description: "Configura la exportación nativa OTLP de trazas OpenTelemetry en Rapira: ajustes de [otel], variables de entorno OTEL_*, propagación W3C, exportación de spans en PHP y proveedores de observabilidad."
---

Rapira incluye trazado distribuido nativo de OpenTelemetry basado en el SDK oficial de OpenTelemetry para Rust (`0.33.1`). Un único `BatchSpanProcessor` asíncrono compartido exporta trazas por OTLP (`http/protobuf`, `http/json` o `grpc`) para HTTP, gRPC, gRPC-Web, Connect y llamadas PHP a `Rapira\OpenTelemetry\export_span()`.

OpenTelemetry está desactivado por defecto sin sobrecarga en tiempo de ejecución. Usar un único exportador compartido en el host evita el consumo de memoria por worker de las extensiones PHP de APM y elimina la E/S de sockets bloqueante de los workers de PHP.

> [!NOTE]
> El trazado nativo con OpenTelemetry está disponible en Rapira `v0.11.0` y versiones posteriores.

## Activar OpenTelemetry {#enabling}

Añade `[otel]` junto a `[http]` o `[grpc]` en `rapira.toml`:

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "index.php"

[otel]
endpoint = "http://127.0.0.1:4318"
protocol = "http/protobuf"
service_name = "my-php-app"
```

Un archivo de configuración con solo `[otel]` hace fallar el arranque; configura `[http]` o `[grpc]` en el mismo archivo. Consulta [La sección `[otel]`](/es/docs/configuration/#otel) para ver el esquema TOML.

Rapira activa o desactiva OpenTelemetry al arrancar según estas reglas:

- **Desactivación explícita:** `OTEL_SDK_DISABLED=true` o `OTEL_TRACES_EXPORTER=none` desactiva OpenTelemetry incluso cuando `[otel]` está presente. Los valores válidos (ASCII sin distinguir mayúsculas/minúsculas) son `"true"` o `"false"` para `OTEL_SDK_DISABLED` y `"otlp"` o `"none"` para `OTEL_TRACES_EXPORTER`; cualquier otro valor que no esté en blanco hace fallar el arranque.
- **Sección TOML presente:** Añadir `[otel]` (incluso una tabla `[otel]` vacía) activa OpenTelemetry salvo que una variable de desactivación lo deshabilite.
- **Activación por entorno:** Sin `[otel]`, definir `OTEL_TRACES_EXPORTER=otlp`, `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` o `OTEL_EXPORTER_OTLP_ENDPOINT` con un valor que no esté en blanco activa OpenTelemetry.
- **Desactivado por defecto:** Cuando `[otel]` y las variables de entorno de activación están ausentes, OpenTelemetry permanece desactivado y las cabeceras de traza entrantes pasan a PHP sin cambios.

## Configuración y variables de entorno `OTEL_*` {#configuration}

La tabla `[otel]` acepta solo cuatro claves: `endpoint`, `protocol`, `service_name` y `[otel.headers]`. Rapira rechaza cualquier clave desconocida bajo `[otel]` al arrancar. Configura el muestreo, el agrupamiento en lotes, la compresión, los timeouts de exportación, los límites de spans y los atributos de recurso mediante variables de entorno `OTEL_*` estándar.

Los valores en `rapira.toml` interactúan con las variables de entorno de esta manera:

- **Endpoint:** `otel.endpoint` anula `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` y `OTEL_EXPORTER_OTLP_ENDPOINT`.
- **Protocolo:** `otel.protocol` anula `OTEL_EXPORTER_OTLP_TRACES_PROTOCOL` y `OTEL_EXPORTER_OTLP_PROTOCOL`. Los valores admitidos son `"http/protobuf"` (por defecto), `"http/json"` y `"grpc"`.
- **Nombre del servicio:** `otel.service_name` anula `OTEL_SERVICE_NAME` y `service.name` en `OTEL_RESOURCE_ATTRIBUTES`. Cuando los tres están sin definir, el SDK establece `service.name` en `unknown_service:<executable>` (normalmente `unknown_service:rapira`). Cuando `otel.service_name` está sin definir y tanto `OTEL_SERVICE_NAME` como `OTEL_RESOURCE_ATTRIBUTES` definen `service.name`, `OTEL_RESOURCE_ATTRIBUTES` tiene prioridad en OpenTelemetry Rust SDK `0.33.1`.
- **Cabeceras:** `[otel.headers]` se combina con `OTEL_EXPORTER_OTLP_TRACES_HEADERS` (o `OTEL_EXPORTER_OTLP_HEADERS` cuando `OTEL_EXPORTER_OTLP_TRACES_HEADERS` está sin definir). Cuando ambos definen el mismo nombre de cabecera, la variable de entorno anula `[otel.headers]`.

`otel.endpoint` en `rapira.toml` exige una URL `http://` o `https://` con un host. Para `http/protobuf` y `http/json`, Rapira añade `/v1/traces` solo cuando la ruta de la URL está vacía o es `/`; las rutas que no son raíz permanecen sin cambios. Para `grpc`, Rapira elimina una `/` final cuando la consulta y el fragmento están vacíos.

Cuando `otel.endpoint` está sin definir, `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` usa su URL completa sin cambios, y `OTEL_EXPORTER_OTLP_ENDPOINT` añade `/v1/traces` para protocolos HTTP. Cuando no hay ningún endpoint configurado, el SDK usa por defecto `http://localhost:4318/v1/traces` para HTTP y `http://localhost:4317` para gRPC.

Los exportadores HTTP usan TLS para endpoints `https://` y TCP plano para endpoints `http://` usando el almacén de certificados del sistema. Para `grpc`, Rapira siempre activa TLS con el almacén de certificados del sistema en endpoints `https://`. En endpoints de entorno sin esquema, Rapira activa TLS salvo que la variable `INSECURE` activa sea `"true"`: `OTEL_EXPORTER_OTLP_TRACES_INSECURE` anula a `OTEL_EXPORTER_OTLP_INSECURE` siempre que esté definida (incluso si está vacía o es `"false"`). Los endpoints gRPC `http://` planos, los endpoints de entorno `unix:` o `unix://` y el valor predeterminado `http://localhost:4317` no usan TLS. Rapira no lee `OTEL_EXPORTER_OTLP_CERTIFICATE`, `OTEL_EXPORTER_OTLP_CLIENT_CERTIFICATE` ni `OTEL_EXPORTER_OTLP_CLIENT_KEY`; añade las CAs raíz privadas al almacén de confianza del sistema operativo.

Las variables específicas de señal `OTEL_EXPORTER_OTLP_TRACES_*` anulan las variables genéricas `OTEL_EXPORTER_OTLP_*`:

| Variable | Por defecto | Significado |
| --- | --- | --- |
| `OTEL_SDK_DISABLED` | `false` | Define `"true"` para desactivar OpenTelemetry incluso cuando `[otel]` está presente. |
| `OTEL_TRACES_EXPORTER` | sin definir | Define `"otlp"` para activar sin `[otel]`, o `"none"` para desactivar. |
| `OTEL_EXPORTER_OTLP_ENDPOINT` / `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` | `http://localhost:4318/v1/traces` (`http/*`), `http://localhost:4317` (`grpc`) | URL base o específica de señal del collector cuando `otel.endpoint` está sin definir. |
| `OTEL_EXPORTER_OTLP_PROTOCOL` / `OTEL_EXPORTER_OTLP_TRACES_PROTOCOL` | `"http/protobuf"` | Protocolo de transporte (`"http/protobuf"`, `"http/json"` o `"grpc"`) cuando `otel.protocol` está sin definir. |
| `OTEL_EXPORTER_OTLP_HEADERS` / `OTEL_EXPORTER_OTLP_TRACES_HEADERS` | vacío | Cabeceras de metadatos `key=value` separadas por comas (valores codificados para URL); anula `[otel.headers]` en claves coincidentes. |
| `OTEL_EXPORTER_OTLP_INSECURE` / `OTEL_EXPORTER_OTLP_TRACES_INSECURE` | `false` | Define `"true"` para desactivar TLS en endpoints `grpc` de entorno sin esquema (`OTEL_EXPORTER_OTLP_TRACES_INSECURE` anula a `OTEL_EXPORTER_OTLP_INSECURE` siempre que esté definida). |
| `OTEL_EXPORTER_OTLP_COMPRESSION` / `OTEL_EXPORTER_OTLP_TRACES_COMPRESSION` | sin definir | Compresión de la carga útil (`"gzip"`, `"zstd"` o `"none"`). |
| `OTEL_EXPORTER_OTLP_TIMEOUT` / `OTEL_EXPORTER_OTLP_TRACES_TIMEOUT` | `10000` | Timeout de petición HTTP o gRPC de exportación OTLP en milisegundos. |
| `OTEL_SERVICE_NAME` | sin definir | Define `service.name` cuando `otel.service_name` está sin definir. |
| `OTEL_RESOURCE_ATTRIBUTES` | sin definir | Atributos de recurso `key=value` separados por comas, como `deployment.environment.name=production`. |
| `OTEL_TRACES_SAMPLER` | `"parentbased_always_on"` | Muestreador exacto sensible a mayúsculas/minúsculas: `always_on`, `always_off`, `traceidratio`, `parentbased_always_on`, `parentbased_always_off` o `parentbased_traceidratio`. |
| `OTEL_TRACES_SAMPLER_ARG` | `1.0` | Probabilidad de muestreo (`0.0` a `1.0`) para `traceidratio` y `parentbased_traceidratio`. |
| `OTEL_BSP_SCHEDULE_DELAY` | `5000` | Retardo máximo en milisegundos antes de exportar un lote. |
| `OTEL_BSP_MAX_QUEUE_SIZE` | `2048` | Máximo de spans en cola en memoria antes de que `BatchSpanProcessor` descarte spans nuevos. |
| `OTEL_BSP_MAX_EXPORT_BATCH_SIZE` | `512` | Máximo de spans enviados en un lote de exportación (limitado a `OTEL_BSP_MAX_QUEUE_SIZE`). |
| `OTEL_BSP_EXPORT_TIMEOUT` | `30000` | Plazo de exportación del procesador por lotes en milisegundos. |
| `OTEL_BSP_MAX_CONCURRENT_EXPORTS` | `1` | Máximo de tareas asíncronas de exportación concurrentes en `BatchSpanProcessor`. |
| `OTEL_SPAN_ATTRIBUTE_COUNT_LIMIT` | `128` | Máximo de atributos registrados en cada span HTTP o gRPC del host. |
| `OTEL_SPAN_EVENT_COUNT_LIMIT` | `128` | Máximo de eventos registrados en cada span del host. |
| `OTEL_SPAN_LINK_COUNT_LIMIT` | `128` | Máximo de enlaces registrados en cada span del host. |

Define las variables `OTEL_*` en el entorno del proceso del servidor antes de iniciar `rapira serve`. No las pongas en `[http.pool.env]` ni en `[grpc.pool.env]` porque el runtime del host las lee antes de que arranquen los pools de workers:

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
OTEL_TRACES_SAMPLER=parentbased_traceidratio \
OTEL_TRACES_SAMPLER_ARG=0.1 \
OTEL_EXPORTER_OTLP_COMPRESSION=gzip \
OTEL_RESOURCE_ATTRIBUTES=deployment.environment.name=production,service.version=1.4.0 \
rapira serve rapira.toml
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
$env:OTEL_TRACES_SAMPLER = "parentbased_traceidratio"
$env:OTEL_TRACES_SAMPLER_ARG = "0.1"
$env:OTEL_EXPORTER_OTLP_COMPRESSION = "gzip"
$env:OTEL_RESOURCE_ATTRIBUTES = "deployment.environment.name=production,service.version=1.4.0"
rapira serve rapira.toml
```
{{< /code-tab >}}
{{< /code-group >}}

### Muestreo de trazas {#sampling}

Define `OTEL_TRACES_SAMPLER` en el entorno del servidor para controlar qué peticiones registra y exporta Rapira. Si no está definida o no se reconoce, OpenTelemetry Rust SDK `0.33.1` usa `parentbased_always_on` por defecto.

| Muestreador | `traceparent` entrante | Peticiones raíz (sin `traceparent`) | Comportamiento |
| --- | --- | --- | --- |
| `parentbased_always_on` (por defecto) | Sigue `-01` o `-00` | Muestrea el `100%` | Registra las trazas muestreadas y escribe `-01` o `-00` en el `traceparent` saliente. |
| `parentbased_always_off` | Sigue `-01` o `-00` | Registra el `0%` | Registra solo las peticiones que llegan con un padre remoto muestreado (`-01`). |
| `parentbased_traceidratio` | Sigue `-01` o `-00` | Muestrea la fracción de `OTEL_TRACES_SAMPLER_ARG` | Muestrea una fracción fija de las peticiones raíz (por ejemplo `0.1` para un `10%`). |
| `always_on` | Ignora el indicador del padre | Muestrea el `100%` | Registra y exporta el `100%` de los spans y escribe `-01`, incluso cuando la cabecera entrante es `-00`. |
| `always_off` | Ignora el indicador del padre | Registra el `0%` | Omite los atributos del span y la exportación OTLP, pero sigue generando los IDs y escribiendo `-00` en el `traceparent` saliente. |
| `traceidratio` | Ignora el indicador del padre | Muestrea la fracción de `OTEL_TRACES_SAMPLER_ARG` | Muestrea una fracción fija de todas las peticiones por ID de traza sin tener en cuenta el indicador entrante del padre. |

`always_on` genera la mayor carga de CPU y exportación OTLP porque Rapira registra y exporta cada span. `always_off` no registra ningún span del host (`RapiraSpanExporter` con `ParentBased` descarta padres no muestreados, mientras que las llamadas directas a `Rapira\OpenTelemetry\export_span()` omiten el muestreo del host), de modo que el muestreo por proporción en producción como `parentbased_traceidratio` con `OTEL_TRACES_SAMPLER_ARG=0.1` mantiene la sobrecarga entre esos dos límites. Si `OTEL_TRACES_SAMPLER_ARG` no está definida o no es válida, los muestreadores por proporción vuelven a `1.0` (`100%`).

## Proveedores de observabilidad {#providers}

Configura el exportador OTLP nativo de Rapira en lugar de cargar extensiones PHP `.so` de proveedores como `newrelic.so` o `ddtrace.so`. Un único `BatchSpanProcessor` del host envía lotes de forma asíncrona en el runtime de E/S del servidor. Este diseño evita la sobrecarga de memoria de extensiones por worker e impide E/S de sockets bloqueante hacia el collector dentro de los hilos worker de PHP.

> [!TIP]
> Pasa las claves API en `OTEL_EXPORTER_OTLP_HEADERS` o `OTEL_EXPORTER_OTLP_TRACES_HEADERS` desde tu gestor de secretos en lugar de guardar secretos en `rapira.toml`.

### OpenTelemetry Collector {#provider-otel-collector}

Apunta Rapira a un OpenTelemetry Collector local o sidecar por `http/protobuf` (puerto `4318`) o `grpc` (puerto `4317`):

```toml
[otel]
endpoint = "http://127.0.0.1:4318"
protocol = "http/protobuf"
service_name = "my-php-app"
```

Para `grpc` sobre TCP plano, define `endpoint = "http://127.0.0.1:4317"` y `protocol = "grpc"`. OpenTelemetry Collector `v0.104.0` y versiones posteriores enlazan `localhost` por defecto. Cuando ejecutes el Collector en otro contenedor o pod, configura su receptor `otlp` para enlazar `0.0.0.0:4318` o `0.0.0.0:4317`.

### New Relic {#provider-new-relic}

New Relic acepta OTLP sobre HTTPS en `https://otlp.nr-data.net` (EE. UU.) o `https://otlp.eu01.nr-data.net` (UE) con la cabecera `api-key`. Usa `http/protobuf` por Internet pública, o `grpc` en el puerto `443` o `4317`:

```toml
[otel]
endpoint = "https://otlp.nr-data.net"
protocol = "http/protobuf"
service_name = "my-php-app"

# O pon api-key en OTEL_EXPORTER_OTLP_HEADERS en lugar de [otel.headers].
# [otel.headers]
# api-key = "<NEW_RELIC_LICENSE_KEY>"
```

Inicia el servidor con tu clave New Relic Ingest License en `OTEL_EXPORTER_OTLP_HEADERS`:

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
OTEL_EXPORTER_OTLP_HEADERS="api-key=<NEW_RELIC_LICENSE_KEY>" \
rapira serve rapira.toml
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
$env:OTEL_EXPORTER_OTLP_HEADERS = "api-key=<NEW_RELIC_LICENSE_KEY>"
rapira serve rapira.toml
```
{{< /code-tab >}}
{{< /code-group >}}

Si configuras `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` sin `[otel].endpoint`, incluye `/v1/traces` (por ejemplo `https://otlp.nr-data.net/v1/traces`).

### Datadog {#provider-datadog}

Envía trazas OTLP a un Datadog Agent local (configurado con `otlp_config.receiver.protocols` en `datadog.yaml`) por `http/protobuf` (`http://127.0.0.1:4318`) o `grpc` (`http://127.0.0.1:4317`).

La ingesta OTLP directa de Datadog admite solo `http/protobuf` y `http/json` (no `grpc`). Configura la URL de tu sitio de Datadog y pasa tu cabecera `dd-api-key`:

```toml
[otel]
endpoint = "https://otlp.datadoghq.com"
protocol = "http/protobuf"
service_name = "my-php-app"
```

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
OTEL_EXPORTER_OTLP_HEADERS="dd-api-key=<DATADOG_API_KEY>" \
rapira serve rapira.toml
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
$env:OTEL_EXPORTER_OTLP_HEADERS = "dd-api-key=<DATADOG_API_KEY>"
rapira serve rapira.toml
```
{{< /code-tab >}}
{{< /code-group >}}

Usa la URL base de tu sitio de Datadog: `https://otlp.datadoghq.com` (US1), `https://otlp.us3.datadoghq.com` (US3), `https://otlp.us5.datadoghq.com` (US5), `https://otlp.datadoghq.eu` (EU1) o `https://otlp.ap1.datadoghq.com` (AP1). Añade `,compute_stats=true` a `OTEL_EXPORTER_OTLP_HEADERS` (por ejemplo `OTEL_EXPORTER_OTLP_HEADERS="dd-api-key=<DATADOG_API_KEY>,compute_stats=true"`) si quieres que la ingesta directa de Datadog calcule métricas de trazas.

### Honeycomb {#provider-honeycomb}

Honeycomb acepta `http/protobuf` o `grpc` en `https://api.honeycomb.io` (EE. UU.) o `https://api.eu1.honeycomb.io` (UE) con la cabecera `x-honeycomb-team`:

```toml
[otel]
endpoint = "https://api.honeycomb.io"
protocol = "http/protobuf"
service_name = "my-php-app"
```

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
OTEL_EXPORTER_OTLP_HEADERS="x-honeycomb-team=<HONEYCOMB_API_KEY>" \
rapira serve rapira.toml
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
$env:OTEL_EXPORTER_OTLP_HEADERS = "x-honeycomb-team=<HONEYCOMB_API_KEY>"
rapira serve rapira.toml
```
{{< /code-tab >}}
{{< /code-group >}}

Los Environments modernos de Honeycomb enrutan trazas usando `service.name`. Para `grpc`, define `endpoint = "https://api.honeycomb.io:443"` y `protocol = "grpc"`. Las cuentas Classic también requieren la cabecera `x-honeycomb-dataset`.

### Grafana Cloud y Tempo {#provider-grafana-cloud}

La pasarela OTLP directa de Grafana Cloud acepta `http/protobuf` sobre HTTPS (ejecuta Grafana Alloy o un OpenTelemetry Collector localmente cuando exportes por `grpc`). Rapira añade `/v1/traces` a `otel.endpoint` solo cuando la ruta de la URL está vacía o es `/`. Incluye `/v1/traces` después de `/otlp` en `rapira.toml`:

```toml
[otel]
endpoint = "https://otlp-gateway-prod-us-central-0.grafana.net/otlp/v1/traces"
protocol = "http/protobuf"
service_name = "my-php-app"
```

Sustituye `prod-us-central-0` por la región de tu stack de Grafana Cloud. Pasa `Basic%20<base64(instance_id:api_token)>` en `OTEL_EXPORTER_OTLP_HEADERS`:

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
OTEL_EXPORTER_OTLP_HEADERS="Authorization=Basic%20$(printf '%s:%s' '<INSTANCE_ID>' '<API_TOKEN>' | base64 | tr -d '\n')" \
rapira serve rapira.toml
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
$pair = "<INSTANCE_ID>:<API_TOKEN>"
$b64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($pair))
$env:OTEL_EXPORTER_OTLP_HEADERS = "Authorization=Basic%20$b64"
rapira serve rapira.toml
```
{{< /code-tab >}}
{{< /code-group >}}

Si omites `otel.endpoint` y defines `OTEL_EXPORTER_OTLP_ENDPOINT` como `https://otlp-gateway-prod-us-central-0.grafana.net/otlp`, el exportador añade `/v1/traces` automáticamente. Para Tempo autohospedado, apunta `endpoint` a tu escucha OTLP de Tempo o del Collector (`4318` para HTTP o `4317` para gRPC).

### Jaeger {#provider-jaeger}

Jaeger v2 recibe OTLP de forma nativa en el puerto `4318` (`http/protobuf` o `http/json`) y el puerto `4317` (`grpc`):

```toml
[otel]
endpoint = "http://127.0.0.1:4317"
protocol = "grpc"
service_name = "my-php-app"
```

## Spans de servidor del host y propagación de contexto W3C {#host-spans}

Cuando OpenTelemetry está activado, Rapira extrae las cabeceras W3C `traceparent` y `tracestate` entrantes. El host inicia un span `SpanKind::Server` bajo el ámbito `rapira` (Semantic Conventions `1.42.0`).

Antes de invocar a PHP, Rapira sustituye cualquier cabecera `traceparent` entrante por el contexto del span del host activo (`00-<trace_id>-<host_span_id>-01` cuando está muestreado, o `-00` cuando no está muestreado). Las cabeceras `tracestate` y `baggage` del cliente pasan sin cambios. Las peticiones no muestreadas omiten el registro de atributos del span y la exportación, pero siguen reenviando la cabecera `traceparent` `-00`. Cuando OpenTelemetry está desactivado, las cabeceras del cliente pasan a PHP sin cambios.

Lee las cabeceras propagadas en PHP según el modo de pool:

| Protocolo / Modo | `traceparent` | `tracestate` / `baggage` |
| --- | --- | --- |
| HTTP Classic y Worker | `$_SERVER['HTTP_TRACEPARENT']` | `$_SERVER['HTTP_TRACESTATE']`, `$_SERVER['HTTP_BAGGAGE']` |
| HTTP Dispatcher | `$exchange->getRequest()->headers['traceparent'][0]` | `$exchange->getRequest()->headers['tracestate']`, `$exchange->getRequest()->headers['baggage']` |
| gRPC / gRPC-Web / Connect | `$call->getContext()->metadata->values('traceparent')[0]` | `$call->getContext()->metadata->values('tracestate')`, `$call->getContext()->metadata->values('baggage')` |

### Spans de servidor HTTP {#http-spans}

Rapira crea un span de servidor por cada petición HTTP analizada, incluidas las respuestas de `[http.static]` y los rechazos a nivel de host `400`, `408`, `413`, `500`, `502` y `503`. Rapira no traza bytes de red no analizables rechazados antes del análisis HTTP ni peticiones de `[observability]` (`/metrics`, `/livez`, `/readyz`).

El nombre del span es el método HTTP canónico (`GET`, `HEAD`, `POST`, `PUT`, `DELETE`, `CONNECT`, `OPTIONS`, `TRACE`, `PATCH` o `QUERY`), o `"HTTP"` para cualquier otro método. Los atributos registrados incluyen `http.request.method`, `http.request.method_original` (para métodos no canónicos), `http.response.status_code`, `url.scheme`, `url.path`, `url.query` y `network.protocol.version`. Rapira también registra `server.address`, `server.port`, `client.address`, `client.port` (omitido en sockets Unix) y `user_agent.original`. Rapira exporta `url.query` literalmente sin ocultación ni opción para desactivarlo, así que mantén los secretos fuera de las cadenas de consulta o límpialos en un OpenTelemetry Collector.

Las respuestas con estado de `500` a `599` definen `error.type` con la cadena de estado y marcan el span como `Error`. Las respuestas de `100` a `499` dejan el estado del span en `Unset`. Los fallos de conexión, stream y escritura finalizan el span como `Error` con `error.type` establecido en `stream_aborted`, `write_timeout`, `response_write_error`, `connection_replaced`, `connection_closed` o `client_disconnected`.

### Spans de servidor gRPC, gRPC-Web y Connect {#grpc-spans}

Rapira crea un span de servidor por cada llamada unaria y server-streaming despachada a PHP. Rapira no traza `grpc.health.v1.Health`, reflexión (`grpc.reflection.v1` y `v1alpha`), rutas desconocidas, rechazos de interceptores (como `[grpc.auth]`) ni llamadas de streaming no admitidas.

El nombre del span es `rpc.method` sin barra inicial (por ejemplo `example.v1.Echo/Echo`). Los atributos registrados son `rpc.system.name` (`"grpc"` para gRPC y gRPC-Web, `"connectrpc"` para Connect), `rpc.method` y `rpc.response.status_code`. Rapira también registra `server.address`, `server.port`, `client.address` y `client.port` al usar TCP.

Los códigos de error `Unknown`, `DeadlineExceeded`, `Unimplemented`, `Internal`, `Unavailable` y `DataLoss` definen `error.type` y marcan el span como `Error`. `OK` y los códigos de error del lado del cliente (`Canceled`, `InvalidArgument`, `NotFound`, `AlreadyExists`, `PermissionDenied`, `ResourceExhausted`, `FailedPrecondition`, `Aborted`, `OutOfRange`, `Unauthenticated`) dejan el estado del span en `Unset`. Cuando un cliente se desconecta antes de completarse, Rapira finaliza el span con `DEADLINE_EXCEEDED` (estado `Error`) si venció el plazo de la llamada, o con `CANCELLED` (`Unset`) en caso contrario.

## Exportar spans desde PHP {#php-api}

Instala [`rapira/opentelemetry`](https://github.com/rapira-rs/sdk-php) para conectar el SDK oficial de OpenTelemetry para PHP (`open-telemetry/sdk`) con el `BatchSpanProcessor` del host:

```bash
composer require rapira/opentelemetry
```

Para configurar el SDK de OpenTelemetry para PHP automáticamente mediante variables de entorno, activa el autocargador del SDK dentro de `[http.pool.env]` o `[grpc.pool.env]` en `rapira.toml`:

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

Los workers heredan el entorno `OTEL_*` del host. Fija `OTEL_TRACES_EXPORTER = "rapira"` para que el SDK no envíe spans directamente por OTLP saltándose el host. Fija `OTEL_PROPAGATORS = "tracecontext,baggage"` para que PHP lea el `traceparent` del host en lugar de `none`, `b3` o `jaeger`. Fija `OTEL_TRACES_SAMPLER = "parentbased_always_on"` para que un muestreador `traceidratio` del host no muestree dos veces las trazas de PHP. `OTEL_SERVICE_NAME` y `OTEL_RESOURCE_ATTRIBUTES` no tienen efecto en PHP porque el host es dueño del `Resource`. `OTEL_SDK_DISABLED=true` también desactiva el trazado en PHP, y los límites de spans o atributos (`OTEL_SPAN_*`, `OTEL_ATTRIBUTE_*`) pueden heredarse sin problema.

Las variables `[*.pool.env]` del grupo de workers se aplican solo dentro de los workers PHP y no sobrescriben `OTEL_TRACES_EXPORTER` en el proceso Rust principal. El autocargador del SDK inicializa únicamente el SDK de OpenTelemetry. Para obtener spans automáticos de frameworks o bases de datos, instala la extensión ZTS `opentelemetry` (consulta [Extensiones de PHP](/es/docs/php-extensions/)) y los paquetes `open-telemetry/opentelemetry-auto-*` correspondientes.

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

Cuando instrumentes código de aplicación directamente, usa `SimpleSpanProcessor` con `RapiraSpanExporter` y `ParentBased`. Extrae el contexto entrante con `HeadersGetter::instance()`, compatible con `$_SERVER` (Classic y Worker), `$exchange->getRequest()->headers` (HTTP Dispatcher), arrays de cabeceras PSR-7 y `$call->getContext()->metadata` (gRPC):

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

$tracer = $tracerProvider->getTracer('app.tracing', '1.0.0');

// Pasa $_SERVER (Classic/Worker), $exchange->getRequest()->headers (HTTP Dispatcher)
// o $call->getContext()->metadata (gRPC / gRPC-Web / Connect).
$parent = TraceContextPropagator::getInstance()->extract($_SERVER, HeadersGetter::instance());

$span = $tracer->spanBuilder('app.checkout')
    ->setParent($parent)
    ->setSpanKind(SpanKind::KIND_INTERNAL)
    ->setAttribute('order.id', 'ord-42')
    ->setAttribute('tags', ['fast', 'eu'])
    ->startSpan();
$scope = $span->activate();
try {
    // Ejecuta aquí el trabajo de la aplicación.
    $span->addEvent('payment.authorized', ['provider' => 'stripe']);
} finally {
    $scope->detach();
    $span->end();
}
```

En el lado PHP, `parentbased_always_on`, `parentbased_always_off` y `parentbased_traceidratio` siguen la decisión `-01` o `-00` enviada en `traceparent`. Usa siempre `SimpleSpanProcessor` (`OTEL_PHP_TRACES_PROCESSOR=simple`), ya que el host Rapira agrupa en lotes los spans de todos los hilos worker.

### API de bajo nivel del runtime {#php-low-level-api}

Por debajo de `RapiraSpanExporter`, la API integrada `Rapira\OpenTelemetry` expone una función y siete tipos de valor y enums de solo lectura:

| Símbolo | Firma / Casos |
| --- | --- |
| `Rapira\OpenTelemetry\export_span` | `export_span(Trace\Span $span): void` |
| `Rapira\OpenTelemetry\Scope` | `new Scope(string $name, ?string $version = null, ?string $schemaUrl = null, array $attributes = [])` |
| `Rapira\OpenTelemetry\Trace\Span` | `new Span(string $traceId, string $spanId, ?string $parentSpanId, string $name, SpanKind $kind, int $startTime, int $endTime, Scope $scope, Status $status = new Status(), array $attributes = [], array $events = [], array $links = [], bool $parentIsRemote = false, string $traceState = '', int $droppedAttributesCount = 0, int $droppedEventsCount = 0, int $droppedLinksCount = 0)` |
| `Rapira\OpenTelemetry\Trace\SpanKind` | `Internal`, `Server`, `Client`, `Producer`, `Consumer` |
| `Rapira\OpenTelemetry\Trace\Status` | `new Status(StatusCode $code = StatusCode::Unset, string $description = '')` |
| `Rapira\OpenTelemetry\Trace\StatusCode` | `Unset`, `Ok`, `Error` |
| `Rapira\OpenTelemetry\Trace\Event` | `new Event(string $name, int $time, array $attributes = [], int $droppedAttributesCount = 0)` |
| `Rapira\OpenTelemetry\Trace\Link` | `new Link(string $traceId, string $spanId, int $traceFlags = 0, bool $isRemote = false, string $traceState = '', array $attributes = [], int $droppedAttributesCount = 0)` |

El host aplica estas reglas al normalizar y encolar spans de PHP:

- **Marcas de tiempo:** `$startTime`, `$endTime` y `Event::$time` usan nanosegundos enteros desde el epoch Unix. Los valores negativos se acotan a `0`.
- **Validación de ID:** `$traceId` requiere 32 dígitos hexadecimales en minúsculas y `$spanId` requiere 16 dígitos hexadecimales en minúsculas, ambos distintos de cero. Los IDs no válidos o todo ceros descartan el span, registran una advertencia en `otel` e incrementan `rapira_otel_spans_dropped_total`. Un `$parentSpanId` no válido o todo ceros registra una advertencia y convierte el span en un span raíz. Los IDs de `Link` no válidos descartan solo ese enlace (se permiten IDs de enlace todo ceros).
- **Muestreo y límites:** `export_span()` envía spans directamente con el indicador de muestreado (`0x01`), omitiendo los muestreadores del host y `OTEL_SPAN_*_COUNT_LIMIT`. `RapiraSpanExporter` y `ParentBased` filtran automáticamente las trazas no muestreadas antes de llamar a `export_span()`. Rapira exporta `Status::$description` solo cuando `$code === StatusCode::Error`.
- **Sin bloqueo y sin excepciones:** Las discordancias de tipo en constructores PHP o `export_span()` lanzan `\TypeError`. Para cualquier objeto `Span`, `export_span()` nunca bloquea y nunca lanza excepciones. Cuando OpenTelemetry está desactivado, retorna sin efecto (no-op). Cuando la cola de lotes está llena, descarta el span e incrementa `rapira_otel_spans_dropped_total`.
- **Atributos:** Las listas homogéneas de base 0 de `bool`, `int`, `float` (incluida la mezcla de `int` y `float`) o `string` se exportan como arrays OTLP nativos. Los arrays asociativos, dispersos, anidados o mixtos se codifican como cadenas JSON (`NAN`, `INF` y `-INF` se convierten en cadenas). Establecer el valor de un atributo en `null` elimina cualquier clave anterior con el mismo nombre normalizado sin incrementar `droppedAttributesCount`. Los objetos, recursos, arrays cíclicos, arrays anidados más allá de profundidad 63 y grafos de más de 65536 nodos descartan ese atributo e incrementan `droppedAttributesCount`. Los bytes UTF-8 no válidos se convierten en `U+FFFD`.

Añade [`rapira_otel.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira_otel.stub.php) y [`rapira.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira.stub.php) a tu proyecto para obtener autocompletado en el IDE.

## Monitorización, registros y apagado {#monitoring}

- **Métrica de spans descartados:** Cuando tanto `[observability.metrics]` como OpenTelemetry están activados, `/metrics` expone el contador `rapira_otel_spans_dropped_total` (sin etiquetas). Cuenta los spans de PHP rechazados por IDs no válidos y los spans muestreados del host o de PHP descartados cuando la cola acotada de `BatchSpanProcessor` está llena. Consulta [Métricas y comprobaciones de estado](/es/docs/observability/).
- **Target de registro:** Las advertencias de OpenTelemetry (IDs de span de PHP no válidos y timeouts de vaciado en el apagado) se registran bajo el target `otel` con nivel `warn`. Consulta [Registros](/es/docs/logging/#per-target-overrides).
- **Vaciado en el apagado:** Cuando los workers de PHP se detienen, Rapira envía los spans en cola, incluido el último lote incompleto. Si la cola está llena, solo el hilo de apagado espera a que haya espacio. Rapira espera a que terminen todas las exportaciones en curso hasta que venza el plazo de apagado del servidor. El límite de `[server].stop_timeout_secs` (por defecto, `30` segundos) incluye el tiempo de drenaje de las conexiones. Si el plazo vence durante el drenaje, Rapira termina sin esperar a las exportaciones.

> [!TIP]
> Define `OTEL_TRACES_SAMPLER=parentbased_traceidratio` y `OTEL_TRACES_SAMPLER_ARG=0.1` en servicios de producción con alto tráfico. El muestreo reduce el riesgo de descartes por cola llena; monitoriza `rapira_otel_spans_dropped_total` en `/metrics`.

<section class="faq-section">
<details class="faq-item">
<summary>¿Exporta Rapira métricas o registros de OpenTelemetry por OTLP?</summary>
<div class="faq-answer">

No. Rapira exporta únicamente trazas distribuidas por OTLP. Usa `[observability.metrics]` para métricas de Prometheus y `[log]` para registros en stderr.

</div>
</details>
<details class="faq-item">
<summary>¿Recargar Rapira con SIGUSR2 o SIGHUP recarga la configuración de [otel]?</summary>
<div class="faq-answer">

No. Las señales de recarga reciclan solo los workers de PHP. Reinicia Rapira tras cambiar `[otel]` en `rapira.toml` o las variables de entorno `OTEL_*`.

</div>
</details>
<details class="faq-item">
<summary>¿Por qué Grafana Cloud devuelve 404 cuando se configura en [otel].endpoint?</summary>
<div class="faq-answer">

Rapira añade `/v1/traces` a `otel.endpoint` solo cuando la ruta de la URL está vacía o es `/`. Como Grafana Cloud usa `/otlp`, define `endpoint = "https://otlp-gateway-prod-<region>.grafana.net/otlp/v1/traces"` en `rapira.toml`, o usa `OTEL_EXPORTER_OTLP_ENDPOINT` sin `otel.endpoint`.

</div>
</details>
</section>

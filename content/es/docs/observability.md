---
title: Métricas y comprobaciones de estado
description: "La escucha [observability]: endpoints /livez, /readyz y /metrics, sondas de Kubernetes, scrapes de Prometheus y referencia de métricas."
---

La sección `[observability]` inicia un hilo dedicado sin PHP (`rapira-obs`) que sirve sondas de estado y métricas de Prometheus a partir de los contadores de los pools en proceso. Consulta [Modelo de procesos](/es/docs/process-model). En Windows, `[observability]` admite únicamente direcciones TCP (no se admiten sockets `unix:`).

## Activar los endpoints

Añade `[observability]` y al menos una subtabla (`metrics` o `probes`) junto a `[http]` o `[grpc]`:

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "index.php"

[observability]
listen = "127.0.0.1:9180"

[observability.metrics]   # GET /metrics

[observability.probes]    # GET /livez y GET /readyz
```

Ninguna subtabla acepta claves. Usa una dirección `listen` distinta de `[http]` y `[grpc]`. Consulta [La sección `[observability]`](/es/docs/configuration#observability).

Inicia el servidor. Después consulta cada endpoint:

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
curl -i http://127.0.0.1:9180/livez
curl -i http://127.0.0.1:9180/readyz
curl http://127.0.0.1:9180/metrics
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
curl.exe -i http://127.0.0.1:9180/livez
curl.exe -i http://127.0.0.1:9180/readyz
curl.exe http://127.0.0.1:9180/metrics
```
{{< /code-tab >}}
{{< /code-group >}}

Los eventos de la escucha se registran bajo el target `observability`. Consulta [Registros](/es/docs/logging).

## Endpoints

La escucha atiende HTTP/1.1 sin cifrar con solo estos endpoints:

| Petición | Activado por | Estado | Cuerpo |
| --- | --- | --- | --- |
| `GET /livez` | `[observability.probes]` | Siempre `200` | `ok` |
| `GET /readyz` | `[observability.probes]` | `200` o `503` | `ok`, o una línea `pool <name>: no ready worker` por cada pool no listo |
| `GET /metrics` | `[observability.metrics]` | `200` | Formato de texto de Prometheus |

Todos los demás métodos, rutas desconocidas y rutas de subtablas desactivadas devuelven `404` con cuerpo vacío. Las respuestas de sondas usan `text/plain; charset=utf-8` con saltos de línea finales; `/metrics` usa `text/plain; version=0.0.4; charset=utf-8`.

## Liveness y readiness

`/livez` devuelve `200` siempre que el servidor responde y se detiene durante el apagado.

`/readyz` comprueba cada pool PHP activado (`http`, después `grpc`). Un pool está listo cuando al menos un worker está `idle` o `active`; los workers en `starting` y `draining` no cuentan. `/readyz` devuelve `503` cuando:

- Los workers siguen arrancando (en los modos Worker y Dispatcher, el script de entrada aún no terminó de arrancar).
- Los arranques del script de entrada están fallando sin ningún worker listo (los workers reintentan con espera y pasan a listos en cuanto un arranque tiene éxito).
- Todos los workers de un pool están drenando.

Durante una recarga, `/readyz` devuelve `503` mientras todos los workers de un pool reciclan e inicializan la aplicación nueva (incluidos pools de un único worker). Devuelve `200` en cuanto al menos un worker está listo. Si la aplicación nueva falla al arrancar, `/readyz` permanece en `503` hasta que un arranque tenga éxito. Consulta [Señales](/es/docs/process-model#signals).

Al inicio del apagado, la escucha de observabilidad deja de aceptar nuevas conexiones (las conexiones keep-alive existentes reciben `503` durante el drenaje). Si un worker alcanza `max_boot_failures` antes de que su pool atienda ninguna unidad, Rapira sale con código `70`. Consulta [Códigos de salida](/es/docs/cli#exit-codes).

### Sondas de Kubernetes

Como kubelet sondea la IP del pod, enlaza `:9180` en lugar de loopback y no expongas el puerto en un Service:

```toml
[observability]
listen = ":9180"

[observability.probes]
```

```yaml
containers:
  - name: app
    image: registry.example.com/app:latest
    livenessProbe:
      httpGet:
        path: /livez
        port: 9180
      periodSeconds: 10
    readinessProbe:
      httpGet:
        path: /readyz
        port: 9180
      periodSeconds: 5
```

## Métricas de Prometheus

Haz scrape de `/metrics` desde un servidor Prometheus en el mismo host (o sustituye `127.0.0.1` por una dirección privada accesible):

```yaml
scrape_configs:
  - job_name: rapira
    static_configs:
      - targets: ["127.0.0.1:9180"]
```

La etiqueta `pool` es `http` o `grpc`. Una unidad de trabajo es un exchange HTTP o una llamada gRPC:

| Métrica | Tipo | Etiquetas | Significado |
| --- | --- | --- | --- |
| `rapira_workers` | gauge | `pool`, `state` | Workers por estado (`starting`, `idle`, `active`, `draining`). |
| `rapira_workers_configured` | gauge | `pool` | Valor `workers` configurado para el pool. |
| `rapira_requests_total` | counter | `pool` | Unidades atendidas por un worker o rechazadas por el host. |
| `rapira_requests_failed_total` | counter | `pool` | Unidades que el host no pudo completar (llamadas perdidas o rechazos por saturación de cola). |
| `rapira_requests_failed_on_full_queue_total` | counter | `pool` | Unidades rechazadas después de que la cola del pool permaneciera llena durante 30 segundos. |
| `rapira_requests_queued` | gauge | `pool` | Unidades esperando en la cola del pool. |
| `rapira_script_restarts_total` | counter | `pool` | Reciclajes de aplicación en hilos worker (`max_requests`, recargas o errores fatales). |
| `rapira_build_info` | gauge | `version`, `php_version` | Versiones de Rapira y del PHP enlazado (valor siempre `1`). |
| `rapira_otel_spans_dropped_total` | counter | ninguna | Spans de OpenTelemetry descartados por IDs no válidos o una cola de lotes llena. |

`rapira_otel_spans_dropped_total` aparece solo cuando [OpenTelemetry](/es/docs/opentelemetry/#monitoring) está activado. Los contadores de peticiones miden únicamente el trabajo del pool PHP. Excluyen el tráfico atendido antes del despacho a PHP, como archivos estáticos, peticiones HTTP mal formadas, rechazos de autenticación gRPC, JSON no válido, comprobaciones de salud y reflexión. Una llamada gRPC completada con `fail()` cuenta como atendida, no como fallo del host, y los errores posteriores de conversión a Connect JSON no incrementan `rapira_requests_failed_total`. No uses `rapira_requests_failed_total` para contar estados gRPC distintos de OK.

Los contadores se reinician solo al reiniciar el servidor. Los scrapes leen memoria en proceso sin tocar `/proc`.

## Seguridad

Los endpoints de observabilidad no tienen autenticación ni TLS, y `/metrics` expone las versiones de Rapira y PHP además de los conteos del pool. Enlaza a loopback o a una dirección de red privada (`:port` enlaza todas las interfaces IPv4). En Linux y macOS, un socket `unix:` usa modo `0666`, así que restringe el acceso mediante los permisos de su directorio padre.

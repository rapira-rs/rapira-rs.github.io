---
title: Metrics and health checks
description: "The [observability] listener: /livez, /readyz, and /metrics endpoints, Kubernetes probes, Prometheus scrapes, and metric reference."
---

The `[observability]` section starts a dedicated non-PHP thread (`rapira-obs`) serving health probes and Prometheus metrics from in-process pool counters. See [Process model](/docs/process-model). On Windows, `[observability]` supports TCP addresses only (`unix:` sockets are unsupported).

## Enabling the endpoints

Add `[observability]` and at least one sub-table (`metrics` or `probes`) alongside `[http]` or `[grpc]`:

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "index.php"

[observability]
listen = "127.0.0.1:9180"

[observability.metrics]   # GET /metrics

[observability.probes]    # GET /livez and GET /readyz
```

Neither sub-table accepts keys. Use a `listen` address distinct from `[http]` and `[grpc]`. See [The `[observability]` section](/docs/configuration#observability).

Start the server. Then query each endpoint:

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

Listener events log under the `observability` target. See [Logging](/docs/logging).

## Endpoints

The listener serves plain HTTP/1.1 with only these endpoints:

| Request | Enabled by | Status | Body |
| --- | --- | --- | --- |
| `GET /livez` | `[observability.probes]` | Always `200` | `ok` |
| `GET /readyz` | `[observability.probes]` | `200` or `503` | `ok`, or one `pool <name>: no ready worker` line per unready pool |
| `GET /metrics` | `[observability.metrics]` | `200` | Prometheus text format |

All other methods, unknown paths, and disabled sub-table paths return `404` with an empty body. Probe responses use `text/plain; charset=utf-8` with trailing newlines; `/metrics` uses `text/plain; version=0.0.4; charset=utf-8`.

## Liveness and readiness

`/livez` returns `200` whenever the server responds and stops during shutdown.

`/readyz` checks each enabled PHP pool (`http`, then `grpc`). A pool is ready when at least one worker is `idle` or `active`; `starting` and `draining` workers do not count. `/readyz` returns `503` when:

- Workers are still starting (in Worker and Dispatcher modes, the entry script has not finished booting).
- Entry script boots are failing with no ready worker (workers retry with backoff and become ready once a boot succeeds).
- Every worker in a pool is draining.

During a reload, `/readyz` returns `503` while every worker in a pool recycles and boots the new app (including single-worker pools). It returns `200` once at least one worker is ready. If the new app fails to boot, `/readyz` stays `503` until a boot succeeds. See [Signals](/docs/process-model#signals).

At the start of shutdown, the observability listener stops accepting new connections (existing keep-alive connections receive `503` during drain). If a worker hits `max_boot_failures` before its pool serves any unit, Rapira exits with code `70`. See [Exit codes](/docs/cli#exit-codes).

### Kubernetes probes

Because kubelet probes the pod IP, bind `:9180` instead of loopback and do not expose the port on a Service:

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

## Prometheus metrics

Scrape `/metrics` from a Prometheus server on the same host (or replace `127.0.0.1` with a reachable private address):

```yaml
scrape_configs:
  - job_name: rapira
    static_configs:
      - targets: ["127.0.0.1:9180"]
```

The `pool` label is `http` or `grpc`. One unit of work is one HTTP exchange or gRPC call:

| Metric | Type | Labels | Meaning |
| --- | --- | --- | --- |
| `rapira_workers` | gauge | `pool`, `state` | Workers per state (`starting`, `idle`, `active`, `draining`). |
| `rapira_workers_configured` | gauge | `pool` | Configured `workers` count for the pool. |
| `rapira_requests_total` | counter | `pool` | Units handled by a worker or refused by the host. |
| `rapira_requests_failed_total` | counter | `pool` | Units the host could not complete (lost calls or queue-saturation refusals). |
| `rapira_requests_failed_on_full_queue_total` | counter | `pool` | Units rejected after the pool queue stayed full for 30 seconds. |
| `rapira_requests_queued` | gauge | `pool` | Units waiting in the pool queue. |
| `rapira_script_restarts_total` | counter | `pool` | App recycles on worker threads (`max_requests`, reloads, or fatal errors). |
| `rapira_build_info` | gauge | `version`, `php_version` | Rapira and linked PHP versions (value always `1`). |
| `rapira_otel_spans_dropped_total` | counter | none | OpenTelemetry spans dropped due to invalid IDs or a full batch queue. |

`rapira_otel_spans_dropped_total` appears only when [OpenTelemetry](/docs/opentelemetry/#monitoring) is enabled. Request counters track PHP pool work only. They exclude traffic handled before PHP dispatch, such as static files, malformed HTTP requests, gRPC auth rejections, invalid JSON, health checks, and reflection. A completed gRPC `fail()` counts as handled, not as a host failure, and later Connect JSON conversion errors do not increment `rapira_requests_failed_total`. Do not use `rapira_requests_failed_total` to count non-OK gRPC statuses.

Counters reset only on server restart. Scrapes read in-process memory without touching `/proc`.

## Security

Observability endpoints have no authentication or TLS, and `/metrics` exposes Rapira and PHP versions plus pool counts. Bind to loopback or a private network address (`:port` binds all IPv4 interfaces). On Linux and macOS, a `unix:` socket uses mode `0666`, so restrict access via its parent directory permissions.

---
title: Process model
description: The Rapira single-process architecture, ZTS PHP worker threads, pool size, recycling, watchdog, and signals.
---

Rapira runs one server process for all enabled protocols. The process owns the listeners, the initialized PHP engine, the pidfile, and one thread-safe (ZTS) PHP worker pool per enabled protocol. Each pool has a bounded queue and a fixed worker thread count.

HTTP and [gRPC](/docs/grpc) run separate listeners, entry scripts, queues, and pools (`[http.pool]` and `[grpc.pool]`). In Dispatcher mode, each worker thread can hold up to 128 concurrent units. The gRPC pool always uses Dispatcher mode.

When `[observability]` is configured, Rapira starts a dedicated non-PHP thread (`rapira-obs`) inside the same process. Reloads do not affect it. See [Metrics and health checks](/docs/observability).

This single-process thread model is identical in [Classic](/docs/classic), [Worker](/docs/worker), and [Dispatcher](/docs/dispatcher) modes; `http.pool.mode` changes only how a worker thread executes PHP. See [Execution modes](/docs/execution-modes).

## Server and workers

Startup follows this order:

1. **Validate configuration.** Startup fails on invalid keys, paths, or values.
2. **Bind listeners.** Port or socket conflicts fail before PHP initializes.
3. **Initialize PHP once.** The main thread runs `MINIT` and creates shared OPcache memory.
4. **Start I/O runtimes and worker threads.** Each pool spawns its configured PHP worker threads.

{{< process-diagram >}}

The HTTP plugin runs dedicated single-threaded I/O shards (one per CPU, clamped to `1` through `16`). When gRPC, a Redis [key-value storage](/docs/kv/), or a Temporal-enabled build is active, those plugins share the multi-threaded `rapira-io` runtime (one thread per CPU, capped at `16`). Otherwise Rapira runs the `rapira-ctrl` runtime with `2` threads when OpenTelemetry is configured or `1` thread when it is not. Each PHP worker thread pulls units from its pool queue.

Each PHP worker thread has its own working directory and thread-local `putenv()` layer. All threads share the process ID, file descriptor table, `umask()`, and `setlocale()`. On shutdown, the main thread runs PHP module shutdown (`MSHUTDOWN`) after all worker threads join.

## Pool management {#pool-management}

- **Boot failures:** In Worker and Dispatcher modes, exiting before accepting a unit counts as a failed boot. Retry delay starts at `500` ms, doubles on each consecutive failure, and caps at `5` seconds. Incoming units during backoff do not trigger an early boot. While no worker in the pool is ready, queued units receive HTTP `503` or gRPC `UNAVAILABLE`. Any successful boot resets the count and delay.
- **Stop on boot failure:** `max_boot_failures` limits consecutive failed boots (default `5`; `0` disables). Reaching the limit before the pool serves any unit exits the server with code `70`. Once the pool has served a unit, failed workers keep retrying with backoff instead of stopping the server.
- **App recycling:** In Worker and Dispatcher modes, `max_requests` limits units per app instance. Each worker recycles its app on the same thread after a random count up to `1.5 × max_requests` so workers do not recycle together. Listeners, connections, and queued units stay intact. Classic mode ignores this key.
- **Request timeout watchdog:** `request_terminate_timeout_secs` sets a wall-clock limit per unit. At the limit, the watchdog interrupts PHP and wakes blocked response writes. Native blocking I/O can keep waiting, so set socket and database timeouts too. After five more seconds, Rapira logs a still-blocked worker once while peers keep serving. Rapira exits with code `124` only if every worker in a pool remains blocked past the grace period.
- **Watchdog signal (`SIGRTMAX`):** On platforms with `SIGRTMAX`, an enabled watchdog reserves it at startup. Startup fails if the main thread blocks, handles, or ignores `SIGRTMAX`. Leave `SIGRTMAX` free in apps and extensions. macOS and Windows use PHP interrupt flags without a native wake signal.
- **Execution timers (`execution_clock`):** On Linux with per-thread PHP timers, `max_execution_time` uses wall-clock time by default and pauses while waiting for work or response stream space. Set `execution_clock = "cpu"` to count only worker thread CPU time, excluding `sleep()` and database waits. Windows uses wall-clock timers and ignores `"cpu"`. When per-thread timers are unavailable in multi-worker pools, Rapira sets `max_execution_time=0` and `max_input_time=-1` while `request_terminate_timeout_secs` still applies.

## Pool size

Both `http.pool.workers` and `grpc.pool.workers` default to one worker thread per available CPU (honoring container CPU limits). In Classic and Worker modes, each worker handles one request at a time. In Dispatcher mode, each worker thread can hold up to 128 concurrent units across PHP Fibers. I/O-bound workloads often benefit from more workers than CPU cores, while CPU-bound workloads usually do not.

Worker counts stay fixed while the server runs. Scale capacity horizontally by running more Rapira instances. See [Configuration](/docs/configuration#http-pool).

## Signals {#signals}

On Linux and macOS, send signals to the `rapira` process (set `server.pidfile` for scripts). On Windows, `Ctrl-C` and `Ctrl-Break` trigger the controlled stop (a second event forces exit `130`), and `SIGUSR1`, `SIGUSR2`, and `SIGHUP` do not exist:

| Signal | Server action |
| --- | --- |
| `SIGTERM`, `SIGINT` | Closes listeners, drains connections, and stops workers. A second signal forces exit `130`. |
| `SIGQUIT` | Performs the same drain and stop. A second `SIGQUIT` has no effect. |
| `SIGUSR2`, `SIGHUP` | Reloads the app in every worker of every pool. |
| `SIGUSR1` | Logs pool and worker status. |

```bash
kill -USR2 "$(cat /run/rapira.pid)"   # Reload the app in each worker.
kill -USR1 "$(cat /run/rapira.pid)"   # Log pool status.
kill -TERM "$(cat /run/rapira.pid)"   # Drain connections and stop.
```

### Stopping

On `SIGTERM`, `SIGINT`, `SIGQUIT` (or `Ctrl-C` / `Ctrl-Break` on Windows), Rapira stops accepting new connections. It drains open connections for `[server].stop_timeout_secs - 5` seconds (or half the timeout when below 10 seconds). Default `30` seconds gives 25 seconds for drain and 5 seconds for PHP shutdown. After PHP workers stop, Rapira drains in-flight background `Future` operations, shuts down [key-value storages](/docs/kv/#logging-and-shutdown), and flushes buffered [OpenTelemetry](/docs/opentelemetry/#monitoring) spans within the remaining `stop_timeout_secs` budget.

If the stop timeout expires, Rapira exits immediately (code `0` for an operator stop, or `1` after a listener failure). See [Exit codes](/docs/cli#exit-codes).

### A reload restarts the apps {#a-reload-restarts-the-apps}

On Linux and macOS, `SIGUSR2` or `SIGHUP` recycles the app on every worker thread. Before restarting the entry script, each worker resolves symbolic links in the script path. It then clears the PHP realpath cache and enters the resolved directory. Listeners, connections, and queued units stay open.

Classic mode picks up changed files without a reload unless you set `opcache.validate_timestamps = 0`. All modes require a reload after switching a symbolic link in the entry script path. Worker and Dispatcher modes keep code in memory, so reload after every deployment. See [Running in production](/docs/deployment#zero-downtime-deploys).

A reload runs `opcache_reset()` on one worker while peers wait, loading new code even with `opcache.validate_timestamps = 0` (`opcache_get_status()['manual_restarts']` increments). When you set `opcache.restrict_api`, reloads do not reset OPcache; restart Rapira after each deployment if `opcache.validate_timestamps = 0`. With `opcache.file_cache` and `opcache.validate_timestamps = 0`, clear the file cache before reloading or restarting; see [Running in production](/docs/deployment#zero-downtime-deploys).

Rapira ignores reload signals during shutdown.

> [!NOTE]
> A reload recycles PHP apps without restarting the server process. Restart Rapira after changes to the binary, an embedded `/app` VFS bundle, `rapira.toml`, `php.ini`, or `opcache.preload` files. Also restart Rapira after changes to `grpc.descriptor_set`, `grpc.auth.tokens_file`, or `[http.tls]` and `[grpc.tls]` PEM files. See [Packing an application](/docs/packing#php-ini-opcache).

If PHP code calls `opcache_reset()` or OPcache fills up, OPcache schedules a restart and Rapira reloads every pool with a warning. Rapira defaults `opcache.force_restart_timeout` to `0` (overridable in `php.ini`). Keep it `0` so OPcache does not kill active workers during a restart.

### Writing status to the log

`SIGUSR1` logs pool and worker status on the `rapira` target at `info` level:

```text
pool=http workers=4 pending=0 failed_on_full_queue=0 refused=0
pool=http worker=0 state=idle handled=1500 errors=2 recycles=0 last_activity_ms=42100
```

| State | Meaning |
| --- | --- |
| `starting` | The app has not booted yet, or its last boot failed. |
| `idle` | Waiting for work. |
| `active` | Processing a unit. |
| `draining` | Finishing work before stopping. |

`recycles` counts app recycles on that worker thread (from `max_requests`, fatal errors, or reloads).

> [!TIP]
> Because the default log level is `error`, set `rapira = "info"` under `[log.targets]` to see `SIGUSR1` status output. See [Logging](/docs/logging).

<section class="faq-section">
<details class="faq-item">
<summary>Does Rapira use transparent huge pages?</summary>
<div class="faq-answer">

No. On Linux, Rapira disables transparent huge pages for its process before PHP starts, and child processes inherit that setting. `USE_ZEND_ALLOC_HUGE_PAGES=1` and `opcache.huge_code_pages` do not receive transparent huge pages, though they can use explicit huge pages reserved via `vm.nr_hugepages`.

</div>
</details>
<details class="faq-item">
<summary>How does Rapira handle the open file descriptor limit?</summary>
<div class="faq-answer">

On Linux and macOS, `rapira serve` and embedded bundles raise the soft `RLIMIT_NOFILE` limit toward the hard limit at startup. Automatic raises stop at `524288`, and Rapira never lowers a higher soft limit. `rapira php` and `rapira pack` keep the inherited shell limit. On macOS, the kernel still enforces `kern.maxfilesperproc` on open descriptors. Raise the hard limit in systemd or your container runtime when client sockets and PHP workers need more descriptors.

</div>
</details>
<details class="faq-item">
<summary>Can Rapira run as PID 1 in a container?</summary>
<div class="faq-answer">

Not when PHP spawns child processes. Run containers with `docker run --init` so an init process reaps exited child processes.

</div>
</details>
</section>

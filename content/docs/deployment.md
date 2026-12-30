---
title: Running in production
description: Production Linux systemd and Windows service setup, configuration layout, reverse proxy, zero-downtime reloads, JSON logs, health checks, metrics, and worker recycling.
---

This guide shows a production Linux deployment using systemd, a reverse proxy, JSON logs, health probes, and worker recycling. Install Rapira first as described in [Installation](/docs/intro/installation).

For containers, use `ghcr.io/rapira-rs/rapira` (`trixie`, `alpine`, or non-root `distroless` tags, for example `php8.6-distroless` and `distroless`) with `--read-only --tmpfs /tmp:rw,mode=1777`. Always pass `--init` so an init process reaps exited child processes. Use your container runtime's restart policy instead of systemd. See [Docker](/docs/intro/installation#docker), [Alpine images](/docs/intro/installation#alpine), and [Distroless images](/docs/intro/installation#distroless).

## Systemd unit

Rapira replaces php-fpm. Systemd monitors the single `rapira` process directly without a separate process manager.

The `.deb` and `.rpm` packages install `/usr/bin/rapira` and its embedded PHP runtime without a service unit or `php.ini`. See [Installation](/docs/intro/installation).

Create `/etc/systemd/system/rapira.service`:

```ini
[Unit]
Description=Rapira PHP application server
After=network.target

[Service]
Type=exec
WorkingDirectory=/srv/app
ExecStart=/usr/bin/rapira serve /etc/rapira/rapira.toml
ExecReload=/bin/kill -USR2 $MAINPID
KillMode=mixed
Restart=on-failure
RuntimeDirectory=rapira
Environment=PHPRC=/etc/rapira

[Install]
WantedBy=multi-user.target
```

Reload systemd and start the service:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now rapira
```

Key unit settings:

- `Type=exec`: Rapira runs in the foreground, so `$MAINPID` is the server process.
- `ExecReload`: `systemctl reload rapira` sends `SIGUSR2` for a zero-downtime reload.
- `KillMode=mixed`: Sends `SIGTERM` only to Rapira so `proc_open()` children keep running during drain, then sends `SIGKILL` after Rapira exits or `TimeoutStopSec` expires.
- `Restart=on-failure`: Restarts after crashes without restarting after normal stops.
- `RuntimeDirectory=rapira`: Creates `/run/rapira` on start and removes it on stop (used below for the pidfile and Unix socket).
- `Environment=PHPRC`: Points PHP to `/etc/rapira/php.ini`.

Set `MemoryMax=` and `CPUQuota=` on the unit (or container limits) to bound server resources.

All listeners, client sockets, and ZTS PHP workers share one process file descriptor table. Rapira raises the soft `RLIMIT_NOFILE` limit toward the hard limit at startup, up to `524288`. Raise the hard limit with `LimitNOFILE=` in systemd or `--ulimit nofile=` in containers for higher concurrency.

> [!TIP]
> **Running as a non-root user**
>
> Set `User=` and `Group=` under `[Service]`. Systemd grants that user ownership of `/run/rapira/` (`RuntimeDirectory`) so it can create pidfiles and Unix sockets without write access to `/run`.

To run multiple applications on one host, use a template unit such as `rapira@.service` with `RuntimeDirectory=rapira-%i`. Give each instance its own configuration file, listen address, and `/run/rapira-<instance>/` paths for sockets and pidfiles.

## Windows service {#windows-service}

Rapira runs in the foreground on Windows and stops on `Ctrl-C` and `Ctrl-Break` console control events. Use a Windows service wrapper such as [WinSW](https://github.com/winsw/winsw) to run `rapira.exe serve` as a Windows service.

Pass the absolute path to `rapira.toml` in the service command. Configure the wrapper to send a console control event during shutdown. Set the service stop timeout higher than `[server].stop_timeout_secs` so Rapira finishes draining connections and shutting down PHP.

On Windows, restart the service to deploy new code or configuration because reload signals do not exist. Listeners on Windows accept TCP addresses (`host:port` or `:port`) only.

## Configuration paths

This layout places `rapira.toml` and `php.ini` in `/etc/rapira/` and sets `PHPRC=/etc/rapira`. An unpacked `rapira` binary has no compiled-in config path; pass any file to `rapira serve` and set `PHPRC` so PHP finds `php.ini`. See [Packing an application](/docs/packing) to embed config and code into one executable.

Rapira runs without `php.ini` and defaults to logging PHP errors rather than printing them in responses. Create `/etc/rapira/php.ini` to configure OPcache, `memory_limit`, or time zones. On PHP 8.4, load `opcache.so` via `zend_extension` (PHP 8.5 and PHP 8.6 bundle OPcache in `libphp`; see [php.ini](/docs/intro/installation#php-ini)).

Relative paths (`entrypoint`, `server.pidfile`, relative `unix:` sockets) resolve against the directory containing `rapira.toml`. When `rapira.toml` lives in `/etc/rapira/` outside the application directory, use an absolute `entrypoint` path.

Each Classic request and each Worker or Dispatcher app instance starts in the resolved entry script directory, and PHP file operations use that thread-local directory. Calling `proc_open()` without `$cwd` starts children in the systemd `WorkingDirectory=`. Pass `getcwd()` as `$cwd` to use the application directory. See [Configuration](/docs/configuration).

## Reverse proxy

Rapira can terminate TLS directly with [`[http.tls]`](/docs/configuration#http-tls) or [`[grpc.tls]`](/docs/configuration#grpc-tls). When you expose [`[http.http3]`](/docs/configuration#http-http3) directly, open the configured UDP port alongside TCP. You can also put a [TLS termination proxy](https://en.wikipedia.org/wiki/TLS_termination_proxy) (nginx, Caddy, HAProxy, or a cloud load balancer) in front of Rapira over loopback or a Unix socket:

```toml
[http]
listen = "127.0.0.1:8000"
# listen = "unix:/run/rapira/rapira.sock"
```

Rapira locks `<socket>.rapira-lock` while it checks the socket path and starts the listener. For the socket in this example, the lock file is `/run/rapira/rapira.sock.rapira-lock`. Rapira releases the lock when the listener starts. Leave the file in place between starts.

Rapira creates Unix sockets with mode `0666`. Restrict access through directory permissions: set `RuntimeDirectoryMode=0750` and set `Group=` to a group containing the proxy user. On startup, Rapira removes an existing path only if it is an inactive Unix socket, preserving regular files, symbolic links, and active listeners.

Use hyphenated proxy headers such as `X-Forwarded-For`, never underscores (`X_Forwarded_For`). In Classic and Worker modes, Rapira strips request headers containing characters other than ASCII letters, digits, and hyphens. See [Header names and `$_SERVER` keys](/docs/http).

Serve static files with the [static file middleware](/docs/static-files), a reverse proxy, or a CDN.

## Zero-downtime deploys {#zero-downtime-deploys}

Deploy new code, then reload Rapira:

```bash
sudo systemctl reload rapira
```

`SIGUSR2` recycles every app instance in place without closing listeners or dropping requests. See [A reload restarts the apps](/docs/process-model#a-reload-restarts-the-apps).

Without systemd, configure `server.pidfile` in an existing directory (startup fails if the directory is missing) and send `SIGUSR2` directly:

```toml
[server]
pidfile = "/run/rapira/rapira.pid"
stop_timeout_secs = 30
```

```bash
kill -USR2 "$(cat /run/rapira/rapira.pid)"
```

Rapira locks the pidfile and clears any stale content before PHP starts. A second server cannot start with the same locked file. On Windows, Rapira opens the pidfile with read-only sharing so other tools can read the PID while blocking concurrent writes, deletion, and replacement. The file stays empty until PHP starts. Rapira then writes its PID.

Rapira removes its pidfile on normal shutdown and direct host exits (`70`, `101`, `124`, `130`). On Linux and macOS, if you replace the file, Rapira leaves the replacement in place. After `SIGKILL`, an external forced termination on Windows, a crash, or a power loss, the next start clears and reuses the unlocked file.

`stop_timeout_secs` (default `30` s) limits total shutdown (drain gets `stop_timeout_secs - 5` s, or half when below `10` s). Set systemd `TimeoutStopSec` higher than `stop_timeout_secs`.

For symlinked release directories, switch the symlink and reload immediately. Workers resolve the new target and update their working directory and default sendfile root. They also reset OPcache with `opcache.validate_timestamps = 0` unless `opcache.file_cache` or `opcache.restrict_api` is set. Before the reload runs, a worker that recycles for another reason (such as `max_requests`) starts on the new release. The pool temporarily runs two versions until the reload completes.

> [!WARNING]
> **What a reload does not reload**
>
> A reload recycles PHP apps without restarting the server process. Restart Rapira after changing any of these:
>
> - The `rapira` binary, an embedded `/app` VFS bundle, `rapira.toml`, `php.ini`, or `OTEL_*` environment variables. Run `sudo systemctl daemon-reload` before `sudo systemctl restart rapira` after editing unit `Environment=` lines.
> - `grpc.descriptor_set` (file or URL), `[grpc.auth]` tokens file, `[http.tls]` and `[grpc.tls]` PEM files (`cert`, `key`, `client_ca`), or `opcache.preload` scripts.
> - PHP code when `opcache.validate_timestamps = 0` and you set `opcache.restrict_api`.
> - PHP code when `opcache.validate_timestamps = 0` and you enable `opcache.file_cache`. Clear the file cache directory before reloading or restarting, or deploy each release to a new directory.

## Logs

Rapira writes logs to **stderr**, which systemd captures in journald. Use JSON format in production:

```toml
[log]
level = "info"
format = "json"
```

Each line is one JSON object (`timestamp` in RFC 3339 UTC, `level`, `target`, `fields`) with newlines escaped:

```bash
journalctl -u rapira -f
```

Read the journal with your log collector, or send Rapira stderr directly to the collector. See [Logging](/docs/logging).

## Health checks and metrics

Enable `[observability]` to expose `/livez`, `/readyz`, and Prometheus `/metrics` on a separate non-PHP thread:

```toml
[observability]
listen = "127.0.0.1:9180"

[observability.metrics]

[observability.probes]
```

Bind `[observability]` to loopback or a Unix socket because it has no authentication or TLS. See [Metrics and health checks](/docs/observability).

## OpenTelemetry tracing

Enable `[otel]` in `rapira.toml` to export host and PHP spans over OTLP without vendor `.so` extensions:

```toml
[otel]
endpoint = "https://otlp-collector.example.com"
protocol = "http/protobuf"
service_name = "orders-api"
```

Pass ratio sampling and compression in the systemd unit. Load provider API keys from a `0600` environment file (`EnvironmentFile=`) so local users cannot read secrets via `systemctl show`:

```ini
EnvironmentFile=/etc/rapira/otel.env
Environment=OTEL_TRACES_SAMPLER=parentbased_traceidratio
Environment=OTEL_TRACES_SAMPLER_ARG=0.1
Environment=OTEL_EXPORTER_OTLP_COMPRESSION=gzip
```

Put `OTEL_EXPORTER_OTLP_HEADERS=api-key=...` inside `/etc/rapira/otel.env` with mode `0600`. Run `sudo systemctl daemon-reload` before `sudo systemctl restart rapira` after editing the unit file.

See [OpenTelemetry](/docs/opentelemetry/) for provider endpoints, W3C trace propagation, and the PHP span export API.

## Recycling and request timeouts

In [Worker and Dispatcher modes](/docs/execution-modes), set recycling and watchdog limits on `[http.pool]` and `[grpc.pool]`:

```toml
[http.pool]
max_requests = 500
request_terminate_timeout_secs = 30
```

`max_requests` recycles each app instance after a randomized count (up to `1.5 × max_requests`) to free leaked PHP memory without dropping requests. It does not free native C or extension leaks, and Classic mode ignores it. `request_terminate_timeout_secs` interrupts stuck PHP units and exits `124` if every worker stays blocked past the 5-second grace period.

Set `memory_limit` in `php.ini`. Also set container or systemd memory limits for the Rapira process. See [Process model](/docs/process-model).

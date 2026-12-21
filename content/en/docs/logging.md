---
title: Logging
description: Rapira log levels, target overrides, PHP diagnostics, application records, formats, and RUST_LOG.
---

Rapira writes all log records to stderr: server events, pool status, HTTP and gRPC events, PHP diagnostics, and application messages. PHP routes its diagnostics to this log when `error_log` in `php.ini` is empty (the default).

The default level is `error`. Change `[log]` in `rapira.toml` or set `RUST_LOG` to adjust verbosity.

## Levels and format

Configure stderr logging under `[log]` in `rapira.toml`:

```toml
[log]
level = "error"   # error, warn, info, debug, or trace. Default: error.
format = "plain"  # plain or json. Default: plain.
```

`level` sets the minimum verbosity across all targets (`error` is quietest; `trace` logs everything). `format` chooses readable terminal lines or one JSON object per line. See [Configuration](/docs/configuration).

## Per-target overrides {#per-target-overrides}

`[log.targets]` overrides `level` for specific targets:

```toml
[log]
level = "error"

[log.targets]
php = "debug"
http = "warn"
```

Keys match **by prefix**, so `h2` also matches `h2::codec` and `h2::proto`.

| Target | Coverage |
| --- | --- |
| `rapira` | Server startup, `SIGUSR1` pool status, worker lifecycle, watchdog timeouts, unawaited `Future` failures, shutdown |
| `http` | HTTP listeners, header processing, static files, shutdown |
| `grpc` | gRPC listeners, transport failures, shutdown |
| `net` | Listener accept loops and accept errors (`EMFILE` and `ENFILE` at `error`, once per 5 seconds while sustained; other transient errors at `warn`) |
| `observability` | [Metrics and probe listener](/docs/observability): listener, drain, failures |
| `otel` | [OpenTelemetry](/docs/opentelemetry/#monitoring): invalid PHP span ID warnings and shutdown flush warnings |
| `kv` | [Key-value storage](/docs/kv/#logging-and-shutdown): storage startup, Sentinel refresh warnings, and shutdown warnings |
| `php` | Output and diagnostics from PHP |
| `app` | Application records written via `\Rapira\log()` |

Rapira does not write per-request access logs. Dependencies emit log records under their Rust module paths, and the same prefix rules apply.

## PHP diagnostics

Rapira maps PHP diagnostics to the `php` target:

| Diagnostic | Level |
| --- | --- |
| Fatal errors: `E_ERROR`, `E_PARSE`, `E_CORE_ERROR`, `E_COMPILE_ERROR`, `E_USER_ERROR`, `E_RECOVERABLE_ERROR` | `error` |
| Warnings: `E_WARNING`, `E_CORE_WARNING`, `E_COMPILE_WARNING`, `E_USER_WARNING` | `warn` |
| Notices: `E_NOTICE`, `E_USER_NOTICE` | `info` |
| Deprecations: `E_DEPRECATED`, `E_USER_DEPRECATED` | `debug` |

Deprecations use `debug` so vendor deprecations do not hide warnings and errors.

When [`error_reporting`](https://www.php.net/manual/en/function.error-reporting.php) masks a diagnostic, Rapira downgrades it to `trace`:

```php
<?php
error_reporting(E_ALL & ~E_DEPRECATED & ~E_USER_DEPRECATED);
```

Set `level = "trace"` to record masked diagnostics. If PHP does not log a diagnostic, Worker mode logs the last one after boot, after each request, and on exit. Dispatcher mode checks only when the entry script exits, and Classic mode does not log masked diagnostics.

Fatal errors stay at `error` even under `error_reporting(0)`. `E_CORE_ERROR` and `E_CORE_WARNING` ignore script masks because PHP raises them before scripts run.

> [!NOTE]
> Rapira sets `display_errors = 0` and `log_errors = 1` by default so PHP sends diagnostics to the log instead of HTTP responses. A `php.ini` setting overrides both defaults.

PHP output outside an HTTP response (such as `echo` during Worker boot or any `echo` in [Dispatcher mode](/docs/dispatcher)) logs to `php` at `info`. Set `php = "info"` under `[log.targets]` to show it.

## Application logging

`\Rapira\log()` writes to the `app` target in all execution modes with a message, optional `\Rapira\LogLevel` (default `Info`), and optional context array:

```php
<?php

\Rapira\log('order placed');
\Rapira\log('payment declined', \Rapira\LogLevel::Warning);
\Rapira\log('cache miss', \Rapira\LogLevel::Debug, ['key' => 'user:42', 'ttl' => 300]);
```

| `LogLevel` case | Record level |
| --- | --- |
| `Error` | `error` |
| `Warning` | `warn` |
| `Info` | `info` |
| `Debug` | `debug` |
| `Trace` | `trace` |

Because the default level is `error`, set `app = "info"` under `[log.targets]` to record `Info` calls.

Rapira encodes the context array as JSON text in the `context` field. In JSON log output, `fields.context` is a JSON string, so parse it in your log collector if needed:

```php
<?php

\Rapira\log('checkout failed', \Rapira\LogLevel::Error, [
    'order' => 41,
    'totals' => ['net' => 1250, 'tax' => 250],
]);
```

Because `json_encode()` turns a `Throwable` into `{}`, Rapira expands top-level `Throwable` values automatically. Expanded objects include class, message, code, file, line, and up to four `previous` exceptions without a stack trace. Nested `Throwable` values still encode as `{}`:

```php
<?php

try {
    $gateway->charge($order);
} catch (\Throwable $e) {
    \Rapira\log('charge failed', \Rapira\LogLevel::Error, ['exception' => $e]);
}
```

`\Rapira\log()` never throws. If `jsonSerialize()` throws on a value, Rapira writes `null` for that key and keeps the rest.

## Formats

Redirect stderr to a file or let your service manager collect it. See [Running in production](/docs/deployment).

**`plain`** prints readable lines with timestamp, level, target, and message:

```text
2026-07-30T09:12:34.567890Z ERROR php: …
```

Colors appear only when stderr is a terminal. Set [`NO_COLOR`](https://no-color.org/) to any non-empty value to disable colors.

**`json`** prints one uncolored JSON object per line with an RFC 3339 UTC microsecond `timestamp`, `level`, `target`, and `fields`:

```text
{"timestamp":…,"level":"ERROR","fields":{"message":…},"target":…}
```

Rapira escapes newlines in messages (such as PHP stack traces) so every record stays on one line.

## `RUST_LOG`

Set `RUST_LOG` to override the log filter without editing `rapira.toml`:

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

Targets omitted from `RUST_LOG` emit nothing. For example, `RUST_LOG=php=info` hides `rapira` and `http` errors; add a bare fallback level such as `error,php=info` to keep other targets.

> [!WARNING]
> A non-blank `RUST_LOG` **replaces** both `level` and `[log.targets]` completely (without changing `format`). Unset `RUST_LOG` or set it empty to restore `rapira.toml` filters.

<section class="faq-section">
<details class="faq-item">
<summary>How does Rapira serialize large or non-UTF-8 log contexts?</summary>
<div class="faq-answer">

Rapira normalizes a private copy of the context array without mutating caller data, then encodes it with `JSON_PARTIAL_OUTPUT_ON_ERROR`. Resources, invalid UTF-8 strings, `NAN`, `INF`, `-INF`, pure enums, cycles, and over-nested values become `null`. Other keys remain intact. Rapira does not truncate arrays or strings, so log identifiers instead of large objects.

</div>
</details>
</section>

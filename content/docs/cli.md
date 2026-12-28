---
title: Command line
description: The rapira serve, rapira pack, and rapira php commands, --extract-dir, relative paths, stop signals, and exit codes.
---

The `rapira` executable provides three subcommands:

```sh
rapira serve <CONFIG>
rapira pack <APP_DIR> -o <PATH>
rapira php [-c PATH] [-n] [-d KEY[=VAL]] <SCRIPT> [ARGS]...
```

`rapira serve` loads `CONFIG`, prepares the plugins, starts PHP, and serves requests in the foreground. `CONFIG` is the required path to the configuration file (any file name works; these docs use `rapira.toml`).

`rapira pack` embeds a PHP application directory and its `rapira.toml` into a standalone executable. Running a packed executable with no arguments serves its bundle from the in-memory `/app` VFS. Pass `--extract-dir <DIR>` or set `RAPIRA_EXTRACT_DIR` to extract and serve the bundle on disk. See [Packing an application](/docs/packing).

`rapira php` runs a PHP script in CLI mode (`PHP_SAPI === "cli"`), available in Rapira v0.12.0 and later. See [Running PHP CLI commands](/docs/cli/#php-cli).

Run an unpacked `rapira` binary with no arguments to print usage help. Run `rapira serve --help`, `rapira pack --help`, or `rapira php --help` for subcommand help. Run `rapira --version` for the installed version.

`rapira serve` accepts no configuration flags; set modes, worker counts, and listen addresses in `rapira.toml`. `RUST_LOG` and `NO_COLOR` override stderr logging, `PHPRC` and `PHP_INI_SCAN_DIR` control `php.ini` discovery, and `OTEL_*` variables configure [OpenTelemetry](/docs/opentelemetry/#configuration). See [Configuration](/docs/configuration).

## Running PHP CLI commands {#php-cli}

Serving HTTP and gRPC with Rapira does not require a `php` binary on the host. Rapira embeds `libphp` in static binaries or bundles it with packages, archives, and Docker images.

Available in Rapira v0.12.0 and later, `rapira php` runs Symfony `bin/console`, Laravel `artisan`, and PHP scripts directly through `libphp`. It sets `PHP_SAPI` to `"cli"`, forwards `$argv` and `$argc`, keeps the working directory unchanged, and skips `#!` shebang lines. It defaults to `max_execution_time=0` and `opcache.enable_cli=1`, and writes errors and unbuffered output to `stderr` and `stdout`.

Pass `-c`, `-n`, and `-d` options before `<SCRIPT>`. Arguments after `<SCRIPT>` pass verbatim to PHP in `$argv`.

```sh
rapira php bin/console cache:warmup
rapira php artisan migrate --force
rapira php -n -d memory_limit=512M script.php --flag
```

`rapira php` supports these options:

- `-c <PATH>`: Path to a `php.ini` file or directory.
- `-n`: Ignore `php.ini` files and additional `.ini` scan directories.
- `-d <KEY[=VAL]>`: Set an INI directive (`key=val`, or `key` for `1`).

`rapira php` runs classic PHP scripts only and does not register server plugin classes such as `Rapira\Http\*` and `Rapira\Grpc\*`. Server plugin classes exist only in `rapira serve`. CLI mode uses native PHP `getenv()` and `putenv()`, and calling `rapira_finish_request()` throws `\Error`.

Stderr logging defaults to `warn` and honors `RUST_LOG`. CLI runs disable OpenTelemetry tracing, so Rapira ignores host `OTEL_*` variables and `\Rapira\OpenTelemetry\export_span()` does nothing. On Linux and macOS, Rapira starts the signal thread before PHP startup so signals work during startup and script execution. `SIGINT`, `SIGTERM`, `SIGQUIT`, and `SIGHUP` end `rapira php` with exit code `128 + signal`, while `SIGUSR1` and `SIGUSR2` keep OS defaults. On Windows, pressing `Ctrl-C` or `Ctrl-Break` stops `rapira php` immediately with exit code `130`.

Tools that spawn a separate `php` binary from `PATH`, such as Composer, use `/usr/local/bin/php` in standard Docker images or a host `php` binary. The standard image omits Composer, `unzip`, and the PHP `zip` extension. Install `unzip` when you add `COPY --from=composer:2 /usr/bin/composer /usr/local/bin/composer` because PHP's `ZipArchive` (`zip` extension) does not preserve symlinks or executable permissions. In Distroless builds, run Composer in the builder stage. Run migrations and console tasks with `rapira php` in the runtime image.

The `trixie` and `alpine` images include `/usr/local/bin/php` with the same PHP version and bundled extensions. In Distroless deployments, run build commands (`composer install`, `cache:warmup`, `config:cache`) in a Debian `trixie` builder stage.

## Relative paths

Relative paths in `rapira.toml` use the configuration file directory as their base, not the current working directory. See [Relative paths](/docs/configuration#relative-paths) for the full key list.

## Example

This `rapira.toml` serves HTTP in Dispatcher mode (the default):

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "app/dispatcher.php"
```

Set `mode = "worker"` or `mode = "classic"` in `[http.pool]` to select another mode. See [Execution modes](/docs/execution-modes).

Start the server:

```sh
rapira serve rapira.toml
```

Send a request:

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
curl http://127.0.0.1:8000/
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
curl.exe http://127.0.0.1:8000/
```
{{< /code-tab >}}
{{< /code-group >}}

See [Quickstart](/docs/intro/quickstart) for Classic and Worker entry scripts, and [Dispatcher mode](/docs/dispatcher) (or `dispatcher-sync.php` in [`examples/`](https://github.com/rapira-rs/rapira/tree/main/examples)) for Dispatcher scripts.

## Stopping the server

On Linux and macOS, the first `SIGTERM`, `SIGINT`, or `SIGQUIT` starts a controlled stop. On Windows, `Ctrl-C` and `Ctrl-Break` start the same stop. Rapira closes listeners, drains open connections, and shuts down PHP within `[server].stop_timeout_secs`.

A second `SIGTERM` or `SIGINT` (or a second `Ctrl-C` / `Ctrl-Break` on Windows) during drain forces an immediate exit with code `130`. See [Signals](/docs/process-model#signals).

## Exit codes {#exit-codes}

| Code | Meaning |
| --- | --- |
| `0` | Clean stop, or a `rapira php` script exited with `0`. `--help`, `--version`, and an unpacked `rapira` with no arguments also exit `0`. |
| `1` | Startup or runtime failure, written to stderr. Causes include unreadable files, invalid config, bind failures, PHP or `SIGRTMAX` errors, listener failures, invalid `--extract-dir`, or VFS on PHP 8.4 without `--extract-dir`. |
| `2` | Invalid command-line arguments, such as an unknown option or missing `CONFIG` or `SCRIPT`. |
| `70` | A resident worker reached `max_boot_failures` before its pool served a unit. |
| `101` | A PHP worker thread panicked. |
| `124` | Every worker in one pool stayed blocked past the 5-second watchdog grace period after `request_terminate_timeout_secs`. |
| `130` | A second `SIGTERM` or `SIGINT` (or `Ctrl-C` / `Ctrl-Break` on Windows) forced shutdown exit, or `Ctrl-C` / `Ctrl-Break` stopped `rapira php` on Windows. |
| `255` | In `rapira php`, uncaught PHP exception, fatal error, parse error, or aborted write on a closed output pipe. |

A `rapira php` command returns the low byte of its PHP exit status (`0` to `255`). On Linux and macOS, signals `SIGINT`, `SIGTERM`, `SIGQUIT`, and `SIGHUP` exit with `128 + signal`. On Windows, `Ctrl-C` and `Ctrl-Break` exit with `130`.

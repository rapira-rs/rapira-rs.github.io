---
title: Command line
description: The rapira serve and rapira pack commands, --extract-dir, relative paths, stop signals, and exit codes.
---

The `rapira` executable provides two subcommands:

```sh
rapira serve <CONFIG>
rapira pack <APP_DIR> -o <PATH>
```

`rapira serve` loads `CONFIG`, prepares the plugins, starts PHP, and serves requests in the foreground. `CONFIG` is the required path to the configuration file (any file name works; these docs use `rapira.toml`).

`rapira pack` embeds a PHP application directory and its `rapira.toml` into a standalone executable. Running a packed executable with no arguments serves its bundle from the in-memory `/app` VFS. Pass `--extract-dir <DIR>` or set `RAPIRA_EXTRACT_DIR` to extract and serve the bundle on disk. See [Packing an application](/docs/packing).

Run an unpacked `rapira` binary with no arguments to print usage help. Run `rapira serve --help` or `rapira pack --help` for subcommand help, and `rapira --version` for the installed version.

`rapira serve` accepts no configuration flags; set modes, worker counts, and listen addresses in `rapira.toml`. `RUST_LOG` and `NO_COLOR` override stderr logging, `PHPRC` and `PHP_INI_SCAN_DIR` control `php.ini` discovery, and `OTEL_*` variables configure [OpenTelemetry](/docs/opentelemetry/#configuration). See [Configuration](/docs/configuration).

## Running PHP CLI commands {#php-cli}

Serving HTTP and gRPC with Rapira does not require a `php` binary on the host. Rapira embeds `libphp` in static binaries or bundles it with packages, archives, and Docker images.

Currently, `rapira` provides only `rapira serve` and `rapira pack`. It has no PHP CLI runner subcommand yet ([rapira#374](https://github.com/rapira-rs/rapira/issues/374)). Packages (`.deb`, `.rpm`), archives (`.tar.gz`, `.zip`), static Linux binaries, and `-distroless` Docker images include no `php` CLI binary.

Run Symfony `bin/console`, Laravel `artisan`, Composer, migrations, or single PHP scripts with one of these options:

- **Standard Docker images:** `ghcr.io/rapira-rs/rapira` `trixie` and `alpine` images include `/usr/local/bin/php` with the same PHP version and bundled extensions, but omit Composer. Copy Composer into the image when needed (`COPY --from=composer:2 /usr/bin/composer /usr/local/bin/composer`). In Distroless deployments, run build commands (`composer install`, `cache:warmup`, `config:cache`) in a Debian `trixie` builder stage. Run runtime tasks (for example, migrations) in a standard `trixie` or `alpine` container built with the same extensions and application files.
- **Host PHP CLI:** Install a separate `php` CLI binary on the host machine. Rapira does not read or conflict with the host `php` installation.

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
| `0` | Clean stop. `--help`, `--version`, and an unpacked `rapira` with no arguments also exit `0`. |
| `1` | Startup or runtime failure, written to stderr. Examples: invalid configuration, unreadable file, bind error, PHP or `SIGRTMAX` setup error, listener failure, invalid `--extract-dir`, or VFS on PHP 8.4 without `--extract-dir`. |
| `2` | Invalid command-line arguments, such as an unknown option or missing `CONFIG`. |
| `70` | A resident worker reached `max_boot_failures` before its pool served a unit. |
| `101` | A PHP worker thread panicked. |
| `124` | Every worker in one pool stayed blocked past the 5-second watchdog grace period after `request_terminate_timeout_secs`. |
| `130` | A second `SIGTERM` or `SIGINT` (or `Ctrl-C` / `Ctrl-Break` on Windows) arrived during shutdown and forced exit. |

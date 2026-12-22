---
title: Línea de comandos
description: "Los comandos rapira serve, rapira pack y rapira php, --extract-dir, rutas relativas, señales de parada y códigos de salida."
---

El ejecutable `rapira` ofrece tres subcomandos:

```sh
rapira serve <CONFIG>
rapira pack <APP_DIR> -o <PATH>
rapira php [-c PATH] [-n] [-d KEY[=VAL]] <SCRIPT> [ARGS]...
```

`rapira serve` carga `CONFIG`, prepara los plugins, inicia PHP y atiende peticiones en primer plano. `CONFIG` es la ruta obligatoria al archivo de configuración (vale cualquier nombre de archivo; esta documentación usa `rapira.toml`).

`rapira pack` incrusta un directorio de aplicación PHP y su `rapira.toml` en un ejecutable independiente. Ejecutar un binario empaquetado sin argumentos sirve su paquete desde el VFS `/app` en memoria. Pasa `--extract-dir <DIR>` o define `RAPIRA_EXTRACT_DIR` para extraer y servir el paquete en disco. Consulta [Empaquetar una aplicación](/es/docs/packing).

`rapira php` ejecuta un script PHP en modo CLI (`PHP_SAPI === "cli"`), disponible en Rapira v0.12.0 y versiones posteriores. Consulta [Ejecutar comandos CLI de PHP](/es/docs/cli/#php-cli).

Ejecuta un binario `rapira` sin empaquetar sin argumentos para imprimir la ayuda de uso. Ejecuta `rapira serve --help`, `rapira pack --help` o `rapira php --help` para ver la ayuda del subcomando. Ejecuta `rapira --version` para ver la versión instalada.

`rapira serve` no acepta opciones de configuración; define modos, números de workers y direcciones de escucha en `rapira.toml`. `RUST_LOG` y `NO_COLOR` anulan el registro en stderr, `PHPRC` y `PHP_INI_SCAN_DIR` controlan el descubrimiento de `php.ini`, y las variables `OTEL_*` configuran [OpenTelemetry](/es/docs/opentelemetry/#configuration). Consulta [Configuración](/es/docs/configuration).

## Ejecutar comandos CLI de PHP {#php-cli}

Atender HTTP y gRPC con Rapira no requiere un binario `php` en el host. Rapira incrusta `libphp` en los binarios estáticos o lo incluye en paquetes, archivos comprimidos e imágenes Docker.

Disponible en Rapira v0.12.0 y versiones posteriores, `rapira php` ejecuta `bin/console` de Symfony, `artisan` de Laravel y scripts PHP directamente mediante `libphp`. Fija `PHP_SAPI` en `"cli"`, reenvía `$argv` y `$argc`, mantiene sin cambios el directorio de trabajo y omite las líneas shebang `#!`. Usa por defecto `max_execution_time=0` y `opcache.enable_cli=1`, y escribe errores y salida sin búfer en `stderr` y `stdout`.

Pasa las opciones `-c`, `-n` y `-d` antes de `<SCRIPT>`. Los argumentos posteriores a `<SCRIPT>` pasan literalmente a PHP en `$argv`.

```sh
rapira php bin/console cache:warmup
rapira php artisan migrate --force
rapira php -n -d memory_limit=512M script.php --flag
```

`rapira php` admite estas opciones:

- `-c <PATH>`: Ruta a un archivo o directorio `php.ini`.
- `-n`: Ignora los archivos `php.ini` y los directorios adicionales de búsqueda de `.ini`.
- `-d <KEY[=VAL]>`: Define una directiva INI (`key=val`, o `key` para `1`).

`rapira php` ejecuta solo scripts PHP clásicos y no registra clases de plugins de servidor como `Rapira\Http\*` y `Rapira\Grpc\*`. Las clases de plugins de servidor existen solo en `rapira serve`. El registro en stderr usa `warn` por defecto y respeta `RUST_LOG`. Las ejecuciones CLI desactivan el trazado de OpenTelemetry, por lo que Rapira ignora las variables `OTEL_*` del host y `\Rapira\OpenTelemetry\export_span()` no hace nada. Una vez iniciado el script, enviar `SIGINT`, `SIGTERM`, `SIGQUIT` o `SIGHUP` en Linux y macOS finaliza `rapira php` de inmediato con el código de salida `128 + signal`. En Windows, pulsar `Ctrl-C` o `Ctrl-Break` detiene `rapira php` de inmediato con el código de salida `130`.

Las herramientas que lanzan un binario `php` independiente desde `PATH`, como Composer, usan `/usr/local/bin/php` en las imágenes Docker estándar o un binario `php` del host. La imagen estándar no incluye Composer, `unzip` ni la extensión `zip` de PHP. Instala `unzip` al añadir `COPY --from=composer:2 /usr/bin/composer /usr/local/bin/composer` porque `ZipArchive` de PHP (la extensión `zip`) no conserva los enlaces simbólicos ni los permisos de ejecución. En compilaciones Distroless, ejecuta Composer en la etapa de compilación. Ejecuta las migraciones y tareas de consola con `rapira php` en la imagen de runtime.

Las imágenes `trixie` y `alpine` incluyen `/usr/local/bin/php` con la misma versión de PHP y extensiones incluidas. En despliegues Distroless, ejecuta los comandos de compilación (`composer install`, `cache:warmup`, `config:cache`) en una etapa builder Debian `trixie`.

## Rutas relativas

Las rutas relativas en `rapira.toml` usan como base el directorio del archivo de configuración, no el directorio de trabajo actual. Consulta [Rutas relativas](/es/docs/configuration#relative-paths) para ver la lista completa de claves.

## Ejemplo

Este `rapira.toml` atiende HTTP en modo Dispatcher (el predeterminado):

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "app/dispatcher.php"
```

Define `mode = "worker"` o `mode = "classic"` en `[http.pool]` para elegir otro modo. Consulta [Modos de ejecución](/es/docs/execution-modes).

Inicia el servidor:

```sh
rapira serve rapira.toml
```

Envía una petición:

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

Consulta [Inicio rápido](/es/docs/intro/quickstart) para los scripts de entrada Classic y Worker, y [Modo Dispatcher](/es/docs/dispatcher) (o `dispatcher-sync.php` en [`examples/`](https://github.com/rapira-rs/rapira/tree/main/examples)) para scripts Dispatcher.

## Parar el servidor

En Linux y macOS, la primera señal `SIGTERM`, `SIGINT` o `SIGQUIT` inicia una parada controlada. En Windows, `Ctrl-C` y `Ctrl-Break` inician la misma parada. Rapira cierra las escuchas, drena las conexiones abiertas y apaga PHP dentro de `[server].stop_timeout_secs`.

Una segunda señal `SIGTERM` o `SIGINT` (o una segunda pulsación de `Ctrl-C` / `Ctrl-Break` en Windows) durante el drenaje fuerza una salida inmediata con código `130`. Consulta [Señales](/es/docs/process-model#signals).

## Códigos de salida {#exit-codes}

| Código | Significado |
| --- | --- |
| `0` | Parada limpia, o un script de `rapira php` terminó con `0`. `--help`, `--version` y un `rapira` sin empaquetar sin argumentos también salen con `0`. |
| `1` | Fallo de arranque o de ejecución, escrito en stderr. Ejemplos: `rapira.toml` o script PHP ilegible, configuración no válida, error de bind, error de configuración de PHP o `SIGRTMAX`, fallo de escucha, `--extract-dir` no válido o VFS en PHP 8.4 sin `--extract-dir`. |
| `2` | Argumentos de línea de comandos no válidos, como una opción desconocida o `CONFIG` o `SCRIPT` ausente. |
| `70` | Un worker residente alcanzó `max_boot_failures` antes de que su pool atendiera ninguna unidad. |
| `101` | Un hilo worker de PHP entró en pánico. |
| `124` | Todos los workers de un pool permanecieron bloqueados superando el período de gracia de 5 segundos del watchdog tras `request_terminate_timeout_secs`. |
| `130` | Una segunda señal `SIGTERM` o `SIGINT` (o `Ctrl-C` / `Ctrl-Break` en Windows) forzó la salida durante el apagado, o `Ctrl-C` / `Ctrl-Break` detuvo `rapira php` en Windows. |
| `255` | En `rapira php`, excepción PHP no capturada, error fatal, error de análisis o escritura abortada en una tubería de salida cerrada. |

Un comando `rapira php` devuelve el byte bajo de su estado de salida de PHP (`0` a `255`). En Linux y macOS, las señales `SIGINT`, `SIGTERM`, `SIGQUIT` y `SIGHUP` salen con `128 + signal`. En Windows, `Ctrl-C` y `Ctrl-Break` salen con `130`.

---
title: Línea de comandos
description: "Los comandos rapira serve y rapira pack, --extract-dir, rutas relativas, señales de parada y códigos de salida."
---

El ejecutable `rapira` ofrece dos subcomandos:

```sh
rapira serve <CONFIG>
rapira pack <APP_DIR> -o <PATH>
```

`rapira serve` carga `CONFIG`, prepara los plugins, inicia PHP y atiende peticiones en primer plano. `CONFIG` es la ruta obligatoria al archivo de configuración (vale cualquier nombre de archivo; esta documentación usa `rapira.toml`).

`rapira pack` incrusta un directorio de aplicación PHP y su `rapira.toml` en un ejecutable independiente. Ejecutar un binario empaquetado sin argumentos sirve su paquete desde el VFS `/app` en memoria. Pasa `--extract-dir <DIR>` o define `RAPIRA_EXTRACT_DIR` para extraer y servir el paquete en disco. Consulta [Empaquetar una aplicación](/es/docs/packing).

Ejecuta un binario `rapira` sin empaquetar sin argumentos para imprimir la ayuda de uso. Ejecuta `rapira serve --help` o `rapira pack --help` para ver la ayuda del subcomando, y `rapira --version` para ver la versión instalada.

`rapira serve` no acepta opciones de configuración; define modos, números de workers y direcciones de escucha en `rapira.toml`. `RUST_LOG` y `NO_COLOR` anulan el registro en stderr, `PHPRC` y `PHP_INI_SCAN_DIR` controlan el descubrimiento de `php.ini`, y las variables `OTEL_*` configuran [OpenTelemetry](/es/docs/opentelemetry/#configuration). Consulta [Configuración](/es/docs/configuration).

## Ejecutar comandos CLI de PHP {#php-cli}

Atender HTTP y gRPC con Rapira no requiere un binario `php` en el host. Rapira incrusta `libphp` en los binarios estáticos o lo incluye en paquetes, archivos comprimidos e imágenes Docker.

Actualmente, `rapira` solo ofrece `rapira serve` y `rapira pack`. Todavía no tiene ningún subcomando para ejecutar PHP CLI ([rapira#374](https://github.com/rapira-rs/rapira/issues/374)). Los paquetes (`.deb`, `.rpm`), archivos comprimidos (`.tar.gz`, `.zip`), binarios estáticos para Linux e imágenes Docker `-distroless` no incluyen ningún binario `php` CLI.

Ejecuta `bin/console` de Symfony, `artisan` de Laravel, Composer, migraciones o scripts PHP individuales con una de estas opciones:

- **Imágenes Docker estándar:** Las imágenes `trixie` y `alpine` de `ghcr.io/rapira-rs/rapira` incluyen `/usr/local/bin/php` con la misma versión de PHP y las extensiones incluidas, pero omiten Composer. Copia Composer en la imagen cuando lo necesites (`COPY --from=composer:2 /usr/bin/composer /usr/local/bin/composer`). En despliegues Distroless, ejecuta comandos de compilación (`composer install`, `cache:warmup`, `config:cache`) en una etapa de compilación Debian `trixie`. Ejecuta tareas en tiempo de ejecución (por ejemplo, migraciones) en un contenedor estándar `trixie` o `alpine` construido con las mismas extensiones y archivos de la aplicación.
- **PHP CLI del host:** Instala un binario `php` CLI independiente en la máquina host. Rapira no lee ni entra en conflicto con la instalación de `php` del host.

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
| `0` | Parada limpia. `--help`, `--version` y un `rapira` sin empaquetar sin argumentos también salen con `0`. |
| `1` | Fallo de arranque o de ejecución, escrito en stderr. Ejemplos: configuración no válida, archivo ilegible, error de bind, error de configuración de PHP o `SIGRTMAX`, fallo de escucha, `--extract-dir` no válido o VFS en PHP 8.4 sin `--extract-dir`. |
| `2` | Argumentos de línea de comandos no válidos, como una opción desconocida o `CONFIG` ausente. |
| `70` | Un worker residente alcanzó `max_boot_failures` antes de que su pool atendiera ninguna unidad. |
| `101` | Un hilo worker de PHP entró en pánico. |
| `124` | Todos los workers de un pool permanecieron bloqueados superando el período de gracia de 5 segundos del watchdog tras `request_terminate_timeout_secs`. |
| `130` | Una segunda señal `SIGTERM` o `SIGINT` (o `Ctrl-C` / `Ctrl-Break` en Windows) llegó durante el apagado y forzó la salida. |

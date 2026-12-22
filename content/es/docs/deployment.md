---
title: En producción
description: Configuración de unidad systemd en Linux y servicio en Windows para producción, estructura de configuración, proxy inverso, recargas sin cortes, registros JSON, comprobaciones de estado, métricas y reciclaje de workers.
---

Esta guía muestra un despliegue de producción en Linux usando systemd, un proxy inverso, registros JSON, sondas de estado y reciclaje de workers. Instala Rapira primero según [Instalación](/es/docs/intro/installation).

Para contenedores, usa `ghcr.io/rapira-rs/rapira` (etiquetas `trixie`, `alpine` o `distroless` sin usuario root, por ejemplo `php8.6-distroless` y `distroless`) con `--read-only --tmpfs /tmp:rw,mode=1777`. Pasa siempre `--init` para que un proceso init recoja los procesos hijos finalizados. Usa la política de reinicio del runtime de contenedores en lugar de systemd. Consulta [Docker](/es/docs/intro/installation#docker), [Imágenes Alpine](/es/docs/intro/installation#alpine) e [Imágenes Distroless](/es/docs/intro/installation#distroless).

## Unidad de systemd

Rapira sustituye a php-fpm. Systemd supervisa directamente el único proceso `rapira` sin un gestor de procesos separado.

Los paquetes `.deb` y `.rpm` instalan `/usr/bin/rapira` y su runtime PHP integrado sin unidad de servicio ni `php.ini`. Consulta [Instalación](/es/docs/intro/installation).

Crea `/etc/systemd/system/rapira.service`:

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

Recarga systemd e inicia el servicio:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now rapira
```

Ajustes clave de la unidad:

- `Type=exec`: Rapira se ejecuta en primer plano, por lo que `$MAINPID` es el proceso del servidor.
- `ExecReload`: `systemctl reload rapira` envía `SIGUSR2` para una recarga sin cortes.
- `KillMode=mixed`: Envía `SIGTERM` solo a Rapira para que los hijos de `proc_open()` sigan ejecutándose durante el drenaje, y luego envía `SIGKILL` tras salir Rapira o vencer `TimeoutStopSec`.
- `Restart=on-failure`: Reinicia tras fallos sin reiniciar tras paradas normales.
- `RuntimeDirectory=rapira`: Crea `/run/rapira` al iniciar y lo elimina al parar (usado abajo para el pidfile y el socket Unix).
- `Environment=PHPRC`: Apunta PHP a `/etc/rapira/php.ini`.

Define `MemoryMax=` y `CPUQuota=` en la unidad (o límites de contenedor) para acotar los recursos del servidor.

Todos los escuchas, sockets de cliente y workers de PHP ZTS comparten una misma tabla de descriptores de archivos del proceso. Rapira sube el límite blando `RLIMIT_NOFILE` hacia el límite duro al arrancar, hasta `524288`. Sube el límite duro con `LimitNOFILE=` en systemd o `--ulimit nofile=` en contenedores para mayor concurrencia.

> [!TIP]
> **Ejecutar como usuario sin privilegios root**
>
> Define `User=` y `Group=` bajo `[Service]`. Systemd concede a ese usuario la propiedad de `/run/rapira/` (`RuntimeDirectory`) para que pueda crear pidfiles y sockets Unix sin acceso de escritura a `/run`.

Para ejecutar múltiples aplicaciones en un host, usa una unidad plantilla como `rapira@.service` con `RuntimeDirectory=rapira-%i`. Da a cada instancia su propio archivo de configuración, dirección de escucha y rutas `/run/rapira-<instance>/` para sockets y pidfiles.

## Servicio de Windows {#windows-service}

Rapira se ejecuta en primer plano en Windows y se detiene con los eventos de control de consola `Ctrl-C` y `Ctrl-Break`. Usa un envoltorio de servicios de Windows como [WinSW](https://github.com/winsw/winsw) para ejecutar `rapira.exe serve` como servicio de Windows.

Pasa la ruta absoluta a `rapira.toml` en el comando del servicio. Configura el envoltorio para enviar un evento de control de consola durante el apagado. Ajusta el tiempo de espera de parada del servicio por encima de `[server].stop_timeout_secs` para que Rapira termine de drenar las conexiones y apagar PHP.

En Windows, reinicia el servicio para desplegar código o configuración nuevos porque no existen señales de recarga. Los listeners en Windows aceptan solo direcciones TCP (`host:port` o `:port`).

## Rutas de configuración

Esta estructura coloca `rapira.toml` y `php.ini` en `/etc/rapira/` y define `PHPRC=/etc/rapira`. Un binario `rapira` sin empaquetar no tiene ruta de configuración compilada; pasa cualquier archivo a `rapira serve` y define `PHPRC` para que PHP encuentre `php.ini`. Consulta [Empaquetar una aplicación](/es/docs/packing) para incrustar configuración y código en un ejecutable.

Rapira funciona sin `php.ini` y por defecto registra los errores de PHP en lugar de imprimirlos en las respuestas. Crea `/etc/rapira/php.ini` para configurar OPcache, `memory_limit` o zonas horarias. En PHP 8.4, carga `opcache.so` mediante `zend_extension` (PHP 8.5 y PHP 8.6 integran OPcache en `libphp`; consulta [php.ini](/es/docs/intro/installation#php-ini)).

Las rutas relativas (`entrypoint`, `server.pidfile`, sockets `unix:` relativos) se resuelven respecto al directorio que contiene `rapira.toml`. Cuando `rapira.toml` reside en `/etc/rapira/` fuera del directorio de la aplicación, usa una ruta absoluta en `entrypoint`.

Cada petición Classic y cada instancia de aplicación Worker o Dispatcher empieza en el directorio resuelto del script de entrada, y las operaciones de archivo de PHP usan ese directorio local al hilo. Llamar a `proc_open()` sin `$cwd` inicia los hijos en el `WorkingDirectory=` de systemd. Pasa `getcwd()` como `$cwd` para usar el directorio de la aplicación. Consulta [Configuración](/es/docs/configuration).

## Proxy inverso

Rapira acepta HTTP sin cifrar y no termina TLS. Coloca un [proxy de terminación TLS](https://en.wikipedia.org/wiki/TLS_termination_proxy) (nginx, Caddy, HAProxy o un balanceador de carga en la nube) delante de Rapira mediante loopback o un socket Unix:

```toml
[http]
listen = "127.0.0.1:8000"
# listen = "unix:/run/rapira/rapira.sock"
```

Rapira bloquea `<socket>.rapira-lock` mientras comprueba la ruta del socket e inicia la escucha. Para el socket de este ejemplo, el archivo de bloqueo es `/run/rapira/rapira.sock.rapira-lock`. Rapira libera el bloqueo al iniciar la escucha. Deja el archivo en su sitio entre arranques.

Rapira crea sockets Unix con modo `0666`. Restringe el acceso mediante permisos de directorio: define `RuntimeDirectoryMode=0750` y define `Group=` en un grupo que contenga al usuario del proxy. Al arrancar, Rapira elimina una ruta existente solo si es un socket Unix inactivo, conservando archivos regulares, enlaces simbólicos y escuchas activas.

Usa cabeceras de proxy con guiones como `X-Forwarded-For`, nunca guiones bajos (`X_Forwarded_For`). En los modos Classic y Worker, Rapira descarta cabeceras de petición que contengan caracteres distintos de letras ASCII, dígitos y guiones. Consulta [Nombres de cabeceras y claves de `$_SERVER`](/es/docs/http).

Sirve archivos estáticos con el [middleware de archivos estáticos](/es/docs/static-files), un proxy inverso o una CDN.

## Despliegues sin cortes {#zero-downtime-deploys}

Despliega el código nuevo y luego recarga Rapira:

```bash
sudo systemctl reload rapira
```

`SIGUSR2` recicla cada instancia de aplicación en el sitio sin cerrar escuchas ni perder peticiones. Consulta [Una recarga reinicia las aplicaciones](/es/docs/process-model#a-reload-restarts-the-apps).

Sin systemd, configura `server.pidfile` en un directorio existente (el arranque falla si falta el directorio) y envía `SIGUSR2` directamente:

```toml
[server]
pidfile = "/run/rapira/rapira.pid"
stop_timeout_secs = 30
```

```bash
kill -USR2 "$(cat /run/rapira/rapira.pid)"
```

Rapira bloquea el archivo PID y borra cualquier contenido obsoleto antes de iniciar PHP. Un segundo servidor no puede arrancar con el mismo archivo bloqueado. En Windows, Rapira abre el archivo PID con uso compartido de solo lectura para que otras herramientas puedan leer el PID mientras bloquea escrituras simultáneas, eliminación y sustitución. El archivo permanece vacío hasta que PHP se inicia. Rapira escribe entonces su PID.

Rapira elimina su archivo PID en apagados normales y salidas directas del host (`70`, `101`, `124`, `130`). En Linux y macOS, si sustituyes el archivo, Rapira conserva el nuevo. Tras `SIGKILL`, una finalización forzada externa en Windows, un fallo o un corte eléctrico, el siguiente arranque limpia y reutiliza el archivo desbloqueado.

`stop_timeout_secs` (por defecto `30` s) limita el apagado total (el drenaje recibe `stop_timeout_secs - 5` s, o la mitad cuando es inferior a `10` s). Configura `TimeoutStopSec` de systemd por encima de `stop_timeout_secs`.

Para directorios de versión con enlaces simbólicos, cambia el enlace simbólico y recarga inmediatamente. Los workers resuelven el nuevo destino y actualizan su directorio de trabajo y raíz sendfile predeterminada. También reinician OPcache con `opcache.validate_timestamps = 0` salvo que `opcache.file_cache` u `opcache.restrict_api` estén definidos. Antes de que se ejecute la recarga, un worker que se recicle por otro motivo (como `max_requests`) arranca en la nueva versión. El pool ejecuta temporalmente dos versiones hasta completarse la recarga.

> [!WARNING]
> **Lo que una recarga no recarga**
>
> Una recarga recicla aplicaciones PHP sin reiniciar el proceso del servidor. Reinicia Rapira después de cambiar cualquiera de estos elementos:
>
> - El binario `rapira`, un paquete `/app` VFS incrustado, `rapira.toml`, `php.ini` o variables de entorno `OTEL_*`. Ejecuta `sudo systemctl daemon-reload` antes de `sudo systemctl restart rapira` después de editar las líneas `Environment=` de la unidad.
> - `grpc.descriptor_set` (archivo o URL), archivo de tokens de `[grpc.auth]` o scripts de `opcache.preload`.
> - Código PHP cuando `opcache.validate_timestamps = 0` y defines `opcache.restrict_api`.
> - Código PHP cuando `opcache.validate_timestamps = 0` y activas `opcache.file_cache`. Limpia el directorio de caché de archivos antes de recargar o reiniciar, o despliega cada versión en un directorio nuevo.

## Registros

Rapira escribe registros en **stderr**, que systemd captura en journald. Usa el formato JSON en producción:

```toml
[log]
level = "info"
format = "json"
```

Cada línea es un objeto JSON (`timestamp` en RFC 3339 UTC, `level`, `target`, `fields`) con saltos de línea escapados:

```bash
journalctl -u rapira -f
```

Lee el journal con tu recolector de registros, o envía stderr de Rapira directamente al recolector. Consulta [Registros](/es/docs/logging).

## Comprobaciones de estado y métricas

Activa `[observability]` para exponer `/livez`, `/readyz` y `/metrics` de Prometheus en un hilo separado sin PHP:

```toml
[observability]
listen = "127.0.0.1:9180"

[observability.metrics]

[observability.probes]
```

Enlaza `[observability]` a loopback o a un socket Unix porque no tiene autenticación ni TLS. Consulta [Métricas y comprobaciones de estado](/es/docs/observability).

## Trazado con OpenTelemetry

Activa `[otel]` en `rapira.toml` para exportar spans del host y de PHP por OTLP sin extensiones `.so` de proveedores:

```toml
[otel]
endpoint = "https://otlp-collector.example.com"
protocol = "http/protobuf"
service_name = "orders-api"
```

Pasa el muestreo por proporción y la compresión en la unidad de systemd. Carga las claves API de proveedores desde un archivo de entorno con modo `0600` (`EnvironmentFile=`) para que los usuarios locales no puedan leer secretos mediante `systemctl show`:

```ini
EnvironmentFile=/etc/rapira/otel.env
Environment=OTEL_TRACES_SAMPLER=parentbased_traceidratio
Environment=OTEL_TRACES_SAMPLER_ARG=0.1
Environment=OTEL_EXPORTER_OTLP_COMPRESSION=gzip
```

Pon `OTEL_EXPORTER_OTLP_HEADERS=api-key=...` dentro de `/etc/rapira/otel.env` con modo `0600`. Ejecuta `sudo systemctl daemon-reload` antes de `sudo systemctl restart rapira` después de editar el archivo de unidad.

Consulta [OpenTelemetry](/es/docs/opentelemetry/) para ver endpoints de proveedores, propagación de trazas W3C y la API de exportación de spans en PHP.

## Reciclaje y timeouts de petición

En los [modos Worker y Dispatcher](/es/docs/execution-modes), define límites de reciclaje y watchdog en `[http.pool]` y `[grpc.pool]`:

```toml
[http.pool]
max_requests = 500
request_terminate_timeout_secs = 30
```

`max_requests` recicla cada instancia de aplicación tras una cuenta aleatoria (hasta `1.5 × max_requests`) para liberar memoria PHP filtrada sin perder peticiones. No libera fugas nativas de C o extensiones, y el modo Classic lo ignora. `request_terminate_timeout_secs` interrumpe unidades PHP bloqueadas y sale con `124` si todos los workers siguen bloqueados pasado el período de gracia de 5 segundos.

Define `memory_limit` en `php.ini`. Define también límites de memoria de contenedor o de systemd para el proceso de Rapira. Consulta [Modelo de procesos](/es/docs/process-model).

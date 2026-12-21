---
title: Versiones
description: "Novedades de las versiones, cambios incompatibles, guías de actualización y ejemplos de los lanzamientos de Rapira."
---

Abre la página [Descargar](/es/download/) para obtener binarios, paquetes y sumas de verificación SHA-256 para Linux, macOS y Windows.

## v0.12.0 {#v0-12-0}

Rapira v0.12.0 añade almacenamiento clave-valor nativo con drivers en memoria y Redis/Valkey, el handle asíncrono compartido `Rapira\Future` y el subcomando CLI `rapira php`. También añade streaming en `flush()` para los modos Classic y Worker, compilaciones Linux `x86_64` y `arm64` con PGO, imágenes Docker Alpine musl multiarquitectura con procedencia SLSA, servicio directo de archivos estáticos RFC 9110 y elevación de `RLIMIT_NOFILE` al arrancar.

### Almacenamiento clave-valor, `Rapira\Future` y timeouts por handle {#v0-12-0-kv icon="layers" badge="major"}

Configura almacenamientos con nombre bajo `[kv.<name>]` en `rapira.toml` con los drivers integrados `memory` o `redis` (independiente, Cluster y Sentinel) y accede a ellos desde Classic, Worker o Dispatcher mediante `\Rapira\Kv\get_client()`. Cada operación devuelve un `\Rapira\Future` (`isComplete()` y `await()`), y `KvStorage::withTimeout(?int $timeout)` limita las operaciones desde su invocación a través de conexión, reconexión y respuesta. Consulta [Almacenamiento clave-valor](/es/docs/kv/) y [La sección `[kv]`](/es/docs/configuration/#kv).

### Subcomando CLI integrado `rapira php` {#v0-12-0-cli icon="package" badge="major"}

Ejecuta scripts CLI independientes con `rapira php [-c PATH] [-n] [-d KEY=VAL] <SCRIPT> [ARGS...]` en modo clásico (`PHP_SAPI === "cli"`) con valores INI estándar de CLI y sin clases de plugins de servidor. Consulta [Ejecutar comandos PHP CLI](/es/docs/cli/#php-cli).

### Salida en streaming con `flush()` en los modos Classic y Worker {#v0-12-0-flush icon="stream"}

Llamar a `\flush()` en modo Classic o Worker envía las cabeceras y transmite la salida por fragmentos con agrupación de escrituras de 64 KiB, control de `Content-Length` y gestión de desconexión del cliente, manteniendo el buffering de copia cero para respuestas sin `flush()`. Consulta [Transmisión de la respuesta](/es/docs/http/#response-transmission) y [Streaming y respuestas grandes](/es/docs/classic/#large-responses).

### Compilaciones Linux con PGO, imágenes Alpine musl y procedencia SLSA {#v0-12-0-packages icon="bolt"}

Los binarios de lanzamiento para Linux `x86_64` y `arm64` (dinámicos y estáticos) y las imágenes Docker Debian Trixie/Distroless ahora se compilan con Profile-Guided Optimization nativa. Las imágenes multiarquitectura (`amd64` y `arm64`) Alpine musl (`php8.4-alpine`, `php8.5-alpine`, `php8.6-alpine`) se suman a Debian Trixie y Distroless mediante Docker Bake, con atestaciones de procedencia SLSA v1.0 firmadas y publicadas en GHCR. Consulta [Docker](/es/docs/intro/installation/#docker) y [Verificar sumas de comprobación](/es/docs/intro/installation/#verifying-checksums).

### Mejoras de runtime, HTTP, archivos estáticos, gRPC y OpenTelemetry {#v0-12-0-fixes icon="package"}

- **Elevación de `RLIMIT_NOFILE` al arrancar y registro de `EMFILE`:** Eleva el límite blando de descriptores de archivo hasta `min(rlim_max, 524288)` en el arranque Unix sin reducir límites superiores y registra el agotamiento `EMFILE`/`ENFILE` en `accept` con nivel `error` y límite de frecuencia.
- **Servicio directo de archivos estáticos RFC 9110:** Sustituye `tower-http::ServeDir` por servicio directo, ETags fuertes basados en hash de contenido, búferes reutilizables de rangos de bytes y validación de la respuesta seleccionada.
- **Endurecimiento de HTTP, subidas y gRPC:** Mantiene vivos los archivos de spool hasta que Dispatcher finaliza el intercambio, agrupa el análisis multiparte (`+274%` de rendimiento por lotes), rechaza parámetros multiparte repetidos, admite desplazamientos multiparte superiores a 4 GiB, permite el prefijo de trama gRPC de 5 bytes dentro del límite de mensaje de 4 MiB y aplica los plazos hasta codificar la respuesta.
- **Pidfiles, sockets Unix, VFS y OpenTelemetry:** Bloquea los pidfiles y serializa el arranque de sockets Unix, aísla cursores de `php://input` por handle, alinea `glob()` del VFS `/app` y elimina `php_strlcat` para compatibilidad con glibc 2.38+, termina las exportaciones de spans OTLP pendientes dentro del plazo de parada y cambia el TLS de `rustls` de `ring` a `aws-lc-rs`.

## v0.11.0 {#v0-11-0}

Rapira v0.11.0 añade trazado nativo de OpenTelemetry con exportación de spans desde PHP y permite que cada hilo worker de los dispatchers HTTP y gRPC gestione hasta 128 unidades concurrentes con PHP Fibers. También elimina el soporte para PHP non-thread-safe (NTS), retira Oniguruma (`--disable-mbregex`), adopta C23, acota la memoria de decodificación de Connect JSON y acelera los fallos de caché en archivos estáticos.

### Cambios incompatibles y cómo actualizar {#v0-11-0-breaking-changes icon="warning" badge="breaking"}

#### 1. PHP ZTS obligatorio (se elimina NTS) {icon="warning"}

Rapira elimina las rutas alternativas de PHP NTS y los destinos de compilación NTS. Las compilaciones propias deben enlazar PHP thread-safe (ZTS) con `--enable-zts --disable-zend-signals` y rechazan cabeceras NTS en tiempo de compilación. Consulta [Compilar desde el código](/es/docs/intro/build-from-source/) e [Instalación](/es/docs/intro/installation/).

#### 2. Eliminación de `mbregex` y Oniguruma {icon="warning"}

Los archivos de lanzamiento para Linux y macOS, las opciones de compilación de PHP y las imágenes Docker de PHP 8.6 compilan `mbstring` con `--disable-mbregex` y omiten Oniguruma. Sustituye `mb_ereg*()` y `mb_split()` por funciones PCRE con el modificador `/u` tras convertir las cadenas que no estén en UTF-8 a UTF-8. Consulta [Instalación](/es/docs/intro/installation/).

#### 3. Compilador C23 y `libclang` 18 obligatorios al compilar desde código fuente {icon="warning"}

El código C de la SAPI y Bindgen ahora pasan `-std=gnu23`. Compilar desde código fuente en Linux requiere GCC 14 o posterior (o Clang 18 o posterior) y `libclang` 18 o posterior (`LIBCLANG_PATH` si el paquete `libclang-dev` del sistema es anterior). Consulta [Compilar desde el código](/es/docs/intro/build-from-source/).

---

### Trazado nativo de OpenTelemetry y exportación de spans en PHP {#v0-11-0-otel icon="layers" badge="major"}

Rapira añade exportación nativa de trazas OpenTelemetry configurada con `[otel]` o variables de entorno estándar `OTEL_*` mediante OTLP (`http/protobuf`, `http/json` o `grpc`, con TLS desactivado en sockets `unix:`). El servidor emite spans de host para HTTP y gRPC, extrae y sustituye la cabecera W3C `traceparent` conservando `tracestate` y `baggage`, y expone `rapira_otel_spans_dropped_total` en `/metrics`.

Las aplicaciones PHP pueden emitir spans hijos mediante [`rapira/opentelemetry`](https://github.com/rapira-rs/sdk-php) o la API en tiempo de ejecución `Rapira\OpenTelemetry\export_span()`. En modo Worker, llama a `\OpenTelemetry\API\Globals::tracerProvider()` antes del bucle `handle_request()` para que la función de shutdown del SDK no detenga la exportación tras la primera petición. Consulta [OpenTelemetry](/es/docs/opentelemetry/) y [Funciones de shutdown](/es/docs/worker/#shutdown-functions).

### Unidades concurrentes del dispatcher con PHP Fibers {#v0-11-0-dispatcher icon="bolt" badge="major"}

Cada hilo worker de los dispatchers HTTP y gRPC puede mantener hasta 128 unidades sin finalizar concurrentemente para que los bucles de eventos con PHP Fibers multiplexen trabajo limitado por E/S usando `tryReceive()`. Rapira reserva concesiones de presupuesto de cuerpo por unidad hasta que PHP lee la carga, libera los búferes de cuerpo y multipart de Rust justo tras la memoización, extiende `max_execution_time` y la actividad del watchdog cuando finalizan unidades concurrentes y recupera pilas C filtradas de Fibers durante el cierre anómalo de la petición.

Consulta [Modo Dispatcher](/es/docs/dispatcher/#concurrent-exchanges) y [gRPC](/es/docs/grpc/#concurrent-calls).

### Límites de Connect JSON, velocidad de estáticos y correcciones de runtime {#v0-11-0-fixes icon="package"}

- **Precisión decimal y límites de decodificación en Connect JSON:** conserva doubles de 17 dígitos y `FLT_MAX` con `float_roundtrip` de `serde_json`, y limita la decodificación de peticiones Connect JSON a 32 MiB por campo y profundidad 100 en una sola pasada en streaming.
- **Protección de reflexión en `ErrorDetail` y seguridad de streaming con Fibers:** bloquea `ReflectionClass::newInstanceWithoutConstructor()` sobre `ErrorDetail` e impide que `ServerStreamingCall::respond()` reanude un generador que ya se ejecuta en otro Fiber.
- **Rendimiento en fallos de caché de archivos estáticos:** comprueba metadatos antes de canonicalizar rutas, omite bloqueos de escritura en fallos, rechaza pronto las barras finales y cachea la raíz canónica por `(dev, ino)` y TTL.
- **Estabilidad de VFS y runtime:** resuelve enlaces simbólicos colgantes antes de comprobar `open_basedir` en el VFS `/app`, aplica permisos del socket Unix antes de `listen()`, cede unidades en cola a workers inactivos durante recepciones bloqueantes ocupadas y corta pronto las escrituras de respuesta expiradas.

## v0.10.0 {#v0-10-0}

Rapira v0.10.0 pasa a un runtime de proceso único con hilos worker ZTS y añade server-streaming de gRPC y URLs remotas para el descriptor set. También añade `rapira pack` con un VFS `/app` en memoria, middleware de compresión HTTP integrado, PHP 8.6, binarios estáticos para Linux e imágenes de contenedor Distroless.

### Cambios incompatibles y cómo actualizar {#v0-10-0-breaking-changes icon="warning" badge="breaking"}

#### 1. Actualiza las claves de servidor y de pool en `rapira.toml` {icon="warning"}

Rapira rechaza las claves desconocidas al arrancar. Aplica estos cambios de nombre y eliminaciones en `rapira.toml`:

- Renombra `[supervisor]` a `[server]`.
- Renombra `process_control_timeout_secs` a `stop_timeout_secs`.
- Renombra `[http.pool].processes` y `[grpc.pool].processes` a `workers`.
- Elimina `[http.pool].max_memory_mb`, `[grpc.pool].max_memory_mb` y `[http].io_threads`.
- Comprueba las rutas de escucha `unix:` relativas en `[http]`, `[grpc]` y `[observability]`. Ahora se resuelven respecto al directorio de `rapira.toml` en lugar del directorio de trabajo actual.

Antes (v0.9):

```toml
[supervisor]
pidfile = "/run/rapira.pid"
process_control_timeout_secs = 30

[http]
listen = "127.0.0.1:8000"
io_threads = 2

[http.pool]
entrypoint = "public/index.php"
mode = "worker"
processes = 4
max_memory_mb = 256
```

Después (v0.10):

```toml
[server]
pidfile = "/run/rapira.pid"
stop_timeout_secs = 30

[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "public/index.php"
mode = "worker"
workers = 4
```

Consulta [Configuración](/es/docs/configuration/) para ver todas las claves admitidas.

#### 2. Cambia los entornos PHP embed propios a ZTS y comprueba las versiones de OPcache {icon="warning"}

Un único proceso del servidor ahora ejecuta los workers PHP como [hilos](/es/docs/process-model/). Los binarios de release, los paquetes y las imágenes de contenedor incluyen PHP thread-safe (ZTS).

- En compilaciones desde código fuente en Linux y macOS, configura PHP con `--enable-zts --disable-zend-signals --enable-embed=shared`. Consulta [Compilar desde el código](/es/docs/intro/build-from-source/).
- Una compilación personalizada de `libphp` NTS en Linux o macOS sigue funcionando, pero solo permite un pool y limita `workers` a `1`.

> [!WARNING]
> **Requisito de OPcache para múltiples workers**
>
> Ejecutar más de un worker entre todos los pools con OPcache activado requiere PHP **8.4.29**, **8.5.14**, **8.6.1** o posterior. En versiones de parche anteriores, establece el total de workers en `1` o define `opcache.enable = 0`.

#### 3. Actualiza los Dockerfiles para las imágenes ZTS completas y la eliminación de `redis` {icon="warning"}

Las etiquetas de `ghcr.io/rapira-rs/rapira` (`php8.4`, `php8.5`, `php8.6`) son ahora imágenes completas de Debian Trixie con ZTS en lugar de una carga útil `scratch` para `COPY --from`. Se basan en las [imágenes oficiales de PHP](https://hub.docker.com/_/php) (`php:8.4-zts-trixie`, `php:8.5-zts-trixie` y `php:8.6-cli-trixie`). Rapira también eliminó la extensión de PHP `redis` porque no es segura bajo PHP ZTS.

Sustituye las capas con `COPY --from` por `FROM ghcr.io/rapira-rs/rapira:php8.6` o `FROM ghcr.io/rapira-rs/rapira:php8.6-distroless`:

```dockerfile
FROM ghcr.io/rapira-rs/rapira:php8.6
WORKDIR /app
COPY . /app
CMD ["rapira", "serve", "/app/rapira.toml"]
```

> [!WARNING]
> Sustituye la extensión `redis` por un cliente en PHP puro como Predis, o compila una extensión segura para ZTS. Consulta [Docker](/es/docs/intro/installation/#docker) y [Distroless](/es/docs/intro/installation/#distroless).

#### 4. Elimina las métricas de Prometheus suprimidas {icon="warning"}

Como los workers se ejecutan como hilos en un proceso, Rapira eliminó estas familias de métricas por proceso de `/metrics`:

- `rapira_worker_exits_total`
- `rapira_worker_rss_bytes`
- `rapira_worker_pss_bytes`

Elimina estas series de los paneles de Prometheus y de las reglas de alerta. Monitoriza la memoria del proceso mediante métricas del contenedor o del host. Consulta [Métricas y comprobaciones de estado](/es/docs/observability/).

#### 5. No conserves `$call->getResponseMetadata()` después de finalizar la llamada {icon="warning"}

En el plugin gRPC, `$call->getResponseMetadata()` devuelve el propio objeto de llamada (`UnaryCall` o `ServerStreamingCall`). No almacenes ese valor de retorno en una propiedad ni en una variable estática entre iteraciones.

```php
$call->getResponseMetadata()->addHeader('x-server', 'rapira');
$call->respond($payload);
```

Consulta [Metadatos](/es/docs/grpc/#metadata).

#### 6. Valida las cabeceras `Content-Length` en modo HTTP Dispatcher {icon="warning"}

`Exchange::writeHead()` lanza `\ValueError` si `content-length` se repite o no es un entero no negativo. Elimina las entradas `Content-Length` duplicadas antes de llamar a `writeHead()`. Consulta [Modo Dispatcher](/es/docs/dispatcher/).

---

### Server-streaming de gRPC y conjuntos de descriptores remotos {#v0-10-0-grpc icon="stream" badge="major"}

Rapira atiende RPCs server-streaming sobre gRPC, gRPC-Web binario y Connect streaming. `GrpcDispatcher::receive()` devuelve un `UnaryCall` o un `ServerStreamingCall`.

Define un método server-streaming en `proto/echo.proto` y compila el descriptor set:

```protobuf
syntax = "proto3";

package example.v1;

service Echo {
  rpc Echo(EchoMessage) returns (EchoMessage);
  rpc Watch(EchoMessage) returns (stream EchoMessage);
}

message EchoMessage {
  string text = 1;
}
```

```sh
buf build proto --as-file-descriptor-set -o api.binpb
```

Procesa llamadas unarias y server-streaming en `grpc.php` pasando un `\Generator` a `ServerStreamingCall::respond()`:

```php
<?php

use Rapira\Exception\ClosedException;
use Rapira\Exception\WorkDiscardedException;
use Rapira\Grpc\ServerStreamingCall;
use Rapira\Grpc\UnaryCall;

$dispatcher = Rapira\get_dispatcher();

try {
    while (true) {
        $call = $dispatcher->receive();

        try {
            if ($call instanceof ServerStreamingCall) {
                $call->getResponseMetadata()->addHeader('x-stream', '1');
                $call->respond((static function (string $request): \Generator {
                    for ($i = 0; $i < 3; $i++) {
                        yield $request;
                    }
                })($call->getMessage()));
            } elseif ($call instanceof UnaryCall) {
                $call->respond($call->getMessage());
            }
        } catch (WorkDiscardedException) {
            continue;
        }
    }
} catch (ClosedException) {
    return;
}
```

Puedes cargar `[grpc].descriptor_set` desde una URL `http://` o `https://` al arrancar. El interceptor `auth` comprueba tokens bearer con comparación SHA-256 en tiempo constante:

```toml
[grpc]
listen = "127.0.0.1:50051"
descriptor_set = "https://schemas.example.com/echo/v1/api.binpb"
reflection = true
interceptors = ["auth"]

[grpc.auth]
tokens_file = "grpc-tokens"

[grpc.pool]
entrypoint = "grpc.php"
mode = "dispatcher"
workers = 2
```

Prueba el endpoint de streaming con `grpcurl`:

```sh
grpcurl -plaintext -H 'authorization: Bearer ci.deploy-token' -d '{"text":"hello"}' 127.0.0.1:50051 example.v1.Echo/Watch
```

Consulta [Llamadas server-streaming](/es/docs/grpc/#server-streaming), [Cargar el descriptor set desde una URL](/es/docs/grpc/#descriptor-set-url) y [Autenticación](/es/docs/grpc/#authentication).

### Empaquetar aplicaciones con `rapira pack` y el VFS `/app` {#v0-10-0-pack icon="package" badge="major"}

`rapira pack` incrusta tu aplicación PHP, `rapira.toml` y un `php.ini` opcional en un ejecutable `rapira` ELF de 64 bits en Linux o Mach-O en macOS.

Empaqueta un directorio de aplicación y ejecuta el binario resultante directamente desde memoria:

```bash
rapira pack . -o dist/my-app --php-ini php.ini
./dist/my-app
```

Combina un [binario estático para Linux](/es/docs/intro/installation/#static-linux) con `--base` para crear un único ejecutable autocontenido con PHP y tu aplicación incrustados:

```bash
rapira pack . -o dist/my-app --base ./rapira-v0.10.0-php8.6-linux-x86_64-static/bin/rapira
./dist/my-app
```

> [!NOTE]
> **El VFS `/app` en memoria requiere PHP 8.5 o posterior**
>
> En PHP 8.5 y PHP 8.6, el ejecutable empaquetado monta tus archivos en solo lectura en memoria en `/app` sin extraer archivos. Admite streams PHP, `stat`, `glob`, `SplFileInfo`, `SplFileObject`, `opcache.preload`, `open_basedir`, archivos estáticos y `Exchange::sendFile()`.

En PHP 8.4, o cuando una aplicación necesita archivos en disco, extrae el paquete una vez con `--extract-dir` o `RAPIRA_EXTRACT_DIR`:

```bash
./dist/my-app --extract-dir /var/cache/my-app
```

Consulta [Empaquetar una aplicación](/es/docs/packing/), [VFS `/app` en memoria](/es/docs/packing/#vfs) y [Extraer a disco](/es/docs/packing/#extract-dir).

### Runtime ZTS de proceso único y controles del pool {#v0-10-0-runtime icon="layers" badge="major"}

v0.10 añade [variables de entorno del pool](/es/docs/configuration/#http-pool-env), relojes de ejecución de CPU, espera ante fallos de arranque, [inspección de objetos vivos](/es/docs/worker/#object-inspection) y recargas coordinadas de OPcache.

Configura variables de entorno del pool, medición de tiempo de CPU y límites de arranque en `rapira.toml`:

```toml
[server]
pidfile = "/run/rapira.pid"
stop_timeout_secs = 30

[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "public/index.php"
mode = "worker"
workers = 4
execution_clock = "cpu"
max_boot_failures = 5
request_terminate_timeout_secs = 30

[http.pool.env]
APP_ENV = "prod"
APP_DEBUG = "0"
```

Inspecciona objetos PHP vivos en modo Worker o Dispatcher sin añadir referencias fuertes:

```php
$counts = \Rapira\count_objects();
\Rapira\log('live objects', \Rapira\LogLevel::Info, [
    'orders' => $counts[App\Order::class] ?? 0,
]);

$instances = \Rapira\get_objects([App\Order::class]);
foreach ($instances as $order => $_) {
    // Inspecciona de forma débil cada objeto retenido.
}
```

En Linux y macOS, cambia un enlace simbólico de despliegue y recarga todos los pools con reinicios coordinados de OPcache:

```bash
ln -sfn /srv/releases/2026-12-03 /srv/current
kill -HUP "$(cat /run/rapira.pid)"
```

Consulta [Modelo de procesos](/es/docs/process-model/), [La tabla `[http.pool]`](/es/docs/configuration/#http-pool) y [Códigos de salida](/es/docs/cli/#exit-codes).

### Middleware de compresión HTTP y rendimiento de E/S {#v0-10-0-http icon="bolt"}

Las conexiones HTTP se ejecutan en shards de E/S `LocalSet` dedicados de un solo hilo con análisis multiparte en streaming y fragmentos de cuerpo sin procesar sin copia.

Activa la compresión integrada de respuestas `zstd` y `gzip` con `"compress"` en `http.middleware`:

```toml
[http]
listen = "127.0.0.1:8000"
middleware = ["compress", "static"]

[http.compress]
min_size = 1024
gzip_level = 4
zstd_level = 3

[http.static]
root = "public"
forbid = [".php"]
```

> [!TIP]
> Coloca `"compress"` antes de `"static"` en `http.middleware` para comprimir tanto archivos estáticos como respuestas de PHP.

Verifica la compresión con `curl`:

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
curl -i -H 'Accept-Encoding: zstd, gzip' http://127.0.0.1:8000/app.js
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
curl.exe -i -H "Accept-Encoding: zstd, gzip" http://127.0.0.1:8000/app.js
```
{{< /code-tab >}}
{{< /code-group >}}

El middleware estático comparte su caché de archivos en todo el proceso del servidor y detecta renombrados atómicos por identidad de archivo. También confina los enlaces simbólicos dentro de la raíz estática configurada tanto en disco como en el VFS `/app`.

Consulta [La tabla `[http.compress]`](/es/docs/configuration/#http-compress), [Peticiones y respuestas HTTP](/es/docs/http/) y [Archivos estáticos](/es/docs/static-files/).

### Binarios estáticos para Linux, imágenes Distroless y PHP 8.6 {#v0-10-0-distribution icon="download"}

v0.10 añade compilaciones de PHP 8.6 y archivos estáticos para Linux de un solo binario (`-static.tar.gz` para PHP 8.5 y 8.6). También distribuye imágenes de contenedor Distroless sin usuario root en `gcr.io/distroless/cc-debian13:nonroot`. Las imágenes de contenedor se reconstruyen automáticamente cuando se actualizan las imágenes base oficiales de PHP o Distroless.

Descarga y comprueba un binario estático para Linux:

```bash
curl -LO https://github.com/rapira-rs/rapira/releases/download/v0.10.0/rapira-v0.10.0-php8.6-linux-x86_64-static.tar.gz
curl -LO https://github.com/rapira-rs/rapira/releases/download/v0.10.0/rapira-v0.10.0-SHA256SUMS.txt
sha256sum -c --ignore-missing rapira-v0.10.0-SHA256SUMS.txt
tar xzf rapira-v0.10.0-php8.6-linux-x86_64-static.tar.gz
./rapira-v0.10.0-php8.6-linux-x86_64-static/bin/rapira --version
```

Ejecuta una aplicación en un contenedor Distroless de solo lectura:

```dockerfile
FROM ghcr.io/rapira-rs/rapira:php8.6 AS builder
WORKDIR /src
COPY . /src
RUN rapira pack /src -o /usr/local/bin/my-app

FROM ghcr.io/rapira-rs/rapira:php8.6-distroless
COPY --from=builder /usr/local/bin/my-app /usr/local/bin/my-app
ENTRYPOINT ["/usr/local/bin/my-app"]
CMD []
```

```bash
docker build -t my-app .
docker run --init --read-only --tmpfs /tmp:rw,mode=1777 -p 8000:8000 my-app
```

Consulta [Binarios estáticos para Linux](/es/docs/intro/installation/#static-linux), [Distroless](/es/docs/intro/installation/#distroless) y [Descargar](/es/download/).

## Versiones anteriores {#earlier-releases}

- **[v0.9.2](https://github.com/rapira-rs/rapira/releases/tag/v0.9.2)** (2026-11-01): Reciclaje de la aplicación al alcanzar `max_requests` y al recargar, `HttpDispatcherInfo::serverName()` y `serverPort()`, correcciones de drenaje HTTP/gRPC y la extensión Sodium. Lee el [artículo sobre Rapira 0.9.2](/es/blog/rapira-0-9-2/).
- **[v0.9.1](https://github.com/rapira-rs/rapira/releases/tag/v0.9.1)** (2026-10-07): Corrección de fallos de `isCancelled()` e `isFinalized()` en compilaciones de release para x86-64 y manejo de cabeceras `Transfer-Encoding` y `Connection` en HTTP/1.1.
- **[v0.9.0](https://github.com/rapira-rs/rapira/releases/tag/v0.9.0)** (2026-10-05): Pools de workers HTTP y gRPC independientes, plugin unario gRPC/gRPC-Web/Connect con autenticación por token bearer, `/metrics` de Prometheus, sondas `/livez` y `/readyz` y extensiones de PHP incluidas.
- **[v0.8.1](https://github.com/rapira-rs/rapira/releases/tag/v0.8.1)** (2026-09-05): Distribución mejorada de conexiones HTTP entre workers en Linux.
- **[v0.8.0](https://github.com/rapira-rs/rapira/releases/tag/v0.8.0)** (2026-09-02): Servidor HTTP/1.1 con Hyper y Tower, API en tiempo de ejecución `\Rapira\Mode` y servicio de archivos estáticos con caché en memoria.

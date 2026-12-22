---
title: Configuración
description: "Todas las claves de rapira.toml, sus tipos, valores predeterminados y reglas de validación."
---

Pasa la ruta del archivo de configuración como único argumento a `rapira serve` (un ejecutable empaquetado carga su `rapira.toml` incrustado automáticamente; consulta [Empaquetar una aplicación](/es/docs/packing)):

```sh
rapira serve /etc/rapira/rapira.toml
```

Configura al menos una sección de protocolo: `[http]`, `[grpc]` o ambas. Las secciones opcionales son `[kv.<name>]` (almacenamiento clave-valor), `[observability]` (métricas y sondas de salud), `[otel]` (exportación de trazas OpenTelemetry), `[server]` (ajustes globales del servidor) y `[log]` (registro en stderr). Las claves omitidas usan valores predeterminados integrados.

> [!NOTE]
> **¿Actualizas desde v0.9?** v0.10 renombra `[supervisor]` a `[server]`, `process_control_timeout_secs` a `stop_timeout_secs` y `processes` a `workers`, y elimina `max_memory_mb` e `io_threads`. Consulta [Cambios incompatibles y cómo actualizar](/es/docs/releases/#v0-10-0-breaking-changes).

## `rapira.toml` completo

Cada pool activado requiere `entrypoint`. Algunas funcionalidades emparejan un elemento de lista con una tabla: `"static"` requiere `[http.static]` (con `root`), `"compress"` acepta una tabla opcional `[http.compress]`, y gRPC `"auth"` requiere `[grpc.auth]`.

```toml
[http]
listen = "127.0.0.1:8000"
server_name = "localhost"             # Opcional. Establece SERVER_NAME para PHP.
server_port = 8000                    # Opcional. Toma por defecto el puerto TCP de escucha.
max_body_size_mb = 8                  # Opcional. Devuelve 413 para cuerpos de petición mayores.
write_timeout_secs = 30               # Opcional. Cierra conexiones tras escrituras bloqueadas.
keepalive_timeout_secs = 60           # Opcional. Limita esperas inactivas y lecturas de petición.
middleware = ["compress", "static"]   # Opcional. Se ejecuta de fuera hacia dentro.

[http.static]                         # Obligatorio cuando middleware contiene "static".
root = "public"                       # Obligatorio. Las rutas relativas usan el directorio de este archivo.
forbid = [".php"]                     # Opcional. Sufijos que nunca se sirven como archivos estáticos.

[http.compress]                       # Opcional cuando middleware contiene "compress".
min_size = 1024                       # Opcional. Tamaño mínimo de respuesta en bytes.
gzip_level = 4                        # Opcional. Nivel de compresión 1..=9.
zstd_level = 3                        # Opcional. Nivel de compresión 1..=19.

[http.sendfile]                       # Opcional. Define la raíz de sendFile() en modo Dispatcher.
root = "public"                       # Opcional. Toma por defecto el directorio del script de entrada.

[http.uploads]                        # Opcional. Límites multiparte en modo Dispatcher.
dir = "/var/spool/rapira"             # Opcional. Toma por defecto el directorio temporal del sistema.
max_file_size_mb = 2                  # Opcional. Limita una parte de archivo.
max_field_size_kb = 256               # Opcional. Limita una parte de campo.
max_files = 20                        # Opcional. Limita partes de archivo por petición.
max_parts = 1024                      # Opcional. Limita todas las partes por petición.
max_part_headers = 32                 # Opcional. Limita cabeceras por parte.

[http.pool]                           # Pool de workers para la escucha HTTP.
entrypoint = "index.php"              # Las rutas relativas usan el directorio de este archivo.
mode = "dispatcher"                   # "classic", "worker" o "dispatcher". Por defecto: "dispatcher".
workers = 4                           # Número fijo de hilos worker.
max_requests = 0                      # Recicla la aplicación tras esta cantidad de unidades. 0 desactiva.
max_boot_failures = 5                 # Fallos de arranque consecutivos antes de salir con 70. 0 permite reintentos ilimitados.
request_terminate_timeout_secs = 0    # Límite de reloj de pared del watchdog por unidad. 0 desactiva.
execution_clock = "wall"              # "wall" o "cpu" para temporizadores por hilo en Linux. Por defecto: "wall".

[http.pool.env]                       # Opcional. Variables de entorno del pool para PHP.
APP_ENV = "prod"

[grpc]
listen = "127.0.0.1:50051"
descriptor_set = "api.binpb"          # Obligatorio. Ruta de archivo o URL http(s) de un FileDescriptorSet.
services = ["example.v1.Echo"]        # Opcional. Toma por defecto servicios de nivel superior en el conjunto.
reflection = false
default_timeout_secs = 30             # Opcional. Plazo cuando el cliente no envía timeout.
max_timeout_secs = 60                 # Opcional. Tope máximo para timeouts de cliente.
keepalive_interval_secs = 10          # Opcional. Segundos de inactividad antes de un PING HTTP/2.
keepalive_timeout_secs = 10           # Opcional. Cierra conexiones sin respuesta al PING.
interceptors = ["auth"]               # Opcional. Se ejecutan en el orden de la lista.

[grpc.auth]                           # Obligatorio cuando interceptors contiene "auth".
tokens_file = "grpc-tokens"           # Obligatorio. Un token bearer por línea.

[grpc.pool]
entrypoint = "grpc.php"
mode = "dispatcher"                   # Modo obligatorio para gRPC.
workers = 4
max_requests = 0
max_boot_failures = 5
request_terminate_timeout_secs = 0
execution_clock = "wall"

[observability]                       # Opcional. Hilo dedicado sin PHP para métricas y sondas.
listen = "127.0.0.1:9180"             # Obligatorio.
keepalive_timeout_secs = 60           # Opcional.

[observability.metrics]               # Activa GET /metrics. Activa esto, las sondas o ambos.

[observability.probes]                # Activa GET /livez y GET /readyz.

[otel]                                # Opcional. Exportación de trazas OTLP de OpenTelemetry.
endpoint = "http://127.0.0.1:4318"    # Opcional. Toma por defecto las variables OTEL_*, localhost:4318 (HTTP) o localhost:4317 (gRPC).
protocol = "http/protobuf"            # "http/protobuf", "http/json" o "grpc".
service_name = "my-php-app"           # Opcional. Anula OTEL_SERVICE_NAME.

[otel.headers]                        # Opcional. Cabeceras de metadatos para peticiones OTLP.
authorization = "Bearer ..."

[kv.cache]                            # Opcional. Almacenamiento KV compartido en memoria.
driver = "memory"
memory_limit_mb = 64                  # Opcional. Límite de peso en MiB. Por defecto: 64.
key_limit_bytes = 4096                # Opcional. Máximo de bytes de clave. Por defecto: 4096.
sweep_interval_sec = 60               # Opcional. Intervalo de barrido de expiración en segundos. 0 desactiva.

[kv.sessions]                         # Opcional. Almacenamiento KV con Redis o Valkey.
driver = "redis"
url = "redis://127.0.0.1:6379/0"      # Es obligatorio uno de url, cluster o sentinel.
prefix = "sess:"                      # Opcional. Prefijo de bytes antepuesto a las claves.
timeout_ms = 5000                     # Opcional. Timeout por operación en ms.
connect_timeout_ms = 2000             # Opcional. Timeout de conexión al arrancar en ms.

[server]                              # Opcional. Ajustes globales del servidor.
pidfile = "/run/rapira.pid"           # Opcional. Las rutas relativas usan el directorio de este archivo.
stop_timeout_secs = 30                # Plazo total para drenaje de conexiones y cierre de PHP.

[log]                                 # Opcional. Registro en stderr.
level = "error"                       # "error", "warn", "info", "debug" o "trace". Por defecto: "error".
format = "plain"                      # "plain" o "json". Por defecto: "plain".

[log.targets]                         # Opcional. Anulaciones de nivel por target.
php = "debug"
http = "warn"
```

## La sección `[http]`

Define la escucha HTTP, la identidad CGI del servidor, los límites del cuerpo y la cadena de middleware.

| Clave | Tipo | Por defecto | Significado |
| --- | --- | --- | --- |
| `listen` | cadena | `"127.0.0.1:8000"` | Dirección de escucha: `host:port` (IPv4 o IPv6 entre corchetes como `[::1]:8000`), `:port` (todo IPv4), `[::]:8080` (todo IPv6) o `unix:/run/rapira.sock` (solo Linux y macOS; Windows solo admite TCP). Rechaza nombres de host y puertos sin prefijo. |
| `server_name` | cadena | `"localhost"` | Valor para `$_SERVER['SERVER_NAME']`. |
| `server_port` | entero | puerto de escucha, u `80` para `unix:` | Valor para `$_SERVER['SERVER_PORT']`. Defínelo cuando un proxy usa otro puerto. |
| `max_body_size_mb` | entero | `8` | Cuerpo máximo de petición en MiB (mínimo `1`). Cuerpos mayores reciben `413`. |
| `write_timeout_secs` | entero | `30` | Duración máxima de escritura bloqueada (`1` a `86400`) antes de cerrar la conexión. |
| `keepalive_timeout_secs` | entero | `60` | Límite de tiempo (`1` a `86400`) para esperas keep-alive inactivas, lecturas de cabecera y pausas entre tramas del cuerpo de petición. Un cuerpo detenido recibe `408` antes de cerrarse. |
| `middleware` | lista de cadenas | vacía | Middleware ejecutado antes que PHP en orden de lista (`"static"`, `"compress"`). Rechaza duplicados, nombres desconocidos, tablas obligatorias ausentes y tablas de middleware sin usar. |

### La tabla `[http.static]`

Sirve archivos coincidentes de `GET` y `HEAD` antes de que PHP se ejecute. Rutas ocultas, rutas de directorio y peticiones no coincidentes pasan a PHP. Consulta [Archivos estáticos](/es/docs/static-files).

| Clave | Tipo | Por defecto | Significado |
| --- | --- | --- | --- |
| `root` | cadena | obligatorio | Directorio servido. Las rutas relativas usan como base el directorio del archivo de configuración. Debe existir y tener permiso de búsqueda al arrancar. |
| `forbid` | lista de cadenas | `[".php"]` | Sufijos que nunca se sirven como archivos estáticos. Cada entrada empieza por `.`, tiene al menos dos caracteres y no contiene `/` ni espacios en blanco. La coincidencia ASCII no distingue mayúsculas/minúsculas; una lista explícita reemplaza la predeterminada. |

### La tabla `[http.compress]` {#http-compress}

Comprime respuestas HTTP con `zstd` o `gzip` según `Accept-Encoding`. Añade `"compress"` a `http.middleware` para activar los valores predeterminados. La tabla `[http.compress]` es opcional. `http.middleware` se ejecuta de fuera hacia dentro. Pon `"compress"` antes de `"static"` (`["compress", "static"]`) para comprimir archivos estáticos y respuestas PHP. Pon `"compress"` después de `"static"` para comprimir solo respuestas PHP.

Rapira comprime únicamente respuestas `2xx` distintas de `204` a `206`. Omite `Cache-Control: no-transform`, cabeceras `Content-Encoding` o `Content-Range` existentes, `Content-Digest` o `Repr-Digest`, y porciones de bytes de `sendFile()` en modo Dispatcher. Las llamadas a `sendFile()` de archivo completo y las respuestas en streaming de Dispatcher se comprimen con normalidad. Para respuestas `HEAD` distintas de `304`, Rapira comprueba `min_size` frente a la longitud del cuerpo omitido cuando está disponible, y omite `Content-Encoding` cuando no se conoce la longitud. Las respuestas `304` elegibles y las respuestas `HEAD` sin longitud conocida siguen recibiendo `Vary: Accept-Encoding`. Rapira debilita sus valores `ETag` fuertes cuando el cliente acepta compresión.

| Clave | Tipo | Por defecto | Significado |
| --- | --- | --- | --- |
| `min_size` | entero | `1024` | Tamaño mínimo de respuesta en bytes antes de aplicar compresión. |
| `gzip_level` | entero | `4` | Nivel de compresión Gzip (`1` a `9`). |
| `zstd_level` | entero | `3` | Nivel de compresión Zstd (`1` a `19`). |

### La tabla `[http.sendfile]` {#the-http-sendfile-table}

Restringe qué directorio puede leer `Rapira\Http\Exchange::sendFile()` en modo Dispatcher. Los modos Classic y Worker aceptan esta tabla sin efecto. Rapira resuelve la raíz una vez por instancia de aplicación en la primera llamada a `sendFile()` y resuelve cada ruta solicitada en cada llamada. Los cambios de enlaces simbólicos en la raíz surten efecto al siguiente inicio o recarga de la aplicación.

| Clave | Tipo | Por defecto | Significado |
| --- | --- | --- | --- |
| `root` | cadena | directorio de `http.pool.entrypoint` | Directorio raíz permitido para `sendFile()`. Las rutas relativas usan como base el directorio del archivo de configuración. |

Si la raíz no existe en la primera llamada a `sendFile()`, Rapira registra una advertencia. Después rechaza toda ruta hasta el siguiente inicio o recarga de la aplicación. Crea el directorio antes de iniciar Rapira.

### La tabla `[http.uploads]` {#the-http-uploads-table}

Define límites para el análisis de `multipart/form-data` en el host en modo Dispatcher. Los modos Classic y Worker analizan cuerpos multiparte en PHP usando los límites de `php.ini` y rechazan esta tabla al arrancar.

| Clave | Tipo | Por defecto | Significado |
| --- | --- | --- | --- |
| `dir` | cadena | directorio temporal del sistema | Directorio base para las subidas. Las rutas relativas parten del directorio del archivo de configuración. Cada servidor mantiene un bloqueo exclusivo sobre `rapira-spool-<pid>` o `rapira-spool-<pid>-<n>` si el nombre está en uso. Al arrancar, Rapira elimina los directorios obsoletos solo si puede bloquearlos. Al detenerse, Rapira elimina su directorio después de liberar el último archivo subido. |
| `max_file_size_mb` | entero | `2` | Tamaño máximo por archivo en MiB. |
| `max_field_size_kb` | entero | `256` | Tamaño máximo por campo de formulario en KiB. |
| `max_files` | entero | `20` | Máximo de partes de archivo por petición. |
| `max_parts` | entero | `1024` | Máximo total de partes por petición. |
| `max_part_headers` | entero | `32` | Máximo de cabeceras por parte. |

Cada límite debe ser como mínimo `1`. Las peticiones que superen cualquier límite reciben `413`.

### La tabla `[http.pool]` {#http-pool}

Configura el pool de hilos worker de PHP para HTTP. Consulta [Modelo de procesos](/es/docs/process-model).

| Clave | Tipo | Por defecto | Significado |
| --- | --- | --- | --- |
| `entrypoint` | cadena | obligatorio | Ruta del script de entrada PHP (archivo regular legible). Las rutas relativas usan como base el directorio del archivo de configuración. |
| `mode` | `"classic"` \| `"worker"` \| `"dispatcher"` | `"dispatcher"` | Modo de ejecución (`classic`, `worker` o `dispatcher`). Consulta [Modos de ejecución](/es/docs/execution-modes). |
| `workers` | entero | CPUs disponibles, o `1` | Número de hilos worker (mínimo `1`). Usar más de un worker entre todos los pools con OPcache activado requiere PHP 8.4.29+, 8.5.14+ o 8.6.1+; en versiones de parche anteriores, fija el total de workers en `1` o define `opcache.enable = 0` en `php.ini`. |
| `max_requests` | entero | `0` | Umbral de reciclaje de la aplicación en modos Worker y Dispatcher. Rapira añade un desplazamiento aleatorio de hasta la mitad del límite para evitar reciclajes simultáneos. Classic lo ignora; `0` lo desactiva. |
| `max_boot_failures` | entero | `5` | Arranques fallidos consecutivos antes de salir con `70` (cuando el pool no ha atendido ninguna unidad). Un arranque correcto reinicia la cuenta. Classic lo ignora; `0` desactiva el límite. |
| `request_terminate_timeout_secs` | entero | `0` | Límite de reloj de pared del watchdog (`0` a `86400`) por unidad. Interrumpe PHP y despierta escrituras bloqueadas al límite; sale con `124` si todos los workers siguen bloqueados 5 segundos después. `0` lo desactiva. |
| `execution_clock` | `"wall"` \| `"cpu"` | `"wall"` | Reloj para `max_execution_time` de PHP en compilaciones Linux con temporizadores por hilo. `"wall"` cuenta el tiempo transcurrido. `"cpu"` cuenta solo tiempo de CPU del hilo worker, excluyendo `sleep()` y esperas de E/S. Compilaciones fuera de Linux aceptan `"cpu"` y usan el temporizador de la plataforma. |
| `[http.pool.env]` | tabla de cadena a cadena | vacía | Variables de entorno del pool para PHP. Consulta [La tabla `[http.pool.env]`](#http-pool-env). |

### La tabla `[http.pool.env]` {#http-pool-env}

Las claves son nombres de variables de entorno y los valores deben ser cadenas (valores que no son cadenas hacen fallar el arranque). Rapira no expande `$VAR` ni `${VAR}` dentro de los valores.

```toml
[http.pool.env]
APP_ENV = "prod"
APP_DEBUG = "0"
```

El arranque rechaza nombres vacíos, nombres que contienen `=` o NUL, y valores que contienen NUL.

Las variables del pool se aplican solo a su propio pool (`[http.pool.env]` está aislado de los workers gRPC y `[grpc.pool.env]` de los workers HTTP). Las entradas del pool sobrescriben variables homónimas del entorno de arranque. Otras variables de arranque siguen visibles para `getenv()`, `$_SERVER` de arranque y `$_ENV` de arranque (cuando `variables_order` incluye `E`).

En los modos Classic y Worker, el `$_SERVER` de cada petición incluye entradas de `[http.pool.env]` y ninguna otra variable de entorno del proceso. Las variables de petición sobrescriben entradas homónimas del pool (por ejemplo, `SERVER_SOFTWARE = "x"` sigue dando `$_SERVER['SERVER_SOFTWARE'] === 'Rapira'`, mientras `getenv('SERVER_SOFTWARE')` devuelve `'x'`). En modo Dispatcher, `$_SERVER` conserva sus valores de arranque incluido `[http.pool.env]`.

`getenv()` comprueba primero escrituras locales del hilo hechas con `putenv()`, después `[http.pool.env]` y después el entorno de arranque del proceso. `putenv()` dura una petición en modo Classic y una instancia de aplicación en los modos Worker y Dispatcher sin mutar el entorno del sistema operativo. `${NAME}` en `parse_ini_file()` y `parse_ini_string()` lee la misma tabla por capas. Bibliotecas nativas y procesos hijos sin entorno explícito heredan solo el entorno de arranque del sistema operativo. Pasa `getenv()` a `proc_open()` para reenviar valores del pool y de `putenv()`.

Variables de arranque del proceso como `LD_PRELOAD` o `MIMALLOC_*`, `${VAR}` en `php.ini` y búsquedas de extensiones en `MINIT` se ejecutan antes de que los hilos worker entren en sus pools. Ninguno de ellos ve `[http.pool.env]`.

## La sección `[grpc]` {#grpc}

Activa gRPC, gRPC-Web y Connect en una escucha. Consulta [gRPC](/es/docs/grpc).

| Clave | Tipo | Por defecto | Significado |
| --- | --- | --- | --- |
| `listen` | cadena | `"127.0.0.1:50051"` | Dirección TCP o ruta de socket `unix:` (misma sintaxis que `http.listen`; solo TCP en Windows). |
| `descriptor_set` | cadena | obligatorio | Ruta de archivo o URL `http://`/`https://` de un `google.protobuf.FileDescriptorSet` binario con importaciones (`buf build --as-file-descriptor-set` o `protoc --include_imports`). Consulta [Cargar desde una URL](/es/docs/grpc#descriptor-set-url). |
| `services` | lista de cadenas | sin definir | Nombres completos de servicio a atender. Toma por defecto los servicios en archivos que ningún otro archivo del conjunto importa. No puede estar vacía si se define. |
| `reflection` | booleano | `false` | Activa `grpc.reflection.v1` y `v1alpha`. |
| `default_timeout_secs` | entero | sin definir | Plazo para llamadas sin timeout de cliente. Sin definir implica sin plazo. |
| `max_timeout_secs` | entero | sin definir | Tope máximo para timeouts de cliente. Sin definir implica sin tope. |
| `keepalive_interval_secs` | entero | `10` | Segundos de inactividad (`1` a `86400`) antes de un PING keepalive HTTP/2 (solo HTTP/2). |
| `keepalive_timeout_secs` | entero | `10` | Segundos (`1` a `86400`) de espera para una respuesta PING antes de cerrar. |
| `interceptors` | lista de cadenas | vacía | Interceptores previos a PHP en orden de lista (solo `"auth"`). Rechaza duplicados, nombres desconocidos, tablas ausentes y `[grpc.auth]` sin usar. |

El arranque falla si Rapira no puede leer, descargar o decodificar el descriptor set, si faltan importaciones o si el conjunto no define ningún servicio atendible. El arranque también falla si `services` lista un nombre inexistente, un duplicado o los servicios integrados de salud o reflexión, o si `default_timeout_secs` supera `max_timeout_secs`.

### La tabla `[grpc.auth]` {#grpc-auth}

Exige un token bearer válido antes de invocar a PHP. Consulta [Autenticación](/es/docs/grpc#authentication).

| Clave | Tipo | Por defecto | Significado |
| --- | --- | --- | --- |
| `tokens_file` | cadena | obligatorio | Ruta a un archivo con un [token bearer RFC 6750](https://www.rfc-editor.org/rfc/rfc6750#section-2.1) por línea (al menos un token). Las rutas relativas usan como base el directorio del archivo de configuración. Recorta espacios y omite líneas en blanco y comentarios `#`. |

### La tabla `[grpc.pool]` {#grpc-pool}

Usa las mismas claves y valores predeterminados que [`[http.pool]`](#http-pool) con `entrypoint` obligatorio y `mode = "dispatcher"` (Rapira rechaza los modos Classic y Worker). `[grpc.pool.env]` sigue las mismas reglas que [`[http.pool.env]`](#http-pool-env).

HTTP y gRPC pueden ejecutarse juntos en un servidor con pools y scripts de entrada separados. Rapira lee el descriptor set y el archivo de tokens una vez al arrancar; reinicia Rapira después de modificarlos.

## La sección `[observability]` {#observability}

Inicia un hilo dedicado sin PHP (`rapira-obs`) que sirve métricas y sondas de salud por HTTP. Requiere `[http]` o `[grpc]` en el mismo archivo. Consulta [Métricas y comprobaciones de estado](/es/docs/observability).

| Clave | Tipo | Por defecto | Significado |
| --- | --- | --- | --- |
| `listen` | cadena | obligatorio | Dirección de escucha usando la sintaxis de `http.listen` (solo TCP en Windows). No debe entrar en conflicto con `http` ni `grpc`. |
| `keepalive_timeout_secs` | entero | `60` | Límite de tiempo (`1` a `86400`) para esperas inactivas y lecturas de cabecera. |
| `[observability.metrics]` | tabla vacía | ausente | Activa `GET /metrics` en formato texto de Prometheus. |
| `[observability.probes]` | tabla vacía | ausente | Activa `GET /livez` y `GET /readyz`. |

Activa al menos una subtabla. Ninguna subtabla acepta claves.

## La sección `[otel]` {#otel}

Configura la exportación de trazas OTLP para spans de servidor HTTP y gRPC del host y llamadas PHP a `Rapira\OpenTelemetry\export_span()`. Requiere `[http]` o `[grpc]` en el mismo archivo. Consulta [OpenTelemetry](/es/docs/opentelemetry/).

| Clave | Tipo | Por defecto | Significado |
| --- | --- | --- | --- |
| `endpoint` | cadena | sin definir | URL OTLP `http://` o `https://` con host. Añade `/v1/traces` en rutas vacías o `/` para protocolos HTTP, y elimina una `/` final para `grpc`. Anula `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` y `OTEL_EXPORTER_OTLP_ENDPOINT`. |
| `protocol` | `"http/protobuf"` \| `"http/json"` \| `"grpc"` | `"http/protobuf"` | Protocolo de transporte OTLP. Anula `OTEL_EXPORTER_OTLP_TRACES_PROTOCOL` y `OTEL_EXPORTER_OTLP_PROTOCOL`. |
| `service_name` | cadena | sin definir | Atributo de recurso `service.name` no vacío. Anula `OTEL_SERVICE_NAME` y `OTEL_RESOURCE_ATTRIBUTES`. Si los tres están sin definir, usa `unknown_service:<executable>` (normalmente `unknown_service:rapira`) por defecto. |
| `[otel.headers]` | tabla de cadena a cadena | vacía | Cabeceras de metadatos HTTP o gRPC enviadas con las exportaciones OTLP. Se combina con `OTEL_EXPORTER_OTLP_TRACES_HEADERS` (o `OTEL_EXPORTER_OTLP_HEADERS` cuando está sin definir); las cabeceras del entorno anulan las claves coincidentes. |

Rapira activa OpenTelemetry cuando `[otel]` está presente, `OTEL_TRACES_EXPORTER=otlp`, o una variable de endpoint OTLP no está vacía, salvo que `OTEL_SDK_DISABLED=true` o `OTEL_TRACES_EXPORTER=none`. Configura el muestreo, el agrupamiento en lotes, la compresión, los timeouts de exportación, los límites de spans y los atributos de recurso mediante variables de entorno `OTEL_*` estándar. Consulta [Configuración y variables de entorno `OTEL_*`](/es/docs/opentelemetry/#configuration).

## La sección `[kv]` {#kv}

Configura almacenamientos clave-valor con nombre accesibles desde PHP mediante `\Rapira\Kv\get_client()`. Requiere `[http]` o `[grpc]` en el mismo archivo. Añade una o más subtablas `[kv.<name>]` con una clave `driver` obligatoria (`"memory"` o `"redis"`). Una tabla `[kv]` vacía hace fallar el arranque. Consulta [Almacenamiento clave-valor](/es/docs/kv/).

### `driver = "memory"` {#kv-memory}

| Clave | Tipo | Por defecto | Significado |
| --- | --- | --- | --- |
| `driver` | cadena | obligatorio | Debe ser `"memory"`. |
| `memory_limit_mb` | entero | `64` | Peso máximo de bytes en MiB entre todos los shards (mínimo `1`). |
| `key_limit_bytes` | entero | `4096` | Longitud máxima de clave en bytes (mínimo `1`). |
| `value_limit_mb` | entero | tope por shard | Tamaño máximo de valor en MiB (mínimo `1`). Por defecto resta `key_limit_bytes` y `128` bytes de sobrecarga de la capacidad de admisión del shard. |
| `sweep_interval_sec` | entero | `60` | Intervalo de escaneo de expiración en segundo plano en segundos (`0` a `86400`; `0` desactiva). |

### `driver = "redis"` {#kv-redis}

| Clave | Tipo | Por defecto | Significado |
| --- | --- | --- | --- |
| `driver` | cadena | obligatorio | Debe ser `"redis"`. |
| `url` | cadena | sin definir | URL independiente `redis://`, `rediss://` o `redis+unix://` (`redis+unix://` es solo para Linux y macOS). |
| `cluster` | lista de cadenas | sin definir | Lista no vacía de URLs semilla de Redis Cluster. |
| `sentinel` | lista de cadenas | sin definir | Lista no vacía de URLs de Redis Sentinel (requiere `service_name`). |
| `service_name` | cadena | sin definir | Nombre de servicio primario de Sentinel (solo en modo Sentinel). |
| `username` | cadena | sin definir | Nombre de usuario ACL de Redis. |
| `password` | cadena | sin definir | Contraseña de Redis (ocultada en errores de arranque y registros). |
| `db` | entero | `0` (o ruta de la URL) | Índice de base de datos (`>= 0`; rechazado en modo Cluster). |
| `prefix` | cadena | `""` | Prefijo de bytes antepuesto a cada clave y eliminado de los resultados. |
| `timeout_ms` | entero | `5000` | Timeout por operación en milisegundos (`1` a `86400000`). |
| `connect_timeout_ms` | entero | `2000` | Timeout de conexión en el arranque, la recuperación de Cluster y la actualización de Sentinel en milisegundos (`1` a `86400000`). |
| `resp3` | booleano | parámetro de la URL (o `false`) | `true` activa RESP3 en todas las topologías; `false` fuerza RESP2 en modo independiente y en Cluster; omitir `resp3` hereda el protocolo de la URL y rechaza protocolos mixtos en las semillas de Cluster. |
| `key_limit_bytes` | entero | `524288` | Longitud máxima de clave en bytes (mínimo `1`; por defecto 512 KiB). |
| `value_limit_mb` | entero | `512` | Tamaño máximo de valor en MiB (`1` a `512`). |

## La sección `[server]` {#server}

Ajustes de proceso globales del servidor. Consulta [En producción](/es/docs/deployment).

| Clave | Tipo | Por defecto | Significado |
| --- | --- | --- | --- |
| `pidfile` | cadena | ninguno | Archivo normal para el PID del servidor. Las rutas relativas parten del directorio del archivo de configuración. Si se configura, cada servidor en ejecución necesita un archivo distinto. |
| `stop_timeout_secs` | entero | `30` | Plazo límite total de apagado en segundos (`1` a `86400`). |

Las conexiones drenan durante `stop_timeout_secs - 5` segundos, o la mitad de `stop_timeout_secs` cuando es inferior a 10 segundos. El valor predeterminado de `30` segundos da 25 segundos para drenaje y 5 segundos para el cierre de PHP.

## La sección `[log]` {#log}

Controla el registro en stderr. Consulta [Registros](/es/docs/logging).

| Clave | Tipo | Por defecto | Significado |
| --- | --- | --- | --- |
| `level` | `"error"` \| `"warn"` \| `"info"` \| `"debug"` \| `"trace"` | `"error"` | Nivel global de registro para todos los targets. |
| `format` | `"plain"` \| `"json"` | `"plain"` | Líneas legibles de terminal (`plain`) o un objeto JSON por línea (`json`). |
| `[log.targets]` | tabla de target a nivel | vacía | Anulaciones de nivel con coincidencia por prefijo por target. Consulta [Anulaciones por target](/es/docs/logging#per-target-overrides). |

Las claves de `[log.targets]` deben empezar con una letra, dígito o `_` y contener solo letras, dígitos, `_`, `:`, `.` o `-`. Entrecomilla las claves que contengan `:` o `.` en TOML:

```toml
[log.targets]
"h2::proto" = "debug"
```

`RUST_LOG` sustituye `level` y `[log.targets]` en una ejecución. `NO_COLOR` desactiva los colores ANSI en formato `plain` cuando no está vacío.

## Reglas de validación

Rapira rechaza tablas desconocidas, claves desconocidas, claves mal ubicadas y valores no válidos al arrancar en lugar de usar valores predeterminados. Las únicas tablas de clave abierta son `[http.pool.env]`, `[grpc.pool.env]`, `[otel.headers]`, `[kv]` (cuyas claves nombran tablas de almacenamiento `[kv.<name>]` con claves estrictas por driver) y `[log.targets]`. Las tablas `env` de los pools rechazan nombres vacíos, nombres con `=` o NUL, y valores con NUL. `[otel.headers]` exige nombres y valores de cabecera HTTP válidos. `[log.targets]` acepta nombres de target que coincidan con [`[log]`](#log).

El número de workers, tamaños de cuerpo y límites de subida deben ser al menos `1`. Todas las claves `*_secs` y `sweep_interval_sec` aceptan de `1` a `86400`, y `request_terminate_timeout_secs` y `sweep_interval_sec` también aceptan `0`. Toda clave `*_ms` acepta de `1` a `86400000`.

> [!WARNING]
> Rapira lee `rapira.toml` una vez al arrancar. Las señales de recarga (`SIGHUP`, `SIGUSR2`) no recargan la configuración; reinicia Rapira después de editar `rapira.toml`.

## Rutas relativas {#relative-paths}

Las rutas relativas se resuelven respecto al directorio que contiene `rapira.toml` para: entrypoints de pools, `grpc.descriptor_set` como archivo, `grpc.auth.tokens_file`, `server.pidfile`, `http.static.root`, `http.sendfile.root`, `http.uploads.dir` y rutas relativas de escucha `unix:`. Un `grpc.descriptor_set` que empieza por `http://` o `https://` es una URL, no una ruta de archivo.

Cuando un binario empaquetado se ejecuta desde el VFS `/app`, las rutas relativas se resuelven bajo `/app` para entrypoints, `http.static.root`, `http.sendfile.root`, `grpc.descriptor_set` como archivo y `grpc.auth.tokens_file`. `http.uploads.dir`, `server.pidfile` y sockets `unix:` usan siempre rutas del host con permiso de escritura. Consulta [Empaquetar una aplicación](/es/docs/packing#vfs).

> [!TIP]
> Mantener `rapira.toml` dentro del directorio de tu aplicación permite escribir rutas relativas portables que siguen funcionando al mover el directorio.

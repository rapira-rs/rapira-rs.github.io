---
title: Almacenamiento clave-valor
description: "Configura y usa el plugin clave-valor nativo de Rapira con los drivers memory y Redis, operaciones asíncronas Rapira\\Future y ajustes TOML de [kv.<name>]."
---

Rapira incluye un plugin clave-valor nativo para caché compartida, almacenamiento de sesiones y coordinación entre hilos worker de PHP. Configura cada almacenamiento bajo `[kv.<name>]` en `rapira.toml` y accede a él desde PHP mediante `\Rapira\Kv\get_client()`.

El binario del servidor incluye dos drivers: `memory` para almacenamiento en memoria de todo el proceso y `redis` para backends Redis y Valkey. Cada operación devuelve un `Rapira\Future`. Iniciar una operación de red retorna de inmediato para que PHP pueda solapar viajes de ida y vuelta en el runtime de E/S del host. Llamar a `await()` bloquea el hilo worker de PHP hasta que llega el resultado.

> [!NOTE]
> El almacenamiento clave-valor nativo y `Rapira\Future` están disponibles en Rapira `v0.12.0` y versiones posteriores.

## Activar el almacenamiento clave-valor {#enabling}

Añade una o más tablas `[kv.<name>]` junto a `[http]` o `[grpc]` en `rapira.toml`:

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "index.php"
mode = "classic"

[kv.cache]
driver = "memory"
memory_limit_mb = 64

[kv.sessions]
driver = "redis"
url = "redis://127.0.0.1:6379/0"
prefix = "sess:"
```

Un archivo de configuración con solo `[kv]` hace fallar el arranque; configura `[http]` o `[grpc]` en el mismo archivo. Una tabla `[kv]` vacía también hace fallar el arranque. Cada tabla de almacenamiento exige una clave `driver` (`"memory"` o `"redis"`), y Rapira rechaza drivers desconocidos o claves de driver desconocidas al arrancar.

Rapira conserva el orden de las tablas `[kv.<name>]` de `rapira.toml`. Llamar a `$client->getStorageNames()` devuelve los nombres configurados en ese orden exacto. Consulta [La sección `[kv]`](/es/docs/configuration/#kv) para ver el esquema completo de claves TOML.

> [!WARNING]
> En Linux y macOS, las señales de recarga (`SIGUSR2`, `SIGHUP`) reciclan las aplicaciones PHP sin recargar los ajustes de `[kv]`. Reinicia Rapira después de editar `[kv.<name>]` en `rapira.toml`.

## Drivers {#drivers}

### Driver de memoria {#driver-memory}

El driver `memory` proporciona un almacenamiento clave-valor en memoria de todo el proceso compartido entre todos los hilos worker de PHP y pools. Los datos persisten entre peticiones, reciclajes de aplicación (`max_requests`) y recargas en Linux y macOS (`SIGUSR2`, `SIGHUP`), y se restablecen cuando el servidor se reinicia.

```toml
[kv.cache]
driver = "memory"
memory_limit_mb = 64
key_limit_bytes = 4096
sweep_interval_sec = 60
```

Consulta [La sección `[kv]` (`memory`)](/es/docs/configuration/#kv-memory) para ver todas las claves, tipos y valores predeterminados de `memory`.

El driver divide `memory_limit_mb` entre shards de caché independientes, y cada shard aplica su propio límite de peso. Cada entrada pesa `128` bytes más la longitud de su clave y la longitud de su valor. Bajo presión de memoria, un shard lleno puede expulsar entradas antes de que expire su TTL incluso cuando otros shards tienen espacio libre.

Cuando `value_limit_mb` está sin definir, Rapira resta `key_limit_bytes` y `128` bytes de sobrecarga de la capacidad de admisión de cada shard. Rapira busca un mínimo de 1 MiB antes de esa deducción cuando `memory_limit_mb` lo permite. Define `value_limit_mb` explícitamente cuando tu aplicación requiera un tamaño mínimo de valor garantizado. El arranque falla si `value_limit_mb` supera lo que un único shard puede admitir dentro de `memory_limit_mb`.

Las lecturas en `get()`, `getMany()`, `has()` y `setTtl()` rechazan claves expiradas de forma diferida. Cuando `sweep_interval_sec` es positivo, una tarea en segundo plano escanea periódicamente el almacenamiento para recuperar entradas expiradas no leídas.

Las operaciones en memoria se ejecutan de forma síncrona en la memoria del proceso, ignoran los timeouts de operación (`withTimeout()`) y devuelven objetos `Rapira\Future` ya completados. Configurar solo almacenamientos `memory` no inicia un runtime de E/S multihilo.

### Driver Redis {#driver-redis}

El driver `redis` se conecta a Redis o Valkey mediante TCP, TLS o sockets de dominio Unix. Admite servidores independientes, Redis Cluster y Redis Sentinel usando el runtime de E/S multihilo del host.

Configura exactamente una clave de topología: `url`, `cluster` o `sentinel`. Rapira se conecta de forma anticipada durante el arranque y hace fallar el arranque si el backend no es alcanzable dentro de `connect_timeout_ms`. Consulta [La sección `[kv]` (`redis`)](/es/docs/configuration/#kv-redis) para ver todas las claves, tipos y valores predeterminados de `redis`.

#### Modo independiente

```toml
[kv.sessions]
driver = "redis"
url = "redis://127.0.0.1:6379/0"
prefix = "sess:"
timeout_ms = 5000
connect_timeout_ms = 2000
resp3 = false
```

Los esquemas de URL admitidos son `redis://` (TCP plano), `rediss://` (TLS con raíces WebPKI incluidas) y `redis+unix://` en Linux y macOS (por ejemplo `redis+unix:///run/redis.sock`). Windows rechaza las URL `redis+unix://` al arrancar. Las claves opcionales `username`, `password`, `db` y `resp3` anulan los campos leídos de `url`. Omitir `resp3` conserva cualquier parámetro de consulta `?protocol=resp3` de `url`, mientras que `resp3 = false` explícito fuerza RESP2.

#### Cluster

```toml
[kv.catalog]
driver = "redis"
cluster = ["redis://127.0.0.1:7001", "redis://127.0.0.1:7002"]
prefix = "cat:"
```

El modo Cluster rechaza `db` y `service_name`. Las escrituras por lotes (`setMany()`), los borrados por lotes (`deleteMany()`) y `clear()` agrupan las claves por ranura hash CRC16 para que cada lote apunte a un único primario. Las claves que comparten una etiqueta hash `{tag}` se asignan a la misma ranura. Definir `resp3 = true` activa RESP3 y `resp3 = false` fuerza RESP2 en todas las semillas; omitir `resp3` hereda el protocolo de las URLs semilla y rechaza protocolos mixtos. El modo Cluster también rechaza sockets Unix, modos TLS mixtos, credenciales en línea mixtas o asimétricas cuando `username` o `password` no están definidos, y bases de datos distintas entre semillas. La recuperación en segundo plano de Cluster usa un enfriamiento de 1 segundo.

#### Sentinel

```toml
[kv.sessions]
driver = "redis"
sentinel = ["redis://127.0.0.1:26379", "redis://127.0.0.1:26380"]
service_name = "mymaster"
db = 0
```

El modo Sentinel exige un `service_name` no vacío. Todas las URLs en `sentinel` deben usar el mismo modo TLS (todas `redis://`, todas `rediss://` o todas `rediss://.../#insecure`). Las conexiones al primario heredan ese esquema TLS automáticamente.

Los errores de conexión irrecuperables, `READONLY`, `MASTERDOWN` y los timeouts de operación disparan una actualización en segundo plano del primario (con un intervalo de enfriamiento de 500 ms) fuera del timeout de operación del llamador. Las lecturas correctas pueden continuar en un primario degradado hasta que una escritura o un error dispara la actualización. Rapira devuelve la `StorageException` original a PHP sin reintentar automáticamente la operación fallida.

#### Precisión de TTL, `clear()` y raíces TLS

Los TTL de Redis usan precisión de milisegundos (`PX` y `PEXPIRE`). Los TTL positivos en microsegundos se redondean hacia arriba a milisegundos enteros con un mínimo de `1` milisegundo (`1` a `1000` microsegundos pasan a ser `1` milisegundo).

`clear()` actúa únicamente sobre el ámbito configurado del almacenamiento:

- **Modo independiente o Sentinel sin `prefix`:** Ejecuta `FLUSHDB ASYNC` en la base de datos configurada.
- **Modo independiente o Sentinel con `prefix`:** Escanea las claves coincidentes con `SCAN` (`COUNT 500`) usando un patrón glob escapado y las elimina con `UNLINK`.
- **Cluster:** Verifica la cobertura completa de primarios de las 16,384 ranuras mediante `CLUSTER SLOTS`, escanea cada primario y desvincula las claves coincidentes por ranura hash.

> [!NOTE]
> Las conexiones TLS (`rediss://`) confían en los certificados raíz WebPKI de Mozilla incluidos e ignoran el almacén de certificados del sistema operativo. Usa certificados firmados por una autoridad WebPKI pública o termina TLS privado en un proxy local.

## API de PHP {#php-api}

La API PHP de KV funciona en los modos [Classic](/es/docs/classic/), [Worker](/es/docs/worker/) y [Dispatcher](/es/docs/dispatcher/) bajo `rapira serve`.

Llama a `\Rapira\Kv\get_client()` para obtener el manejador `Rapira\Kv\KvClient`. Si `[kv]` no está configurado en `rapira.toml`, `\Rapira\Kv\get_client()` lanza `Rapira\Exception\NoClientError`.

| Método | Firma | Comportamiento |
| --- | --- | --- |
| `Rapira\Kv\get_client` | `get_client(): KvClient` | Devuelve el manejador de cliente KV, o lanza `Rapira\Exception\NoClientError`. |
| `KvClient::getStorage` | `getStorage(string $name): KvStorage` | Devuelve el manejador del almacenamiento indicado, o lanza `Rapira\Kv\Exception\NoStorageError`. |
| `KvClient::getStorageNames` | `getStorageNames(): array` | Devuelve `list<non-empty-string>` en el orden de `rapira.toml`. |
| `KvStorage::name` | `name(): string` | Devuelve el nombre configurado de este almacenamiento. |
| `KvStorage::withTimeout` | `withTimeout(?int $timeout): static` | Devuelve un nuevo handle de almacenamiento limitado por `$timeout` microsegundos (`null` restaura el timeout configurado); el handle original no cambia; lanza `\ValueError` si `$timeout < 1`. |
| `KvStorage::get` | `get(string $key): Future` | Se resuelve a `string` cuando existe, o a `null` cuando falta o ha expirado. |
| `KvStorage::getMany` | `getMany(array $keys): Future` | Se resuelve a `array<array-key, string>` con las claves presentes en el orden solicitado. |
| `KvStorage::has` | `has(string $key): Future` | Se resuelve a `bool` (`true` cuando existe y no ha expirado). |
| `KvStorage::set` | `set(string $key, string $value, ?int $ttl = null): Future` | Guarda `$value` con un `$ttl` opcional en microsegundos (`>= 1`); se resuelve a `null`. |
| `KvStorage::setMany` | `setMany(array $values, ?int $ttl = null): Future` | Guarda todos los pares clave-valor con un `$ttl` opcional en microsegundos; no es atómico; se resuelve a `null`. |
| `KvStorage::delete` | `delete(string $key): Future` | Elimina `$key` (sin error si la clave falta); se resuelve a `null`. |
| `KvStorage::deleteMany` | `deleteMany(array $keys): Future` | Elimina todas las claves de `$keys` (no es atómico; sin error si faltan claves); se resuelve a `null`. |
| `KvStorage::setTtl` | `setTtl(string $key, ?int $ttl): Future` | Establece el `$ttl` en microsegundos (`>= 1`) o borra la expiración (`null`); se resuelve a `bool` (`false` cuando falta o ha expirado). |
| `KvStorage::clear` | `clear(): Future` | Elimina todas las entradas en el ámbito configurado de este almacenamiento; se resuelve a `null`. |

Reglas de claves y valores aplicadas en todos los drivers:

- **Cadenas binarias:** Las claves y los valores son cadenas de bytes arbitrarias. Una cadena vacía (`""`) es un valor almacenado válido distinto de `null`.
- **Validación síncrona:** Las claves vacías, las claves más largas que `key_limit_bytes`, los valores mayores que `value_limit_mb` y `$ttl < 1` lanzan `\ValueError` de inmediato antes de iniciar una operación. Las entradas que no son cadenas en `getMany()`, `deleteMany()` o `setMany()` lanzan `\TypeError` de inmediato.
- **Claves numéricas de arrays PHP:** PHP convierte claves de cadena que representan enteros decimales canónicos (como `"42"`) a claves `int` de array en los resultados de `getMany()`. Pasar claves `int` de PHP a `setMany()` las convierte en cadenas decimales.
- **Errores del backend:** Los servidores inalcanzables, los errores de protocolo y las expiraciones de `timeout_ms` del driver rechazan el `Future` devuelto con `Rapira\Kv\Exception\StorageException` cuando se ejecuta `await()`.
- **Timeouts por handle:** `$storage->withTimeout($timeout)` devuelve un nuevo handle con un límite de operación de `$timeout` microsegundos (`null` restaura `timeout_ms`) sin cambiar el handle original. El timeout empieza al llamar al método de almacenamiento (no a `await()`) y cubre conexión, reconexión y respuesta. Las operaciones vencidas rechazan con `StorageException` (no con `TimeoutException`). El driver `memory` se ejecuta en línea e ignora este timeout.
- **Escrituras fallidas:** Si `set()`, `setMany()`, `delete()`, `deleteMany()`, `setTtl()` o `clear()` lanza `StorageException` (incluido un timeout o una pérdida de conexión tras el envío), el resultado de la escritura es desconocido. El backend puede haber aplicado la escritura total o parcialmente; quien deba saberlo debe volver a leer.

### Uso básico (modo Classic)

Este script de entrada se ejecuta con `mode = "classic"` a partir de la configuración anterior:

```php
<?php

declare(strict_types=1);

$client = \Rapira\Kv\get_client();
$cache = $client->getStorage('cache');

// Guarda un valor durante 60 segundos (el TTL usa microsegundos).
$cache->set('user:42', '{"role":"admin"}', 60_000_000)->await();

$raw = $cache->get('user:42')->await();
if ($raw !== null) {
    $cache->setTtl('user:42', 120_000_000)->await();
}

$entries = $cache->getMany(['user:42', 'user:99'])->await();
$cache->delete('user:42')->await();
```

### Solapar operaciones asíncronas (modo Classic)

Con drivers de red como `redis`, inicia todas las operaciones primero. Llama después a `await()` en cada `Future`. El runtime de E/S del host ejecuta las operaciones pendientes de forma concurrente:

```php
<?php

declare(strict_types=1);

$sessions = \Rapira\Kv\get_client()->getStorage('sessions');

$profileFuture = $sessions->get('profile:42');
$prefsFuture = $sessions->get('prefs:42');
$flagsFuture = $sessions->get('flags:42');

$profile = $profileFuture->await();
$prefs = $prefsFuture->await();
$flags = $flagsFuture->await();
```

### Autocompletado en el IDE y análisis estático

Añade [`rapira.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira.stub.php), [`rapira_kv.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/plugins/kv/rapira_kv.stub.php) y [`rapira_exception.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira_exception.stub.php) a tu proyecto para obtener autocompletado en el IDE. Consulta [`rapira-rs/contract`](https://github.com/rapira-rs/contract) para ver las definiciones genéricas completas de PHPDoc.

## Trabajar con `Rapira\Future` {#futures}

Los plugins de cliente devuelven objetos `Rapira\Future` que representan operaciones del host:

| Método | Firma | Comportamiento |
| --- | --- | --- |
| `isComplete` | `isComplete(): bool` | Devuelve `true` cuando el resultado o error está listo; nunca bloquea. |
| `await` | `await(int $timeout = -1): mixed` | Espera el resultado, lanza la excepción de la operación si falla o lanza `Rapira\Exception\TimeoutException` cuando transcurre `$timeout`. |

Semántica clave de `Future`:

- **Bloqueo del worker:** Iniciar una operación nunca bloquea PHP. Llamar a `await()` con `-1` o un timeout positivo bloquea el hilo worker de PHP hasta su resolución o hasta que venza el timeout. En modo Dispatcher, esta espera pausa otros Fibers en ese worker. Usa `isComplete()` o `await(0)` para comprobaciones no bloqueantes dentro de un planificador de Fibers.
- **Argumento de timeout:** `$timeout` está en microsegundos. `-1` (por defecto) espera sin timeout del llamador, `0` comprueba sin bloquear y los valores positivos esperan hasta esa duración. Pasar `$timeout < -1` lanza `\ValueError`.
- **Reintento tras timeout:** Cuando transcurre `$timeout`, `await()` lanza `Rapira\Exception\TimeoutException` mientras la operación subyacente sigue ejecutándose. Puedes volver a llamar a `await()` más tarde sobre el mismo `Future`.
- **`await()` idempotente:** Volver a llamar a `await()` sobre un `Future` ya resuelto devuelve el mismo valor o vuelve a lanzar la misma instancia de objeto de excepción (`===`).
- **Operaciones sin `await()`:** Llamar a un método de almacenamiento inicia la operación de inmediato, y se ejecuta hasta completarse incluso si descartas el `Future` sin llamar a `await()`. Estas operaciones sin `await()` pueden sobrevivir a la petición actual, no tienen un orden relativo de finalización garantizado y registran los fallos en el target `rapira` con nivel `error` y `plugin = "kv"`.
- **Temporizadores de ejecución de PHP y watchdog:** `await()` pausa los temporizadores de ejecución de PHP por hilo en Linux (`max_execution_time`) y respeta el presupuesto restante de reloj de pared. En Windows, `max_execution_time` permanece activo durante `await()`, y `await()` lo comprueba cada 10 ms. En todas las plataformas, `await()` despierta de inmediato cuando se dispara [`request_terminate_timeout_secs`](/es/docs/process-model/#pool-management).

## Registros y apagado {#logging-and-shutdown}

- **Targets de registro:** Los mensajes de arranque de almacenamientos (`info`), los fallos de actualización de primario de Sentinel (`warn`) y las advertencias de apagado de drivers (`warn`) se emiten bajo el target `kv`. Los fallos de `Future` sin `await()` se emiten bajo el target `rapira` con nivel `error` y `plugin = "kv"`. Consulta [Registros](/es/docs/logging/#per-target-overrides).
- **Apagado controlado:** Después de que los workers de PHP se detengan, Rapira drena las operaciones `Future` en curso y apaga los drivers KV dentro del presupuesto restante de [`[server].stop_timeout_secs`](/es/docs/configuration/#server). Si el plazo expira con futuros sin terminar, Rapira registra una advertencia en el target `rapira` y sale. Una segunda señal `SIGTERM` o `SIGINT` (o `Ctrl-C` / `Ctrl-Break` en Windows) fuerza la salida inmediata con código `130`.

<section class="faq-section">
<details class="faq-item">
<summary>¿Conserva los datos el driver memory tras recargas con SIGUSR2?</summary>
<div class="faq-answer">

Sí. Los almacenamientos KV en memoria viven en el proceso host fuera de los heaps de los workers de PHP. Los reciclajes de aplicación (`max_requests`) y las recargas (`SIGUSR2`, `SIGHUP`) conservan las entradas en memoria. Reiniciar el proceso `rapira` las borra.

</div>
</details>
<details class="faq-item">
<summary>¿Por qué los TTL de KV están en microsegundos en lugar de segundos?</summary>
<div class="faq-answer">

Todas las APIs de PHP en Rapira para timeouts y TTL (`Dispatcher::receive()`, `Future::await()` y los TTL de KV) usan enteros en microsegundos por coherencia. El driver `memory` controla plazos con resolución de nanosegundos, y el driver `redis` redondea hacia arriba los TTL positivos en microsegundos a al menos `1` milisegundo.

</div>
</details>
<details class="faq-item">
<summary>¿Por qué \Rapira\Kv\get_client() lanza NoClientError?</summary>
<div class="faq-answer">

`\Rapira\Kv\get_client()` lanza `Rapira\Exception\NoClientError` cuando `rapira.toml` no tiene ninguna tabla `[kv.<name>]`. Añade al menos una tabla `[kv.<name>]` a `rapira.toml`. Reinicia Rapira para cargar la nueva configuración.

</div>
</details>
</section>

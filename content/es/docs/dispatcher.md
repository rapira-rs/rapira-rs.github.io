---
title: Modo Dispatcher
description: "El bucle del dispatcher HTTP de Rapira, la API de Request y Exchange, las subidas, sendFile() y las excepciones del dispatcher."
---

El modo Dispatcher mantiene inicializada la aplicación PHP entre peticiones como el [modo Worker](/es/docs/worker), pero entrega cada petición como un objeto mediante `\Rapira\get_dispatcher()->receive()` en lugar de rellenar superglobales. Esta guía cubre el dispatcher HTTP; consulta [gRPC](/es/docs/grpc) para la API de llamadas gRPC y [Modos de ejecución](/es/docs/execution-modes) para comparar todos los modos.

## El bucle de recepción

Inicializa la aplicación, obtén el dispatcher e itera hasta que Rapira lo cierre:

```php
<?php
// worker.php
use Rapira\Exception\ClosedException;
use Rapira\Exception\WorkDiscardedException;
use Rapira\LogLevel;

require __DIR__ . '/vendor/autoload.php';

$app = new App(); // El worker crea este objeto una vez y lo reutiliza.
$dispatcher = \Rapira\get_dispatcher();

while (true) {
    try {
        $exchange = $dispatcher->receive();
    } catch (ClosedException) {
        break; // No llegan más peticiones para este worker.
    }

    try {
        $body = $app->handle($exchange->getRequest());
        $exchange->writeHead(200, ['content-type' => ['text/plain']]);
        $exchange->writeBody($body); // $eos es true por defecto, así que esta llamada finaliza la respuesta.
    } catch (WorkDiscardedException) {
        // El cliente se desconectó antes de terminar la respuesta.
    } catch (\Throwable $e) {
        \Rapira\log('request failed', LogLevel::Error, ['exception' => $e]);
    }

    unset($exchange); // Si la respuesta no finalizó, Rapira envía 500 o corta la respuesta.
}
```

Dispatcher es el modo predeterminado. Defínelo explícitamente en `[http.pool]` de `rapira.toml`:

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "app/worker.php"
mode = "dispatcher"
```

```sh
rapira serve rapira.toml
```

Consulta [Configuración](/es/docs/configuration#http-pool) para ver todas las claves del pool.

## Recibir una petición

`\Rapira\get_dispatcher()` devuelve un `Rapira\Http\HttpDispatcher` en un pool HTTP. Lanza `Rapira\Exception\NoDispatcherError` en los modos Classic y Worker. Usa `\Rapira\get_mode()` en scripts que admitan múltiples modos.

| Método | Comportamiento |
| --- | --- |
| `receive(int $timeout = -1): Exchange` | Espera la siguiente petición. El timeout está en microsegundos (`-1` espera indefinidamente, `0` retorna al instante). Lanza `Rapira\Exception\TimeoutException` al expirar el timeout. |
| `tryReceive(): ?Exchange` | Devuelve la siguiente petición o `null` sin esperar (incluido cuando este worker ya mantiene `128` exchanges abiertos). |
| `getInfo(): HttpDispatcherInfo` | Devuelve `pendingCount()` (peticiones en cola para este worker) y `activeCount()` (`0` a `128` exchanges abiertos). |
| `name(): string` | Devuelve `"http"`. |

`receive()` bloquea el hilo worker PHP sin usar CPU mientras espera y omite las peticiones en cola cuyos clientes ya se desconectaron. `max_execution_time` de PHP se pausa mientras espera inactivo en `receive()` o espera espacio en el stream de respuesta, y se reinicia cuando un worker inactivo acepta una petición. Cuando varios exchanges se ejecutan de forma concurrente y uno finaliza mientras otros siguen abiertos, Rapira extiende `max_execution_time` a partir del límite PHP activo sin sobrescribir `set_time_limit()`. Consulta [Gestión del pool](/es/docs/process-model#pool-management) para ver `execution_clock` y el comportamiento de los temporizadores con múltiples workers.

## Exchanges concurrentes {#concurrent-exchanges}

Cada hilo worker puede mantener hasta `128` exchanges sin finalizar de forma concurrente para que un bucle de eventos con PHP Fibers multiplexe peticiones limitadas por E/S. Usa `tryReceive()` dentro del bucle de Fibers para extraer más peticiones sin bloquear el hilo worker.

Al límite de `128` exchanges, `tryReceive()` devuelve `null`, `receive(0)` lanza `Rapira\Exception\TimeoutException` y `receive()` con cualquier otro timeout lanza `\Error`. Los eventos de control (recarga, cierre y reinicios programados de OPcache) tienen prioridad sobre la comprobación de capacidad y se entregan de inmediato.

Rapira mantiene reservada la concesión del presupuesto de cuerpo de petición de cada unidad hasta que `$exchange->getRequest()` copia la carga a PHP o el exchange se descarta, y libera de inmediato los búferes de cuerpo y multipart en Rust tras la lectura desde PHP.

Estas llamadas finalizan un exchange:

- `writeBody()` o `sendFile()` con `$eos = true` (el valor por defecto).
- `writeTrailers()`.

Soltar la última referencia a un exchange abierto (por ejemplo con `unset($exchange)`) finaliza la respuesta. Si PHP no ha enviado la cabecera, Rapira envía `500` con cuerpo vacío. Si PHP ya envió la cabecera, Rapira corta la respuesta. Si un error o salida fatal deja Fibers suspendidos, Rapira recupera sus pilas C filtradas durante el cierre anómalo de la petición.

Enviar todos los bytes declarados en `Content-Length` con `$eos = false` no finaliza el exchange; finalízalo para liberar el espacio y el presupuesto. El cierre de conexión tras la entrega completa de la respuesta no cancela el exchange, mientras que una desconexión temprana puede cancelarlo.

`http.pool.request_terminate_timeout_secs` empieza a contar cuando retorna `receive()` o `tryReceive()`. El watchdog actualiza la actividad cuando finalizan unidades concurrentes y despierta las escrituras de respuesta bloqueadas al llegar al límite. Consulta [Gestión del pool](/es/docs/process-model#pool-management).

### Ejemplo de bucle de eventos con Fibers {#fiber-example}

Este ejemplo atiende hasta `64` peticiones HTTP concurrentes en un hilo worker. Reutiliza un pool fijo de PHP Fibers y solapa lecturas TCP no bloqueantes hacia un upstream usando `stream_select()`.

```php
<?php

declare(strict_types=1);

// worker.php
use Rapira\Exception\ClosedException;
use Rapira\Exception\RapiraThrowable;
use Rapira\Exception\WorkDiscardedException;
use Rapira\Http\Exchange;
use Rapira\Http\HttpDispatcher;
use Rapira\LogLevel;

const MAX_CONCURRENT = 64; // Debe ser menor o igual que 128 por hilo worker.
const POLL_TIMEOUT_US = 1_000; // Despertar stream_select() cada 1 ms para sondear tryReceive().

function fetchUpstream(string $addr, string $path): string
{
    $sock = @stream_socket_client(
        $addr,
        $errno,
        $errstr,
        0,
        STREAM_CLIENT_CONNECT | STREAM_CLIENT_ASYNC_CONNECT,
    );
    if ($sock === false) {
        throw new \RuntimeException("upstream connect failed: {$errstr} ({$errno})");
    }
    stream_set_blocking($sock, false);

    try {
        $req = "GET {$path} HTTP/1.1\r\nHost: upstream\r\nConnection: close\r\n\r\n";
        $offset = 0;
        $len = strlen($req);
        while ($offset < $len) {
            \Fiber::suspend(['w', $sock]);
            $written = @fwrite($sock, substr($req, $offset));
            if ($written === false || $written === 0) {
                throw new \RuntimeException('upstream write failed');
            }
            $offset += $written;
        }

        $response = '';
        while (!feof($sock)) {
            \Fiber::suspend(['r', $sock]);
            $chunk = @fread($sock, 8192);
            if ($chunk === false) {
                throw new \RuntimeException('upstream read failed');
            }
            $response .= $chunk;
        }

        return explode("\r\n\r\n", $response, 2)[1] ?? $response;
    } finally {
        fclose($sock);
    }
}

/** @var HttpDispatcher $dispatcher */
$dispatcher = \Rapira\get_dispatcher();
$upstream = 'tcp://127.0.0.1:9001';

// Precrea Fibers reutilizables para evitar reservar una pila C de 2 MiB en cada petición.
$idle = [];
for ($i = 0; $i < MAX_CONCURRENT; $i++) {
    $fiber = new \Fiber(static function () use ($upstream): void {
        while (true) {
            /** @var Exchange $exchange */
            $exchange = \Fiber::suspend();
            try {
                $body = fetchUpstream($upstream, $exchange->getRequest()->target);
                if (!$exchange->isCancelled()) {
                    $exchange->writeHead(200, ['content-type' => ['text/plain']]);
                    $exchange->writeBody($body);
                }
            } catch (WorkDiscardedException) {
                // El cliente se desconectó antes de terminar la respuesta.
            } catch (\Throwable $e) {
                \Rapira\log('request failed', LogLevel::Error, ['exception' => $e]);
                if (!$exchange->isFinalized()) {
                    try {
                        $exchange->writeHead(500, ['content-type' => ['text/plain']]);
                        $exchange->writeBody("internal error\n");
                    } catch (RapiraThrowable) {
                    }
                }
            } finally {
                // Limpia la referencia antes de suspender el Fiber para liberar el espacio al instante.
                $exchange = null;
            }
        }
    });
    $fiber->start();
    $idle[] = $fiber;
}

$reads = [];
$writes = [];
$waiters = [];
$active = 0;
$closed = false;

$step = static function (\Fiber $fiber, mixed $value = null) use (&$active, &$idle, &$reads, &$writes, &$waiters): void {
    $wait = $fiber->resume($value);
    if ($wait === null) {
        $active--;
        $idle[] = $fiber;
        return;
    }
    [$op, $stream] = $wait;
    $id = (int) $stream;
    if ($op === 'r') {
        $reads[$id] = $stream;
    } else {
        $writes[$id] = $stream;
    }
    $waiters[$id] = $fiber;
};

$dispatch = static function (Exchange $exchange) use (&$active, &$idle, $step): void {
    $active++;
    $step(array_pop($idle), $exchange);
};

while (true) {
    if ($active === 0) {
        if ($closed) {
            break;
        }
        try {
            $dispatch($dispatcher->receive()); // Espera sin consumo de CPU cuando no hay carga.
        } catch (ClosedException) {
            break;
        }
    }

    if (!$closed) {
        try {
            while ($idle !== [] && ($exchange = $dispatcher->tryReceive()) !== null) {
                $dispatch($exchange);
                $exchange = null; // Limpia la referencia del bucle para que solo el Fiber retenga el exchange.
            }
        } catch (ClosedException) {
            // Deja de aceptar peticiones nuevas y drena los Fibers activos abajo.
            $closed = true;
        }
    }

    if ($active === 0) {
        continue;
    }

    $r = $reads;
    $w = $writes;
    $e = [];
    $block = $closed || $idle === [];
    error_clear_last();
    $ready = @stream_select($r, $w, $e, $block ? null : 0, $block ? null : POLL_TIMEOUT_US);
    if ($ready === false) {
        $err = error_get_last();
        error_clear_last();
        if ($err !== null && str_contains($err['message'], '[4]')) {
            continue; // Reintenta tras EINTR provocado por una recarga o parada.
        }
        throw new \RuntimeException($err['message'] ?? 'stream_select failed');
    }
    if ($ready === 0) {
        continue;
    }

    foreach ($r as $stream) {
        $id = (int) $stream;
        $fiber = $waiters[$id];
        unset($reads[$id], $waiters[$id]);
        $step($fiber);
    }
    foreach ($w as $stream) {
        $id = (int) $stream;
        $fiber = $waiters[$id];
        unset($writes[$id], $waiters[$id]);
        $step($fiber);
    }
}
```

Sigue estas reglas al escribir un bucle concurrente con Fibers:

- **Reutiliza Fibers en un pool:** crear un `\Fiber` nuevo por petición reserva y libera una pila C de 2 MiB cada vez. Un pool fijo de hasta `128` Fibers evita ese coste.
- **Espera en reposo y sondea bajo carga:** llama a `receive()` cuando no haya Fibers activos para dormir con cero uso de CPU. Mientras haya Fibers esperando sockets, pasa un timeout corto a `stream_select()` para sondear `tryReceive()`. Pasa `null` al drenar o a capacidad máxima. Reintenta `stream_select()` tras `EINTR`.
- **Suelta las referencias antes de aparcar el Fiber:** asigna `$exchange = null` en el bloque `finally` del Fiber y en el bucle de aceptación. Rapira libera el hueco y los archivos temporales de subida al desaparecer la última referencia.
- **Drena los Fibers activos tras `ClosedException`:** después de recibir `ClosedException`, deja de llamar a `tryReceive()`. Termina todos los Fibers en curso antes de salir del bucle.
- **Mantén secuenciales los manejadores de CPU o E/S bloqueante:** los controladores bloqueantes (como PDO estándar) y el trabajo limitado por CPU no se solapan en Fibers. Usa el bucle secuencial con `receive()` para esas cargas. Escala la concurrencia con `http.pool.workers`.

> [!TIP]
> **Uso de `revolt/event-loop` o Amphp**
> Las librerías PHP no bloqueantes basadas en `revolt/event-loop` siguen el mismo ciclo. Espera en `receive()` cuando no haya peticiones activas. Sondea `tryReceive()` con un temporizador periódico corto mientras haya trabajo en curso. Drena los Fibers activos tras `ClosedException`.

## Cómo termina el bucle

Durante el apagado, Rapira cierra el dispatcher. Cuando Rapira cierra el dispatcher y su cola se vacía, `receive()` y `tryReceive()` lanzan `Rapira\Exception\ClosedException`. Tras alcanzar `http.pool.max_requests` o una recarga, el dispatcher se cierra de inmediato para la instancia actual de la aplicación. Las peticiones en cola esperan a la siguiente instancia de la aplicación en el mismo hilo. Captura `ClosedException` y sal del bucle para que el script de entrada termine.

Una excepción no capturada o un error fatal reinicia el script de entrada en el mismo hilo worker. El cliente de cualquier exchange abierto recibe un error o una respuesta incompleta.

<section class="faq-section">
<details class="faq-item">
<summary>¿Qué pasa cuando el script de entrada termina antes de <code>ClosedException</code>?</summary>
<div class="faq-answer">

Si el script ya procesó al menos una petición, Rapira lo reinicia en el mismo hilo worker. Si terminó antes de procesar ninguna petición, Rapira contabiliza un arranque fallido y reintenta con espera progresiva. Antes de que el pool haya atendido una petición, alcanzar `http.pool.max_boot_failures` termina con código `70`. Consulta [Gestión del pool](/es/docs/process-model#pool-management).

</div>
</details>
</section>

## La petición

`$exchange->getRequest()` devuelve un `Rapira\Http\Request` de solo lectura (el mismo objeto en llamadas repetidas):

| Propiedad | Tipo | Valor |
| --- | --- | --- |
| `method` | `string` | Método de la petición, como `GET`. |
| `uri` | `string` | URI absoluta, como `http://example.com/a?b=1`. El esquema es siempre `http`; una autoridad ausente toma por defecto la dirección del servidor. |
| `target` | `string` | Destino sin procesar de la petición, como `/a?b=1` para peticiones en forma de origen. |
| `authority` | `?string` | Valor de la cabecera `Host`, o la autoridad de la URI en una petición HTTP/1.0 en forma absoluta sin `Host`; `null` cuando ninguna está presente. |
| `protocol` | `string` | `HTTP/1.1` o `HTTP/1.0`. |
| `headers` | `array<string, list<string>>` | Cabeceras de la petición con nombres en minúsculas y listas de valores. |
| `body` | `string` o `Multipart` | Cadena de cuerpo sin procesar, o un `Rapira\Http\Multipart` para `multipart/form-data`. |
| `remote` | `InetAddress` o `UnixAddress` | Dirección del cliente (`ip`/`port` o `path`). |
| `server` | `InetAddress` o `UnixAddress` | Dirección de la escucha. |
| `tls` | `?Rapira\Tls` | Siempre `null` (Rapira no tiene escucha TLS). |
| `receivedAt` | `float` | Marca de tiempo Unix en segundos cuando Rapira recibió la petición. |

Rapira lee cuerpos sin procesar y campos multiparte en memoria antes de que PHP reciba la petición, y guarda los archivos multiparte en disco. `http.max_body_size_mb` limita el tamaño total del cuerpo. Consulta [HTTP](/es/docs/http).

`$_SERVER` conserva sus valores de arranque entre peticiones en modo Dispatcher. Consulta [`$_SERVER` antes de la primera petición](/es/docs/execution-modes#server-before-the-first-request).

## La respuesta

`Rapira\Http\Exchange` usa `array<string, list<string>>` para `$headers` y `$trailers`:

| Método | Comportamiento |
| --- | --- |
| `writeHead(int $status, array $headers = []): void` | Define el estado (`100` a `599`) y las cabeceras. Rapira no reenvía cabeceras `1xx`, y `101` envía `502` al cliente. Se envía con la primera escritura de cuerpo, `flush()` o `writeTrailers()`. |
| `writeBody(string $content, bool $eos = true): void` | Escribe bytes del cuerpo. Toma por defecto el estado `200` si se llama sin `writeHead()`. Pasa `$eos = false` para transmitir más fragmentos. |
| `sendFile(string $path, int $offset = 0, ?int $length = null, bool $eos = true): void` | Transmite un archivo o rango de bytes como datos del cuerpo. Consulta [Enviar un archivo](#send-a-file). |
| `writeTrailers(array $trailers): void` | Finaliza la respuesta tras `writeHead()` o una escritura de cuerpo. Rapira no transmite trailers HTTP al cliente. |
| `flush(): void` | Envía la cabecera de respuesta inmediatamente (estado `200` si no se ejecutó `writeHead()`). |
| `isFinalized(): bool` | Devuelve `true` cuando PHP finaliza el exchange o Rapira detecta cancelación. |
| `isCancelled(): bool` | Devuelve `true` cuando Rapira detecta cancelación antes de completar la entrega. |

Establece `content-length` en `writeHead()` cuando conozcas el tamaño total. Escribir más allá envía solo los bytes restantes, termina la respuesta y lanza `ContentLengthExceededError`. Sin `content-length`, Rapira enmarca el cuerpo automáticamente. Consulta [Transmisión de la respuesta](/es/docs/http#response-transmission).

Para transmitir una respuesta en streaming, llama a `writeBody()` con `$eos = false` por cada fragmento. Después llama a `writeBody('')` para terminar la respuesta.

Si un cliente lento llena el canal de respuesta, las escrituras bloquean el hilo worker PHP hasta que se abre espacio o se cierra el canal. Esto bloquea todos los Fibers en ese hilo worker.

## Subidas

Rapira analiza cuerpos `multipart/form-data` antes de que PHP reciba la petición y asigna a `Request::$body` un `Rapira\Http\Multipart`:

| Clase | Propiedades |
| --- | --- |
| `Multipart` | `fields` (lista de `FormField`), `files` (lista de `UploadedFile`). |
| `FormField` | `name`, `value`, `headers`. |
| `UploadedFile` | `name`, `clientFilename`, `clientMediaType`, `headers`, `tmpPath`, `size`. |

Dentro de un parámetro entre comillas `name` o `filename` de `content-disposition`, Rapira desescapa `\\` a `\` y `\"` a `"`. Esto coincide con PHP en los modos Classic y Worker y deja intactas otras barras invertidas. Una `\` final dentro de un valor entre comillas escapa la comilla de cierre, causando `400` o uniendo parámetros posteriores al valor.

Rapira escribe cada archivo subido en un subdirectorio numerado de `rapira-spool-<pid>` bajo `http.uploads.dir` y expone su ruta en `UploadedFile::$tmpPath`. Rapira borra los archivos temporales cuando termina la respuesta. Mueve un archivo con `rename()` antes de finalizar la respuesta para conservarlo.

Rapira devuelve `400` para cuerpos multiparte mal formados y `413` cuando una petición supera los límites de [`[http.uploads]`](/es/docs/configuration#the-http-uploads-table) sin invocar a PHP.

## Enviar un archivo {#send-a-file}

`sendFile()` lee solo archivos dentro de la raíz de sendfile (por defecto: el directorio de `http.pool.entrypoint`). Las rutas relativas empiezan en el directorio de trabajo de PHP, y `chdir()` persiste entre exchanges en la misma instancia de aplicación. Rapira resuelve los enlaces simbólicos antes de comprobar la contención y resuelve la raíz una vez por instancia de aplicación para que los despliegues con enlaces simbólicos surtan efecto al recargar. Consulta [La tabla `[http.sendfile]`](/es/docs/configuration#the-http-sendfile-table).

El host abre el archivo directamente, por lo que `open_basedir` de PHP no restringe `sendFile()`; la raíz de sendfile aplica la contención.

Rapira valida la ruta y abre el archivo en dos pasos separados. Un escritor dentro de la raíz de sendfile podría intercambiar un enlace simbólico entre pasos. Limita el acceso de escritura en la raíz de sendfile y sus subdirectorios a usuarios de confianza.

En un binario empaquetado ejecutándose con el VFS `/app` en memoria, `sendFile()` resuelve las raíces `/app` y las rutas relativas respecto al directorio de trabajo del VFS. Transmite los bytes directamente desde memoria sin apertura en disco ni condición de carrera con enlaces simbólicos. Las raíces del VFS y del host permanecen aisladas: las raíces `/app` rechazan archivos del host y las raíces del host rechazan archivos de `/app`. Consulta [VFS `/app` en memoria](/es/docs/packing#vfs).

`sendFile()` lanza `Rapira\Http\Exception\FileNotSendableException` sin escribir datos cuando:

- La ruta se resuelve fuera de la raíz de sendfile.
- El archivo no existe o no es un archivo regular.
- `$offset` o `$length` supera el final del archivo.

Pasar `$offset < 0`, `$length < 1` o un `$path` que contenga un byte NUL lanza `\ValueError`.

Rapira no establece `content-type`, `etag` ni cabeceras de rango para `sendFile()`. Defínelos con `writeHead()`:

```php
$exchange->writeHead(200, ['content-type' => ['application/pdf']]);
$exchange->sendFile(__DIR__ . '/files/report.pdf');
```

## Excepciones

Todas las clases de excepción `Rapira\*` implementan `Rapira\Exception\RapiraThrowable`; `\Error` y `\ValueError` simples no la implementan.

| Excepción | Lanzada por | Causa |
| --- | --- | --- |
| `Rapira\Exception\ClosedException` | `receive()`, `tryReceive()` | Rapira cerró el dispatcher; no llegan más peticiones para esta instancia de aplicación. |
| `Rapira\Exception\TimeoutException` | `receive()` | No llegó ninguna petición antes del timeout (o se ejecutó `receive(0)` al límite de `128` exchanges). |
| `Rapira\Exception\NoDispatcherError` | `\Rapira\get_dispatcher()` | El pool no se ejecuta en modo Dispatcher. |
| `Rapira\Exception\WorkDiscardedException` | Métodos de escritura | Rapira canceló el exchange antes de que PHP lo finalizara. |
| `Rapira\Exception\AlreadyFinalizedError` | `writeBody()`, `sendFile()`, `writeTrailers()`, `flush()` | La respuesta ya terminó. |
| `Rapira\Http\Exception\HeadAlreadyWrittenError` | `writeHead()` | PHP ya estableció la cabecera o terminó la respuesta. |
| `Rapira\Http\Exception\HeadNotWrittenError` | `writeTrailers()` | Todavía no se ha escrito ni cabecera ni cuerpo. |
| `Rapira\Http\Exception\ContentLengthExceededError` | `writeBody()`, `sendFile()` | La escritura supera el `content-length` declarado. |
| `Rapira\Http\Exception\FileNotSendableException` | `sendFile()` | Falta el archivo, está fuera de la raíz, no es un archivo regular o es más corto de lo solicitado. |
| `\Error` | `receive()` | El worker ya mantiene `128` exchanges sin finalizar. |
| `\Error` | `rapira_finish_request()` | No disponible en modo Dispatcher; finaliza el exchange en su lugar. |
| `\ValueError` | Varios métodos | Argumento no válido: estado fuera de `100..599`, `content-length` duplicado o no válido, campo de cabecera o trailer no válido (como `content-type` en trailers), o `$offset`/`$length`/`$path` no válidos en `sendFile()`. |

## Salida de `echo`

En modo Dispatcher, `echo`, `print` y otra salida de PHP van al target de registro `php` con nivel `info` en lugar del cliente. El nivel de registro predeterminado `error` los oculta; consulta [Anulaciones por target](/es/docs/logging#per-target-overrides).

## Stubs para el IDE

Añade [`rapira.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira.stub.php), [`rapira_http.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/plugins/http/rapira_http.stub.php) y [`rapira_exception.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira_exception.stub.php) a tu proyecto para obtener autocompletado en el IDE.

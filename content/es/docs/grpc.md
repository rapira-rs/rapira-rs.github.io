---
title: gRPC
description: "Atiende llamadas unarias y server-streaming gRPC, gRPC-Web y Connect desde un dispatcher PHP y llámalas con grpcurl o curl."
---

Rapira atiende llamadas RPC unarias y server-streaming desde PHP. Una escucha acepta llamadas gRPC, gRPC-Web y Connect sobre HTTP/1.1 o HTTP/2 sin cifrar en sockets TCP o Unix. Una llamada unaria transporta un mensaje de petición y un mensaje de respuesta; una llamada server-streaming transporta un mensaje de petición y cero o más mensajes de respuesta.

El pool gRPC usa el modo Dispatcher y pasa bytes protobuf binarios a PHP. Cada hilo worker puede mantener hasta 128 llamadas concurrentes con PHP Fibers. Rapira no admite métodos client-streaming ni streaming bidireccional, y no termina TLS.

## Ejecutar un servicio de eco

Instala Rapira, [buf](https://buf.build/docs/installation/) (para compilar el descriptor set) y [grpcurl](https://github.com/fullstorydev/grpcurl#installation) para pruebas de cliente. Este ejemplo devuelve los bytes sin procesar de la petición y no requiere clases PHP generadas ni la extensión gRPC de PHP.

Crea esta estructura de directorios:

```text
app/
├── proto/
│   └── echo.proto
├── grpc.php
└── rapira.toml
```

### Definir el servicio

Guarda `proto/echo.proto`:

```protobuf
syntax = "proto3";

package example.v1;

option php_namespace = "Example\\V1";
option php_metadata_namespace = "Example\\Metadata";

service Echo {
  rpc Echo(EchoMessage) returns (EchoMessage);
}

message EchoMessage {
  string text = 1;
}
```

La ruta HTTP es `/example.v1.Echo/Echo`. PHP recibe el nombre del método sin la barra inicial: `example.v1.Echo/Echo`.

### Compilar el descriptor set

Rapira carga el esquema desde un `google.protobuf.FileDescriptorSet` binario que contiene todos los archivos importados. Compílalo desde `app/`:

```sh
buf build proto --as-file-descriptor-set -o api.binpb
```

O compílalo con `protoc` usando `--include_imports`:

```sh
protoc --include_imports --descriptor_set_out=api.binpb -I proto proto/echo.proto
```

Rapira no necesita el ejecutable `protoc` en tiempo de ejecución.

### Escribir el dispatcher PHP

Guarda `grpc.php`:

```php
<?php

use Rapira\Exception\ClosedException;
use Rapira\Exception\WorkDiscardedException;

$dispatcher = Rapira\get_dispatcher();

try {
    while (true) {
        $call = $dispatcher->receive();

        try {
            $metadata = $call->getResponseMetadata();
            $metadata->addHeader('x-server', 'rapira');
            $metadata->addTrailer('x-result', 'echoed');
            $call->respond($call->getMessage());
        } catch (WorkDiscardedException) {
            continue;
        }
    }
} catch (ClosedException) {
    return;
}
```

`ClosedException` termina el bucle durante el apagado o el reinicio de la aplicación. `WorkDiscardedException` indica que Rapira ya canceló la llamada.

### Configurar la escucha y el pool

Guarda `rapira.toml`:

```toml
[grpc]
listen = "127.0.0.1:50051"
descriptor_set = "api.binpb"
reflection = true

[grpc.pool]
entrypoint = "grpc.php"
mode = "dispatcher"
workers = 2
```

Una ruta relativa de `descriptor_set` se resuelve respecto al directorio que contiene `rapira.toml`. También acepta una URL HTTP(S); consulta [Cargar el descriptor set desde una URL](#descriptor-set-url). Un servidor solo gRPC no necesita sección `[http]`.

Inicia el servidor desde `app/`:

```sh
rapira serve rapira.toml
```

### Llamar al servicio

Lista los servicios atendidos desde otra terminal:

```sh
grpcurl -plaintext 127.0.0.1:50051 list
```

Llama a `Echo`:

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
grpcurl -plaintext -d '{"text":"hello"}' 127.0.0.1:50051 example.v1.Echo/Echo
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
'{"text":"hello"}' | grpcurl -plaintext -d '@' 127.0.0.1:50051 example.v1.Echo/Echo
```
{{< /code-tab >}}
{{< /code-group >}}

```json
{
  "text": "hello"
}
```

`grpcurl` lee el esquema mediante reflexión. Pasa `-v` antes de la dirección para inspeccionar cabeceras y trailers de respuesta.

Los clientes Connect pueden enviar JSON directamente; Rapira convierte JSON a protobuf binario para PHP y convierte la respuesta binaria de PHP de nuevo a JSON:

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
curl -H 'Content-Type: application/json' -d '{"text":"hello"}' http://127.0.0.1:50051/example.v1.Echo/Echo
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
'{"text":"hello"}' | curl.exe -H "Content-Type: application/json" -d '@-' http://127.0.0.1:50051/example.v1.Echo/Echo
```
{{< /code-tab >}}
{{< /code-group >}}

## Usar mensajes PHP generados

Genera clases PHP con `protoc` y Composer cuando los handlers deban leer o modificar campos protobuf. Ejecuta estos comandos desde `app/`:

```sh
composer require google/protobuf
mkdir generated
protoc --proto_path=proto --php_out=generated proto/echo.proto
```

Añade los espacios de nombres a `autoload.psr-4` en `composer.json`:

```json
{
  "autoload": {
    "psr-4": {
      "Example\\V1\\": "generated/Example/V1/",
      "Example\\Metadata\\": "generated/Example/Metadata/"
    }
  }
}
```

Reconstruye el autoloader:

```sh
composer dump-autoload
```

Cárgalo antes del bucle en `grpc.php`:

```php
require __DIR__ . '/vendor/autoload.php';
```

Sustituye la línea `$call->respond(...)` dentro del bloque `try` interno:

```php
$message = new Example\V1\EchoMessage();
$message->mergeFromString($call->getMessage());
$message->setText(strtoupper($message->getText()));
$call->respond($message->serializeToString());
```

Reinicia el servidor. Llamar a `Echo` ahora devuelve `{"text":"HELLO"}`. En handlers de producción, captura las excepciones de análisis protobuf y llama a `$call->fail(new Rapira\Grpc\Status(StatusCode::InvalidArgument, 'invalid request'))`. Consulta la [guía de código PHP generado](https://protobuf.dev/reference/php/php-generated/).

## Llamadas server-streaming {#server-streaming}

Rapira atiende RPCs server-streaming sobre gRPC, gRPC-Web binario y Connect streaming. Una petición unaria de Connect a un método server-streaming devuelve `UNIMPLEMENTED` (HTTP `501`).

Añade un método server-streaming a `proto/echo.proto`:

```protobuf
service Echo {
  rpc Echo(EchoMessage) returns (EchoMessage);
  rpc Watch(EchoMessage) returns (stream EchoMessage);
}
```

Vuelve a compilar el descriptor set:

```sh
buf build proto --as-file-descriptor-set -o api.binpb
```

Gestiona `UnaryCall` y `ServerStreamingCall` en `grpc.php` pasando un `\Generator` que ceda cadenas protobuf binarias a `ServerStreamingCall::respond()`:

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

Llama a `Watch`:

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
grpcurl -plaintext -d '{"text":"hello"}' 127.0.0.1:50051 example.v1.Echo/Watch
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
'{"text":"hello"}' | grpcurl -plaintext -d '@' 127.0.0.1:50051 example.v1.Echo/Watch
```
{{< /code-tab >}}
{{< /code-group >}}

Reglas de server-streaming:

- Rapira aplica contrapresión entre yields para que el worker no acumule un stream ilimitado en memoria.
- El primer `yield` confirma las cabeceras de respuesta y bloquea los trailers para un stream `OK` correcto. Llamar a `addHeader()` o `addBinaryHeader()` después del primer `yield` lanza `Rapira\Grpc\Exception\HeadersAlreadyCommittedError`, y un stream `OK` ignora los trailers añadidos después del primer `yield`.
- Llamar a `fail()` envía todos los trailers, incluidos los añadidos después del primer `yield`. Un generador que termina sin hacer `yield` envía sus cabeceras y todos los trailers.
- La cancelación del cliente, desconexión o vencimiento del plazo lanza `WorkDiscardedException` en `yield`.
- Si el generador lanza otro throwable, escapa de `respond()` y deja la llamada sin finalizar para que puedas llamar a `fail()`. Llamar a `respond()` recursivamente dentro de un generador lanza `Rapira\Exception\AlreadyFinalizedError`, y pasar un generador que ya se ejecuta en otro Fiber lanza `\Error`.

## Contrato del dispatcher

`\Rapira\get_dispatcher()` devuelve `Rapira\Grpc\GrpcDispatcher` en un pool gRPC. Carga tu autoloader y servicios compartidos antes del bucle.

| API | Comportamiento |
| --- | --- |
| `name()` | Devuelve `"grpc"`. |
| `getInfo(): GrpcDispatcherInfo` | Devuelve `pendingCount()` (llamadas en espera) y `activeCount()` (`0` a `128` llamadas sin finalizar). |
| `receive(int $timeout = -1)` | Devuelve el siguiente `UnaryCall` o `ServerStreamingCall`. El timeout está en microsegundos (`-1` espera indefinidamente); lanza `Rapira\Exception\TimeoutException` al límite. |
| `tryReceive()` | Devuelve un `UnaryCall`, `ServerStreamingCall` o `null` sin esperar (incluido al límite de `128` llamadas). |
| `getServices()` | Lista los objetos `ServiceInfo` atendidos con entradas `MethodInfo` (`inputType`, `outputType` y `MethodKind`: `Unary`, `ServerStreaming`, `ClientStreaming`, `BidiStreaming`). Disponible antes de la primera llamada. |
| `$call->getContext()` | Devuelve `Rapira\Grpc\Call\Context` (`method`, `metadata`, `remote`, `protocol`, `receivedAt`, `deadline`, `tls`). |
| `$call->getMessage()` | Devuelve la cadena de petición protobuf binaria. |
| `$call->respond(...)` | Finaliza una `UnaryCall` con una cadena protobuf serializada, o consume un `\Generator` en una `ServerStreamingCall`. |
| `$call->fail(Status $status)` | Finaliza la llamada con un estado de error gRPC. |
| `$call->isCancelled()` | Informa de cancelación del cliente, conexión cerrada o plazo vencido. |
| `$call->isFinalized()` | Informa si la llamada ha terminado. |

Una segunda finalización lanza `Rapira\Exception\AlreadyFinalizedError`. Responder tras una cancelación lanza `WorkDiscardedException`.

Si PHP suelta una llamada sin finalizarla o lanza un throwable no capturado, el cliente recibe `INTERNAL` (`internal error`) sin el mensaje de PHP.

Enruta servicios con múltiples métodos mediante `$call->getContext()->method`. `$call->getContext()->protocol` es `Grpc`, `GrpcWeb` o `Connect` (`Protocol::Rest` es un caso reservado que Rapira no emite). Reinicia el estado por llamada antes de la siguiente iteración. El dispatcher gRPC no rellena las superglobales HTTP.

## Llamadas concurrentes {#concurrent-calls}

Cada hilo worker puede mantener hasta `128` llamadas sin finalizar de forma concurrente para manejadores con Fibers. A capacidad `128`, `tryReceive()` devuelve `null`, `receive(0)` lanza `Rapira\Exception\TimeoutException` y `receive()` bloqueante lanza `\Error`.

Este ejemplo atiende peticiones `UnaryCall` y `ServerStreamingCall` de forma concurrente en Fibers reutilizables usando sockets no bloqueantes y `stream_select()`:

```php
<?php

declare(strict_types=1);

// grpc-concurrent.php
use Rapira\Exception\ClosedException;
use Rapira\Exception\RapiraThrowable;
use Rapira\Exception\WorkDiscardedException;
use Rapira\Grpc\GrpcDispatcher;
use Rapira\Grpc\Responder;
use Rapira\Grpc\ServerStreamingCall;
use Rapira\Grpc\Status;
use Rapira\Grpc\StatusCode;
use Rapira\Grpc\UnaryCall;
use Rapira\LogLevel;

const MAX_CONCURRENT = 64; // Debe ser menor o igual que 128 por hilo worker.
const POLL_TIMEOUT_US = 1_000;

function fetchBackend(string $addr, string $payload): string
{
    $sock = @stream_socket_client(
        $addr,
        $errno,
        $errstr,
        0,
        STREAM_CLIENT_CONNECT | STREAM_CLIENT_ASYNC_CONNECT,
    );
    if ($sock === false) {
        throw new \RuntimeException("backend connect failed: {$errstr} ({$errno})");
    }
    stream_set_blocking($sock, false);

    try {
        $len = strlen($payload);
        if ($len === 0) {
            \Fiber::suspend(['w', $sock]); // Espera a que termine la conexión asíncrona.
        } else {
            $offset = 0;
            while ($offset < $len) {
                \Fiber::suspend(['w', $sock]);
                $written = @fwrite($sock, substr($payload, $offset));
                if ($written === false || $written === 0) {
                    throw new \RuntimeException('backend write failed');
                }
                $offset += $written;
            }
        }
        @stream_socket_shutdown($sock, STREAM_SHUT_WR);

        $reply = '';
        while (!feof($sock)) {
            \Fiber::suspend(['r', $sock]);
            $chunk = @fread($sock, 8192);
            if ($chunk === false) {
                throw new \RuntimeException('backend read failed');
            }
            $reply .= $chunk;
        }
        return $reply;
    } finally {
        fclose($sock);
    }
}

function handleCall(Responder $call, string $backend): void
{
    try {
        if ($call instanceof ServerStreamingCall) {
            $request = $call->getMessage();
            // Crea un generador nuevo por llamada; nunca compartas uno entre Fibers.
            $call->respond((static function () use ($call, $backend, $request): \Generator {
                for ($i = 0; $i < 3; $i++) {
                    $reply = fetchBackend($backend, $request);
                    if ($call->isCancelled()) {
                        return;
                    }
                    yield $reply;
                }
            })());
        } elseif ($call instanceof UnaryCall) {
            $reply = fetchBackend($backend, $call->getMessage());
            if (!$call->isCancelled()) {
                $call->respond($reply);
            }
        }
    } catch (WorkDiscardedException) {
        // El cliente canceló la llamada o venció su plazo.
    } catch (\Throwable $e) {
        \Rapira\log('gRPC call failed', LogLevel::Error, ['exception' => $e]);
        if (!$call->isFinalized()) {
            try {
                $call->fail(new Status(StatusCode::Internal, 'internal error'));
            } catch (RapiraThrowable) {
            }
        }
    }
}

/** @var GrpcDispatcher $dispatcher */
$dispatcher = \Rapira\get_dispatcher();
$backend = 'tcp://127.0.0.1:9002';

$idle = [];
for ($i = 0; $i < MAX_CONCURRENT; $i++) {
    $fiber = new \Fiber(static function () use ($backend): void {
        while (true) {
            /** @var Responder $call */
            $call = \Fiber::suspend();
            try {
                handleCall($call, $backend);
            } finally {
                // Limpia la referencia a la llamada antes de suspender el Fiber para liberar el espacio al instante.
                $call = null;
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

$dispatch = static function (Responder $call) use (&$active, &$idle, $step): void {
    $active++;
    $step(array_pop($idle), $call);
};

while (true) {
    if ($active === 0) {
        if ($closed) {
            break;
        }
        try {
            $dispatch($dispatcher->receive());
        } catch (ClosedException) {
            break;
        }
    }

    if (!$closed) {
        try {
            while ($idle !== [] && ($call = $dispatcher->tryReceive()) !== null) {
                $dispatch($call);
                $call = null;
            }
        } catch (ClosedException) {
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
            continue;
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

Sigue estas reglas de gRPC en manejadores concurrentes con Fibers:

- **Suelta las referencias de llamada y metadatos antes de aparcar:** asigna `$call = null` en el bloque `finally` del Fiber. Limpia también cualquier variable que guarde `$call->getResponseMetadata()` porque devuelve el mismo objeto `$call`.
- **Crea un generador nuevo para cada flujo:** nunca compartas un mismo `\Generator` entre Fibers. Pasar un generador que ya se ejecuta en otro Fiber lanza `\Error`.
- **Comprueba la cancelación tras esperas asíncronas:** llama a `$call->isCancelled()` después de cada espera de E/S para evitar trabajo si el plazo ya venció. Captura `WorkDiscardedException` alrededor de `respond()` y `fail()`.
- **Ten en cuenta la contrapresión en streaming:** si un cliente lento deja de leer, `ServerStreamingCall::respond()` bloquea el hilo worker y pausa los demás Fibers de ese hilo.

Consulta [Exchanges concurrentes](/es/docs/dispatcher/#concurrent-exchanges) para ver los detalles del pool de Fibers, el manejo de `EINTR` y cuándo conviene mantener un bucle secuencial con `receive()`.

## Devolver errores y detalles

Usa `fail()` para errores previstos de la aplicación:

```php
$call->fail(new Rapira\Grpc\Status(
    Rapira\Grpc\StatusCode::InvalidArgument,
    'text is required',
));
```

`StatusCode` contiene los 16 códigos de error gRPC y no tiene caso `Ok`. Un `respond()` correcto envía `OK`, y `fail()` envía estados de error.

Un tercer argumento opcional en `Status` acepta una lista de objetos `Rapira\Grpc\ErrorDetail` (URL de tipo protobuf más bytes del mensaje serializado). gRPC y gRPC-Web envían los detalles en `grpc-status-details-bin`; Connect los incluye en el cuerpo JSON del error. Crea `ErrorDetail` con su constructor; `ReflectionClass::newInstanceWithoutConstructor()` lanza `ReflectionException`.

Rapira no captura `Rapira\Grpc\Exception\GrpcException` automáticamente. Captúrala y pasa `$e->status` a `fail()`.

Rapira devuelve `UNAVAILABLE` antes de ejecutar PHP cuando:

- La cola del pool permanece llena 30 segundos o se llena el presupuesto de 64 MiB para cuerpos pendientes.
- El pool se está deteniendo.
- No hay ningún worker listo durante la espera ante fallos de arranque.

Un interceptor también puede rechazar una llamada antes de que PHP se ejecute con su propio estado, como `UNAUTHENTICATED`. Consulta [Interceptores](#interceptors).

## Metadatos {#metadata}

Lee los metadatos de la petición desde `$call->getContext()->metadata`. `values($name)` devuelve todos los valores para `$name` en orden de llegada (sin distinguir mayúsculas/minúsculas). El array de solo lectura `entries` almacena nombres en minúsculas.

Rapira elimina las cabeceras de transporte (`grpc-timeout`, `content-type`, `te`) y descarta los valores de texto ASCII no imprimibles. Para claves `-bin`, Rapira divide los valores por `,`, decodifica cada fragmento de base64 a bytes sin procesar y descarta los fragmentos que fallan al decodificarse. Cuando [OpenTelemetry](/es/docs/opentelemetry/#host-spans) está activado, Rapira sustituye los metadatos `traceparent` entrantes por el contexto del span de servidor del host y conserva `tracestate` y `baggage`. Cuando OpenTelemetry está desactivado, las cabeceras de traza pasan a PHP sin cambios.

Establece los metadatos de respuesta antes de llamar a `respond()` o `fail()`:

```php
$requestId = $call->getContext()->metadata->values('x-request-id')[0] ?? '';
$metadata = $call->getResponseMetadata();
$metadata->addHeader('x-request-id', $requestId);
$metadata->addBinaryHeader('x-token-bin', "\x00\xff");
$metadata->addTrailer('x-result', 'completed');
```

`addHeader()` y `addTrailer()` aceptan ASCII imprimible (incluidas cadenas vacías), recortando espacios iniciales y finales al enviar. Usa `addBinaryHeader()` y `addBinaryTrailer()` con nombres acabados en `-bin` para bytes binarios.

Rapira pasa a minúsculas los nombres de metadatos de respuesta. Los nombres solo pueden contener `0-9`, `a-z`, `_`, `-` y `.` ([protocolo gRPC HTTP/2](https://github.com/grpc/grpc/blob/master/doc/PROTOCOL-HTTP2.md#requests)). Los nombres de transporte, nombres no válidos, valores no válidos o nombres `-bin` pasados a métodos de texto lanzan `\ValueError`. Los nombres repetidos añaden valores.

`headers()` y `trailers()` devuelven instantáneas. Connect envía cada trailer como una cabecera con el prefijo `trailer-`. Envía metadatos de petición en `grpcurl` con `-H 'x-request-id: demo-1'`.

> [!NOTE]
> `$call->getResponseMetadata()` devuelve el propio objeto de llamada (`UnaryCall` o `ServerStreamingCall`). No conserves esa referencia tras la finalización de la llamada, o la llamada permanecerá viva entre iteraciones.

## Interceptores {#interceptors}

Lista los interceptores en `grpc.interceptors` por orden de ejecución, cada uno con su propia tabla de configuración. Rapira incluye el interceptor `auth`.

### Autenticación {#authentication}

`auth` exige un token bearer configurado en cada llamada. Almacena un token por línea en un archivo de tokens:

```text
# tokens gRPC de rapira
2f1c9a7e4b0d4c8f9e3a
ci.deploy-token
```

Rapira recorta los espacios en blanco de cada línea e ignora líneas en blanco y comentarios `#`. Los tokens pueden contener `A-Z`, `a-z`, `0-9`, `-`, `.`, `_`, `~`, `+` y `/`, con `=` final opcional. Activa el interceptor en `rapira.toml`:

```toml
[grpc]
descriptor_set = "api.binpb"
interceptors = ["auth"]

[grpc.auth]
tokens_file = "grpc-tokens"
```

Una ruta relativa de `tokens_file` se resuelve respecto al directorio de `rapira.toml`. Consulta [La tabla `[grpc.auth]`](/es/docs/configuration#grpc-auth).

Los clientes envían un valor de metadatos `authorization` como `Bearer <token>`:

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
grpcurl -plaintext -H 'authorization: Bearer ci.deploy-token' 127.0.0.1:50051 list
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
grpcurl -plaintext -H "authorization: Bearer ci.deploy-token" 127.0.0.1:50051 list
```
{{< /code-tab >}}
{{< /code-group >}}

Como la escucha usa texto plano, coloca un [proxy TLS](#protocols-and-limits) delante de clientes de red no confiables ([RFC 6750 §5.3](https://www.rfc-editor.org/rfc/rfc6750#section-5.3)).

Los tokens ausentes o no válidos devuelven `UNAUTHENTICATED` (HTTP `401` con `WWW-Authenticate: Bearer` en llamadas unarias Connect) antes de que Rapira lea el cuerpo o invoque a PHP.

- `grpc.health.v1.Health` no requiere token para que las [sondas gRPC de Kubernetes](https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/#define-a-grpc-liveness-probe) funcionen sin metadatos.
- La reflexión requiere un token.
- Una llamada no autenticada a un método desconocido devuelve `UNAUTHENTICATED`, no `UNIMPLEMENTED`.
- PHP sigue recibiendo los metadatos `authorization` en llamadas autenticadas.

Rapira carga el archivo de tokens una vez al arrancar y compara resúmenes SHA-256 en tiempo constante. Archivos ilegibles, archivos vacíos y tokens no válidos hacen fallar el arranque. Reinicia Rapira para cargar tokens modificados; las recargas mantienen el conjunto inicial.

## Plazos y cancelación

Los clientes fijan timeouts con `grpc-timeout` (gRPC, gRPC-Web) o `connect-timeout-ms` (Connect). `grpc.default_timeout_secs` establece un plazo de respaldo cuando los clientes no envían ninguno, y `grpc.max_timeout_secs` limita los timeouts del cliente. Ambos están sin definir por defecto (sin plazo ni límite de tiempo de lectura de petición); define ambos para clientes no confiables.

`$call->getContext()->deadline` contiene el plazo como marca de tiempo Unix en segundos o `null`. `receivedAt` contiene la marca de tiempo cuando Rapira terminó de leer el mensaje de petición.

Prueba un plazo de dos segundos:

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
grpcurl -plaintext -max-time 2 -d '{"text":"hello"}' 127.0.0.1:50051 example.v1.Echo/Echo
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
'{"text":"hello"}' | grpcurl -plaintext -max-time 2 -d '@' 127.0.0.1:50051 example.v1.Echo/Echo
```
{{< /code-tab >}}
{{< /code-group >}}

Cuando expira un plazo, el cliente recibe `DEADLINE_EXCEEDED` e `isCancelled()` devuelve `true`. Rapira no puede interrumpir código PHP en ejecución, así que comprueba `isCancelled()` durante operaciones largas y captura `WorkDiscardedException` alrededor de las llamadas de respuesta.

El timeout de `receive()` limita solo esperas inactivas y no afecta a los plazos de llamada. Usa `grpc.pool.request_terminate_timeout_secs` para un límite de reloj de pared del watchdog.

## Cargar el descriptor set desde una URL {#descriptor-set-url}

Cualquier valor de `descriptor_set` que empiece por `http://` o `https://` se trata como una URL (como una [entrada de imagen de Buf](https://buf.build/docs/reference/inputs/#image-formats)); todos los demás valores son rutas de archivo:

```toml
[grpc]
descriptor_set = "https://schemas.example.com/billing/v42/api.binpb"
```

Rapira descarga el descriptor set con una petición GET al arrancar antes de iniciar los workers. Cualquier fallo de descarga termina con código `1` sin reintentos, y Rapira no guarda copia local.

- El cuerpo de la respuesta debe ser un `FileDescriptorSet` binario sin comprimir.
- Rapira sigue hasta 10 redirecciones (incluido de `https://` a `http://`). Un estado HTTP `400` o superior hace fallar el arranque.
- HTTPS usa el almacén de confianza del sistema. En Linux, define `SSL_CERT_FILE` o `SSL_CERT_DIR` para una CA personalizada. En macOS y Windows, Rapira usa el almacén de certificados del sistema operativo e ignora esas variables.
- La información de usuario de la URL (`https://user:password@host/api.binpb`) envía credenciales HTTP Basic. Los registros omiten información de usuario y cadenas de consulta.
- Los ajustes de proxy leen `ALL_PROXY`, `HTTPS_PROXY`, `HTTP_PROXY` y `NO_PROXY`.
- La conexión, las cabeceras de respuesta y el cuerpo tienen un timeout de 30 segundos cada uno; el tamaño máximo del conjunto es 64 MiB.

> [!WARNING]
> Rapira no verifica las sumas de verificación ni las firmas del descriptor set. Usa un host `https://` de confianza que nunca redirija a `http://`. Versiona cada URL de esquema en la ruta en lugar de sobrescribir una URL en el sitio para que cada instancia del servidor cargue el mismo esquema.

## Servicios y reflexión

Rapira carga el descriptor set una vez al arrancar; conjuntos no válidos, importaciones faltantes, descargas fallidas o servicios configurados desconocidos hacen fallar el arranque. Reinicia Rapira tras cambiar el esquema porque las recargas mantienen el conjunto cargado.

Por defecto, el pool atiende servicios de archivos que ningún otro archivo del conjunto importa, omitiendo dependencias importadas como `google/longrunning/operations.proto`. Define `grpc.services` (por ejemplo `["billing.v1.InvoiceService"]`) para atender un subconjunto o un servicio importado.

Los métodos client-streaming, métodos de streaming bidireccional, servicios no atendidos y métodos desconocidos devuelven `UNIMPLEMENTED`. El arranque registra una advertencia por cada método client-streaming o bidireccional de un servicio atendido.

Rapira desactiva la reflexión por defecto. Definir `reflection = true` activa `grpc.reflection.v1` y `grpc.reflection.v1alpha`, exponiendo cada archivo y símbolo del descriptor set.

Con `reflection = false`, pasa los archivos proto a `grpcurl`:

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
grpcurl -plaintext -import-path proto -proto echo.proto -d '{"text":"hello"}' 127.0.0.1:50051 example.v1.Echo/Echo
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
'{"text":"hello"}' | grpcurl -plaintext -import-path proto -proto echo.proto -d '@' 127.0.0.1:50051 example.v1.Echo/Echo
```
{{< /code-tab >}}
{{< /code-group >}}

## Comprobaciones de salud

Rapira atiende el [protocolo de comprobación de salud de gRPC](https://github.com/grpc/grpc/blob/master/doc/health-checking.md) (`grpc.health.v1.Health`) en la escucha gRPC. `Check` y `Watch` devuelven `SERVING` para `""` y cada servicio atendido, y `NOT_SERVING` durante el apagado.

El servicio de salud no sondea a PHP; si PHP falla al arrancar, el estado sigue siendo `SERVING` mientras las llamadas RPC devuelven `UNAVAILABLE`. `grpc.services` no puede listar los servicios integrados de salud ni de reflexión.

Comprueba la salud mediante Connect JSON sin esquema:

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
curl -H 'Content-Type: application/json' -d '{}' http://127.0.0.1:50051/grpc.health.v1.Health/Check
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
'{}' | curl.exe -H "Content-Type: application/json" -d '@-' http://127.0.0.1:50051/grpc.health.v1.Health/Check
```
{{< /code-tab >}}
{{< /code-group >}}

## Protocolos y límites {#protocols-and-limits}

- Usa gRPC-Web binario (`application/grpc-web+proto`). Rapira no admite el modo texto de gRPC-Web y devuelve `UNIMPLEMENTED`.
- Configura la gestión de preflight CORS en tu proxy inverso; Rapira no responde a peticiones de comprobación previa CORS.
- El JSON de Connect no válido devuelve `INVALID_ARGUMENT` antes de ejecutar PHP. El decodificador JSON ignora campos desconocidos pero rechaza nombres de enum desconocidos.
- Los métodos con `option idempotency_level = NO_SIDE_EFFECTS;` también aceptan peticiones `GET` de Connect.
- Los mensajes admiten compresión gzip; otras codificaciones devuelven `UNIMPLEMENTED`.
- Las peticiones a servicios PHP tienen límites fijos de 4 MiB para el cuerpo y 4 MiB para el mensaje descomprimido (`RESOURCE_EXHAUSTED` por encima del límite).
- Una respuesta PHP que falla al codificarse como Connect JSON devuelve `INTERNAL` y registra una advertencia (el protobuf binario omite la conversión JSON).
- La decodificación JSON de peticiones Connect limita la memoria de los elementos decodificados a 32 MiB por campo y la profundidad de anidamiento de protobuf a 100. Las peticiones que superan cualquiera de estos límites devuelven `INVALID_ARGUMENT` antes de ejecutar PHP. Para clientes no confiables, coloca un proxy delante de Rapira para limitar el tamaño de la petición descomprimida.
- `$call->getContext()->tls` es siempre `null`. Termina TLS en un proxy (usando HTTP/2 hacia Rapira para gRPC nativo).
- Keepalive de HTTP/2 envía un PING tras `grpc.keepalive_interval_secs` de inactividad (por defecto `10` s) y cierra la conexión tras `grpc.keepalive_timeout_secs` (por defecto `10` s) sin respuesta. Estas claves no se aplican a clientes HTTP/1.1.

## HTTP y gRPC juntos

Una sola configuración puede activar tanto `[http]` como `[grpc]`. Cada plugin ejecuta su propia escucha, script de entrada, cola y pool de workers dentro de un único proceso de servidor. `[grpc.pool]` acepta las mismas claves que `[http.pool]` con `mode = "dispatcher"`. Consulta [Configuración](/es/docs/configuration#grpc) y [Modelo de procesos](/es/docs/process-model).

## Notas de Windows

Windows ofrece la misma escucha gRPC, el interceptor `[grpc.auth]` y la API PHP con estas diferencias:

- `grpc.listen` acepta únicamente direcciones TCP (no se admiten sockets `unix:`).
- `grpc.pool.execution_clock` acepta `"cpu"` por paridad de configuración mientras usa temporizadores de reloj de pared.
- Windows no tiene señales de recarga `SIGHUP` ni `SIGUSR2`; reinicia Rapira tras cambios de código o configuración.

## Stubs para el IDE

Añade [`rapira.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira.stub.php), [`rapira_grpc.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/plugins/grpc/rapira_grpc.stub.php) y [`rapira_exception.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira_exception.stub.php) a tu proyecto para obtener autocompletado en el IDE.

<section class="faq-section">
<details class="faq-item">
<summary>¿Cómo se aplican los límites de tamaño de entrada?</summary>
<div class="faq-answer">

El límite de cuerpo de petición de 4 MiB incluye el prefijo de trama de mensaje de cinco bytes. Los servicios integrados de salud y reflexión limitan los mensajes entrantes a 16 KiB. Ninguno de los límites restringe el tamaño de la respuesta.

</div>
</details>
<details class="faq-item">
<summary>¿Qué límites se aplican a <code>google.protobuf.Any</code> en respuestas JSON?</summary>
<div class="faq-answer">

La codificación JSON de respuestas Connect decodifica cada carga útil `google.protobuf.Any` con un presupuesto separado de 32 MiB. Superar ese presupuesto devuelve `INTERNAL` y registra una advertencia. Los clientes protobuf binarios omiten esta conversión.

</div>
</details>
</section>

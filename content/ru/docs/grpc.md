---
title: gRPC
description: "Обслуживайте унарные и серверно-потоковые вызовы gRPC, gRPC-Web и Connect из диспетчера PHP и вызывайте их через grpcurl или curl."
---

Rapira обслуживает унарные и серверно-потоковые вызовы RPC из PHP. Один слушатель принимает вызовы gRPC, gRPC-Web и Connect по HTTP/1.1 или незашифрованному HTTP/2 через TCP или Unix-сокеты. Унарный вызов переносит одно сообщение запроса и одно сообщение ответа; серверно-потоковый вызов переносит одно сообщение запроса и ноль или более сообщений ответа.

Пул gRPC использует режим Dispatcher и передаёт в PHP бинарные байты protobuf. Каждый поток воркера может удерживать до 128 параллельных вызовов с PHP Fibers. Rapira не поддерживает методы клиентского потока и двунаправленной потоковой передачи и не завершает TLS.

## Запуск эхо-сервиса

Установите Rapira, [buf](https://buf.build/docs/installation/) (для сборки набора дескрипторов) и [grpcurl](https://github.com/fullstorydev/grpcurl#installation) для тестирования клиентом. Этот пример возвращает сырые байты запроса и не требует сгенерированных классов PHP или расширения PHP gRPC.

Создайте такую структуру каталогов:

```text
app/
├── proto/
│   └── echo.proto
├── grpc.php
└── rapira.toml
```

### Определите сервис

Сохраните `proto/echo.proto`:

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

HTTP-маршрут имеет вид `/example.v1.Echo/Echo`. PHP получает имя метода без начального слеша: `example.v1.Echo/Echo`.

### Соберите набор дескрипторов

Rapira загружает схему из бинарного `google.protobuf.FileDescriptorSet`, содержащего все импортированные файлы. Соберите его из `app/`:

```sh
buf build proto --as-file-descriptor-set -o api.binpb
```

Либо соберите его через `protoc` с флагом `--include_imports`:

```sh
protoc --include_imports --descriptor_set_out=api.binpb -I proto proto/echo.proto
```

Во время работы Rapira не требует исполняемого файла `protoc`.

### Напишите PHP-диспетчер

Сохраните `grpc.php`:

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

`ClosedException` завершает цикл при остановке или перезапуске приложения. `WorkDiscardedException` означает, что Rapira уже отменила вызов.

### Настройте слушатель и пул

Сохраните `rapira.toml`:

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

Относительный путь `descriptor_set` разрешается относительно каталога, содержащего `rapira.toml`. Он также принимает HTTP(S) URL; см. [Загрузка набора дескрипторов по URL](#descriptor-set-url). Серверу только для gRPC не нужна секция `[http]`.

Запустите сервер из `app/`:

```sh
rapira serve rapira.toml
```

### Вызовите сервис

Получите список обслуживаемых сервисов из другого терминала:

```sh
grpcurl -plaintext 127.0.0.1:50051 list
```

Вызовите `Echo`:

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

`grpcurl` читает схему через рефлексию. Передайте `-v` перед адресом, чтобы увидеть заголовки и трейлеры ответа.

Клиенты Connect могут отправлять JSON напрямую; Rapira преобразует JSON в бинарный protobuf для PHP и преобразует бинарный ответ PHP обратно в JSON:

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

## Использование сгенерированных сообщений PHP

Сгенерируйте классы PHP с помощью `protoc` и Composer, когда обработчикам нужно читать или изменять поля protobuf. Выполните эти команды из `app/`:

```sh
composer require google/protobuf
mkdir generated
protoc --proto_path=proto --php_out=generated proto/echo.proto
```

Добавьте пространства имён в `autoload.psr-4` файла `composer.json`:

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

Пересоберите автозагрузчик:

```sh
composer dump-autoload
```

Загрузите его перед циклом в `grpc.php`:

```php
require __DIR__ . '/vendor/autoload.php';
```

Замените строку `$call->respond(...)` внутри внутреннего блока `try`:

```php
$message = new Example\V1\EchoMessage();
$message->mergeFromString($call->getMessage());
$message->setText(strtoupper($message->getText()));
$call->respond($message->serializeToString());
```

Перезапустите сервер. Вызов `Echo` теперь вернёт `{"text":"HELLO"}`. В продакшен-обработчиках перехватывайте исключения разбора protobuf и вызывайте `$call->fail(new Rapira\Grpc\Status(StatusCode::InvalidArgument, 'invalid request'))`. См. [руководство по сгенерированному коду PHP](https://protobuf.dev/reference/php/php-generated/).

## Серверно-потоковые вызовы {#server-streaming}

Rapira обслуживает серверно-потоковые вызовы RPC по gRPC, бинарному gRPC-Web и потоковому Connect. Унарный запрос Connect к серверно-потоковому методу возвращает `UNIMPLEMENTED` (HTTP `501`).

Добавьте серверно-потоковый метод в `proto/echo.proto`:

```protobuf
service Echo {
  rpc Echo(EchoMessage) returns (EchoMessage);
  rpc Watch(EchoMessage) returns (stream EchoMessage);
}
```

Пересоберите набор дескрипторов:

```sh
buf build proto --as-file-descriptor-set -o api.binpb
```

Обрабатывайте `UnaryCall` и `ServerStreamingCall` в `grpc.php`, передавая `\Generator`, возвращающий бинарные строки protobuf, в `ServerStreamingCall::respond()`:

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

Вызовите `Watch`:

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

Правила серверной потоковой передачи:

- Rapira применяет обратное давление между `yield`, чтобы воркер не буферизовал в памяти неограниченный поток.
- Первый `yield` фиксирует заголовки ответа и блокирует трейлеры для успешного потока `OK`. Вызов `addHeader()` или `addBinaryHeader()` после первого `yield` выбрасывает `Rapira\Grpc\Exception\HeadersAlreadyCommittedError`, а поток со статусом `OK` игнорирует трейлеры, добавленные после первого `yield`.
- Вызов `fail()` отправляет все трейлеры, включая добавленные после первого `yield`. Генератор, который завершается без единого `yield`, отправляет свои заголовки и все трейлеры.
- Отмена клиентом, разрыв соединения или истечение дедлайна выбрасывает `WorkDiscardedException` в точке `yield`.
- Если генератор выбрасывает другое исключение (`Throwable`), оно выходит за пределы `respond()`, оставляя вызов незавершённым, чтобы вы могли вызвать `fail()`. Рекурсивный вызов `respond()` внутри генератора выбрасывает `Rapira\Exception\AlreadyFinalizedError`, а передача генератора, уже выполняющегося в другом Fiber, выбрасывает `\Error`.

## Контракт диспетчера

`\Rapira\get_dispatcher()` возвращает `Rapira\Grpc\GrpcDispatcher` в пуле gRPC. Загружайте автозагрузчик и общие сервисы до цикла.

| API | Поведение |
| --- | --- |
| `name()` | Возвращает `"grpc"`. |
| `getInfo(): GrpcDispatcherInfo` | Возвращает `pendingCount()` (ожидающие вызовы) и `activeCount()` (`0` до `128` незавершённых вызовов). |
| `receive(int $timeout = -1)` | Возвращает следующий `UnaryCall` или `ServerStreamingCall`. Таймаут задаётся в микросекундах (`-1` ждёт бесконечно); по лимиту выбрасывает `Rapira\Exception\TimeoutException`. |
| `tryReceive()` | Возвращает `UnaryCall`, `ServerStreamingCall` или `null` без ожидания (в том числе при лимите в `128` вызовов). |
| `getServices()` | Перечисляет обслуживаемые объекты `ServiceInfo` с записями `MethodInfo` (`inputType`, `outputType` и `MethodKind`: `Unary`, `ServerStreaming`, `ClientStreaming`, `BidiStreaming`). Доступно до первого вызова. |
| `$call->getContext()` | Возвращает `Rapira\Grpc\Call\Context` (`method`, `metadata`, `remote`, `protocol`, `receivedAt`, `deadline`, `tls`). |
| `$call->getMessage()` | Возвращает бинарную строку protobuf запроса. |
| `$call->respond(...)` | Завершает `UnaryCall` сериализованной строкой protobuf или управляет `\Generator` для `ServerStreamingCall`. |
| `$call->fail(Status $status)` | Завершает вызов со статусом ошибки gRPC. |
| `$call->isCancelled()` | Сообщает об отмене клиентом, закрытии соединения или истечении дедлайна. |
| `$call->isFinalized()` | Сообщает, завершён ли вызов. |

Повторное завершение выбрасывает `Rapira\Exception\AlreadyFinalizedError`. Ответ после отмены выбрасывает `WorkDiscardedException`.

Если PHP сбрасывает вызов без завершения или выбрасывает непойманное исключение, клиент получает `INTERNAL` (`internal error`) без сообщения PHP.

Маршрутизируйте многометодные сервисы по `$call->getContext()->method`. `$call->getContext()->protocol` принимает значения `Grpc`, `GrpcWeb` или `Connect` (`Protocol::Rest` - зарезервированный вариант, который Rapira не выдаёт). Сбрасывайте состояние вызова перед следующей итерацией. Диспетчер gRPC не заполняет суперглобальные переменные HTTP.

## Параллельные вызовы {#concurrent-calls}

Каждый поток воркера может удерживать до `128` незавершённых вызовов одновременно для обработчиков на Fibers. При лимите `128` метод `tryReceive()` возвращает `null`, `receive(0)` выбрасывает `Rapira\Exception\TimeoutException`, а блокирующий `receive()` выбрасывает `\Error`.

Этот пример обрабатывает `UnaryCall` и `ServerStreamingCall` параллельно в пуле Fibers с использованием неблокирующих сокетов и `stream_select()`:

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

const MAX_CONCURRENT = 64; // Не более 128 на один поток воркера.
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
            \Fiber::suspend(['w', $sock]); // Дождитесь завершения асинхронного подключения.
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
            // Создавайте новый генератор для каждого вызова; не делите один генератор между Fibers.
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
        // Клиент отменил вызов или истёк дедлайн.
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
                // Сбросьте ссылку на вызов до перехода в ожидание, чтобы Rapira сразу освободила слот.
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

Соблюдайте эти правила gRPC в параллельных обработчиках на Fibers:

- **Сбрасывайте ссылки на вызов и метаданные до ожидания:** присваивайте `$call = null` в блоке `finally` внутри Fiber. Также очищайте переменные, хранящие `$call->getResponseMetadata()`, потому что этот метод возвращает сам `$call`.
- **Создавайте отдельный генератор на каждый поток:** не используйте один `\Generator` в разных Fibers. Передача генератора, уже выполняющегося в другом Fiber, выбрасывает `\Error`.
- **Проверяйте отмену после асинхронных ожиданий:** вызывайте `$call->isCancelled()` после каждого ожидания I/O, чтобы пропустить лишнюю работу при истёкшем дедлайне. Перехватывайте `WorkDiscardedException` вокруг `respond()` и `fail()`.
- **Учитывайте обратное давление потоковой отправки:** если медленный клиент перестаёт читать данные, `ServerStreamingCall::respond()` блокирует поток воркера и приостанавливает остальные Fibers в этом потоке.

См. [Параллельные обмены](/ru/docs/dispatcher/#concurrent-exchanges), чтобы узнать подробнее о пуле Fibers, обработке `EINTR` и случаях, когда лучше оставить последовательный цикл `receive()`.

## Возврат ошибок и деталей

Используйте `fail()` для ожидаемых ошибок приложения:

```php
$call->fail(new Rapira\Grpc\Status(
    Rapira\Grpc\StatusCode::InvalidArgument,
    'text is required',
));
```

`StatusCode` содержит 16 кодов ошибок gRPC и не имеет варианта `Ok`. Успешный `respond()` отправляет `OK`, а `fail()` отправляет статусы ошибок.

Необязательный третий аргумент `Status` принимает список объектов `Rapira\Grpc\ErrorDetail` (URL типа protobuf и сериализованные байты сообщения). gRPC и gRPC-Web отправляют детали в `grpc-status-details-bin`; Connect включает их в тело ошибки JSON. Создавайте `ErrorDetail` через конструктор; `ReflectionClass::newInstanceWithoutConstructor()` выбрасывает `ReflectionException`.

Rapira не перехватывает `Rapira\Grpc\Exception\GrpcException` автоматически. Перехватывайте его и передавайте `$e->status` в `fail()`.

Rapira возвращает `UNAVAILABLE` до запуска PHP, если:

- Очередь пула оставалась полной 30 секунд или заполнен бюджет 64 МиБ ожидающих тел.
- Пул останавливается.
- Ни один воркер не готов во время задержки повтора после сбоя запуска.

Интерцептор также может отклонить вызов до запуска PHP собственным статусом, например `UNAUTHENTICATED`. См. [Интерцепторы](#interceptors).

## Метаданные {#metadata}

Читаются метаданные запроса из `$call->getContext()->metadata`. `values($name)` возвращает все значения для `$name` в порядке поступления (без учёта регистра). Массив только для чтения `entries` хранит имена в нижнем регистре.

Rapira удаляет транспортные заголовки (`grpc-timeout`, `content-type`, `te`) и отбрасывает текстовые значения с непечатными символами ASCII. Для ключей `-bin` Rapira разбивает значения по `,`, декодирует каждую часть из base64 в сырые байты и отбрасывает части, которые не удалось декодировать. Когда включён [OpenTelemetry](/ru/docs/opentelemetry/#host-spans), Rapira заменяет входящие метаданные `traceparent` на контекст серверного спана хоста, сохраняя `tracestate` и `baggage`. Когда OpenTelemetry отключён, заголовки трассировки передаются в PHP без изменений.

Устанавливайте метаданные ответа перед вызовом `respond()` или `fail()`:

```php
$requestId = $call->getContext()->metadata->values('x-request-id')[0] ?? '';
$metadata = $call->getResponseMetadata();
$metadata->addHeader('x-request-id', $requestId);
$metadata->addBinaryHeader('x-token-bin', "\x00\xff");
$metadata->addTrailer('x-result', 'completed');
```

`addHeader()` и `addTrailer()` принимают печатные символы ASCII (включая пустые строки), удаляя начальные и конечные пробелы при отправке. Используйте `addBinaryHeader()` и `addBinaryTrailer()` с именами на `-bin` для бинарных байтов.

Rapira переводит имена метаданных ответа в нижний регистр. Имена могут содержать только `0-9`, `a-z`, `_`, `-` и `.` ([протокол gRPC по HTTP/2](https://github.com/grpc/grpc/blob/master/doc/PROTOCOL-HTTP2.md#requests)). Транспортные имена, некорректные имена, недопустимые значения или имена `-bin` в текстовых методах выбрасывают `\ValueError`. Повторяющиеся имена добавляют значения.

`headers()` и `trailers()` возвращают снимки. Connect отправляет каждый трейлер в виде заголовка с префиксом `trailer-`. Передавайте метаданные запроса в `grpcurl` через `-H 'x-request-id: demo-1'`.

> [!NOTE]
> `$call->getResponseMetadata()` возвращает сам объект вызова (`UnaryCall` или `ServerStreamingCall`). Не сохраняйте эту ссылку после завершения вызова, иначе вызов останется живым между итерациями.

## Интерцепторы {#interceptors}

Перечисляйте интерцепторы в `grpc.interceptors` в порядке выполнения, каждый со своей таблицей конфигурации. Rapira включает интерцептор `auth`.

### Аутентификация {#authentication}

`auth` требует настроенный bearer-токен в каждом вызове. Храните по одному токену в строке файла токенов:

```text
# токены gRPC для rapira
2f1c9a7e4b0d4c8f9e3a
ci.deploy-token
```

Rapira удаляет пробелы в начале и конце каждой строки и игнорирует пустые строки и комментарии `#`. Токены могут содержать `A-Z`, `a-z`, `0-9`, `-`, `.`, `_`, `~`, `+` и `/`, с необязательными завершающими `=`. Включите интерцептор в `rapira.toml`:

```toml
[grpc]
descriptor_set = "api.binpb"
interceptors = ["auth"]

[grpc.auth]
tokens_file = "grpc-tokens"
```

Относительный путь `tokens_file` разрешается относительно каталога `rapira.toml`. См. [Таблица `[grpc.auth]`](/ru/docs/configuration/#grpc-auth).

Клиенты передают одно значение метаданных `authorization` в формате `Bearer <token>`:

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

Поскольку слушатель работает по незашифрованному каналу, поставьте [TLS-прокси](#protocols-and-limits) перед недоверенными сетевыми клиентами ([RFC 6750 §5.3](https://www.rfc-editor.org/rfc/rfc6750#section-5.3)).

Отсутствующий или недействительный токен возвращает `UNAUTHENTICATED` (HTTP `401` с `WWW-Authenticate: Bearer` для унарных вызовов Connect) до чтения тела и вызова PHP.

- `grpc.health.v1.Health` не требует токена, чтобы [gRPC-пробы Kubernetes](https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/#define-a-grpc-liveness-probe) работали без метаданных.
- Рефлексия требует токен.
- Неаутентифицированный вызов неизвестного метода возвращает `UNAUTHENTICATED`, а не `UNIMPLEMENTED`.
- PHP по-прежнему получает метаданные `authorization` в аутентифицированных вызовах.

Rapira загружает файл токенов один раз при запуске и сравнивает дайджесты SHA-256 за постоянное время. Нечитаемые файлы, пустые файлы и недействительные токены приводят к ошибке запуска. Перезапустите Rapira для загрузки изменённых токенов; перезагрузки сохраняют исходный набор.

## Дедлайны и отмена

Клиенты задают таймауты через `grpc-timeout` (gRPC, gRPC-Web) или `connect-timeout-ms` (Connect). `grpc.default_timeout_secs` задаёт резервный дедлайн, когда клиент его не присылает, а `grpc.max_timeout_secs` ограничивает клиентские таймауты сверху. Оба по умолчанию не заданы (без дедлайна и без лимита времени чтения запроса); задайте оба параметра для недоверенных клиентов.

`$call->getContext()->deadline` хранит дедлайн в виде отметки времени Unix в секундах или `null`. `receivedAt` хранит время завершения чтения сообщения запроса Rapira.

Проверьте двухсекундный дедлайн:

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

При истечении дедлайна клиент получает `DEADLINE_EXCEEDED`, а `isCancelled()` возвращает `true`. Rapira не может вытеснять выполняющийся код PHP, поэтому проверяйте `isCancelled()` во время долгих операций и перехватывайте `WorkDiscardedException` вокруг вызовов ответа.

Таймаут `receive()` ограничивает только ожидание в простое и не влияет на дедлайны вызовов. Используйте `grpc.pool.request_terminate_timeout_secs` для ограничения watchdog по реальному времени.

## Загрузка набора дескрипторов по URL {#descriptor-set-url}

Любое значение `descriptor_set`, начинающееся с `http://` или `https://`, обрабатывается как URL (подобно [входному образу Buf](https://buf.build/docs/reference/inputs/#image-formats)); все остальные значения являются путями к файлам:

```toml
[grpc]
descriptor_set = "https://schemas.example.com/billing/v42/api.binpb"
```

Rapira скачивает набор дескрипторов одним запросом GET при запуске, до старта воркеров. Любая ошибка скачивания завершает работу с кодом `1` без повторов, и локальная копия не сохраняется.

- Тело ответа должно быть несжатым бинарным `FileDescriptorSet`.
- Rapira следует не более чем 10 перенаправлениям (включая переход с `https://` на `http://`). Статус HTTP `400` или выше вызывает сбой запуска.
- HTTPS использует системное хранилище доверенных сертификатов. На Linux задайте `SSL_CERT_FILE` или `SSL_CERT_DIR` для собственного CA. На macOS и Windows Rapira использует хранилище сертификатов ОС и игнорирует эти переменные.
- Userinfo в URL (`https://user:password@host/api.binpb`) отправляет учётные данные HTTP Basic. Логи удаляют userinfo и строки запроса.
- Настройки прокси читаются из `ALL_PROXY`, `HTTPS_PROXY`, `HTTP_PROXY` и `NO_PROXY`.
- Подключение, заголовки ответа и тело имеют по 30-секундному таймауту; максимальный размер набора равен 64 МиБ.

> [!WARNING]
> Rapira не проверяет контрольные суммы или подписи наборов дескрипторов. Используйте доверенный хост `https://`, который никогда не перенаправляет на `http://`. Версионируйте каждый URL схемы в пути вместо перезаписи одного URL на месте, чтобы каждый экземпляр сервера загружал одну и ту же схему.

## Сервисы и рефлексия

Rapira загружает набор дескрипторов один раз при запуске; некорректные наборы, отсутствующие импорты, сбои скачивания или неизвестные настроенные сервисы останавливают запуск. Перезапускайте Rapira после изменения схемы, так как перезагрузки сохраняют загруженный набор.

По умолчанию Rapira обслуживает сервисы из файлов, которые не импортируются никаким другим файлом набора, пропуская импортированные зависимости вроде `google/longrunning/operations.proto`. Задайте `grpc.services` (например `["billing.v1.InvoiceService"]`), чтобы обслуживать подмножество или импортированный сервис.

Методы клиентского потока, методы двунаправленного потока, необслуживаемые сервисы и неизвестные методы возвращают `UNIMPLEMENTED`. При запуске записывается предупреждение для каждого метода клиентского или двунаправленного потока в обслуживаемом сервисе.

Rapira отключает рефлексию по умолчанию. Установка `reflection = true` включает `grpc.reflection.v1` и `grpc.reflection.v1alpha`, открывая доступ ко всем файлам и символам в наборе дескрипторов.

При `reflection = false` передайте proto-файлы в `grpcurl`:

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

## Проверки состояния

Rapira обслуживает [протокол проверки состояния gRPC](https://github.com/grpc/grpc/blob/master/doc/health-checking.md) (`grpc.health.v1.Health`) на слушателе gRPC. `Check` и `Watch` возвращают `SERVING` для `""` и каждого обслуживаемого сервиса, и `NOT_SERVING` во время остановки.

Сервис проверки состояния не проверяет PHP; если PHP не загрузился, статус остаётся `SERVING`, а вызовы RPC возвращают `UNAVAILABLE`. `grpc.services` не может указывать встроенные сервисы проверки состояния или рефлексии.

Проверьте состояние через Connect JSON без схемы:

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

## Протоколы и ограничения {#protocols-and-limits}

- Используйте бинарный gRPC-Web (`application/grpc-web+proto`). Rapira не поддерживает текстовый режим gRPC-Web и возвращает `UNIMPLEMENTED`.
- Настройте обработку предварительных запросов CORS на обратном прокси; Rapira не отвечает на предварительные запросы CORS.
- Некорректный Connect JSON возвращает `INVALID_ARGUMENT` до запуска PHP. Декодер JSON игнорирует неизвестные поля, но отклоняет неизвестные имена перечислений.
- Методы с `option idempotency_level = NO_SIDE_EFFECTS;` также принимают запросы Connect `GET`.
- Сообщения поддерживают сжатие gzip; другие кодировки возвращают `UNIMPLEMENTED`.
- Запросы к PHP-сервисам имеют фиксированные лимиты тела 4 МиБ и распакованного сообщения 4 МиБ (`RESOURCE_EXHAUSTED` при превышении).
- Ответ PHP, который не удаётся закодировать в Connect JSON, возвращает `INTERNAL` и пишет предупреждение в лог (бинарный protobuf пропускает преобразование JSON).
- Декодирование Connect JSON в запросах ограничивает память декодированных элементов 32 МиБ на поле и глубину вложенности protobuf до 100 уровней. Запросы, превышающие любой из этих лимитов, возвращают `INVALID_ARGUMENT` до запуска PHP. Для недоверенных клиентов поставьте перед Rapira прокси, ограничивающий размер распакованного запроса.
- `$call->getContext()->tls` всегда равен `null`. Завершайте TLS на прокси (используя HTTP/2 до Rapira для нативного gRPC).
- Keepalive HTTP/2 отправляет PING после `grpc.keepalive_interval_secs` простоя (по умолчанию `10` с) и закрывает соединение через `grpc.keepalive_timeout_secs` (по умолчанию `10` с) без ответа. Эти ключи не действуют для клиентов HTTP/1.1.

## HTTP и gRPC вместе

Одна конфигурация может включать одновременно `[http]` и `[grpc]`. Каждый плагин запускает собственный слушатель, входной скрипт, очередь и пул воркеров внутри одного процесса сервера. `[grpc.pool]` принимает те же ключи, что и `[http.pool]`, при `mode = "dispatcher"`. См. [Конфигурация](/ru/docs/configuration/#grpc) и [Модель процессов](/ru/docs/process-model/).

## Особенности Windows

Windows обслуживает тот же слушатель gRPC, интерцептор `[grpc.auth]` и PHP API со следующими отличиями:

- `grpc.listen` принимает только адреса TCP (сокеты `unix:` не поддерживаются).
- `grpc.pool.execution_clock` принимает `"cpu"` для совместимости конфигурации, используя при этом таймеры реального времени.
- На Windows нет сигналов перезагрузки `SIGHUP` и `SIGUSR2`; перезапускайте Rapira после изменения кода или конфигурации.

## Стабы для IDE

Добавьте [`rapira.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira.stub.php), [`rapira_grpc.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/plugins/grpc/rapira_grpc.stub.php) и [`rapira_exception.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira_exception.stub.php) в проект для автодополнения в IDE.

<section class="faq-section">
<details class="faq-item">
<summary>Как применяются ограничения размера входящих данных?</summary>
<div class="faq-answer">

Лимит тела запроса 4 МиБ включает пятибайтовый префикс фрейма сообщения. Встроенные сервисы проверки состояния и рефлексии ограничивают входящие сообщения 16 КиБ. Ни один из лимитов не ограничивает размер ответа.

</div>
</details>
<details class="faq-item">
<summary>Какие ограничения действуют для <code>google.protobuf.Any</code> в JSON-ответах?</summary>
<div class="faq-answer">

Кодирование Connect JSON в ответах декодирует каждую полезную нагрузку `google.protobuf.Any` с отдельным бюджетом 32 МиБ. Превышение этого бюджета возвращает `INTERNAL` и пишет предупреждение в лог. Клиенты бинарного protobuf пропускают это преобразование.

</div>
</details>
</section>

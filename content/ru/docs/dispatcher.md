---
title: Режим Dispatcher
description: "Цикл HTTP-диспетчера Rapira, API Request и Exchange, загрузки файлов, sendFile() и исключения диспетчера."
---

Режим Dispatcher сохраняет PHP-приложение инициализированным между запросами, как [режим Worker](/ru/docs/worker/), но передаёт каждый запрос как объект через `\Rapira\get_dispatcher()->receive()` вместо заполнения суперглобальных переменных. Это руководство охватывает HTTP-диспетчер; API вызовов gRPC описан в [gRPC](/ru/docs/grpc/), а сравнение всех режимов - в [Режимах выполнения](/ru/docs/execution-modes/).

## Цикл получения

Инициализируйте приложение, получите диспетчер и выполняйте цикл, пока Rapira не закроет его:

```php
<?php
// worker.php
use Rapira\Exception\ClosedException;
use Rapira\Exception\WorkDiscardedException;
use Rapira\LogLevel;

require __DIR__ . '/vendor/autoload.php';

$app = new App(); // Воркер создаёт этот объект один раз и использует его повторно.
$dispatcher = \Rapira\get_dispatcher();

while (true) {
    try {
        $exchange = $dispatcher->receive();
    } catch (ClosedException) {
        break; // Для этого воркера больше не будет запросов.
    }

    try {
        $body = $app->handle($exchange->getRequest());
        $exchange->writeHead(200, ['content-type' => ['text/plain']]);
        $exchange->writeBody($body); // $eos по умолчанию true, поэтому этот вызов завершает ответ.
    } catch (WorkDiscardedException) {
        // Клиент отключился до завершения ответа.
    } catch (\Throwable $e) {
        \Rapira\log('request failed', LogLevel::Error, ['exception' => $e]);
    }

    unset($exchange); // Если ответ не завершён, Rapira отправит 500 или оборвёт ответ.
}
```

Режим по умолчанию - Dispatcher. Задайте его явно в `[http.pool]` файла `rapira.toml`:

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

Все ключи пула описаны в разделе [Конфигурация](/ru/docs/configuration/#http-pool).

## Получение запроса

`\Rapira\get_dispatcher()` возвращает `Rapira\Http\HttpDispatcher` в пуле HTTP. В режимах Classic и Worker функция выбрасывает `Rapira\Exception\NoDispatcherError`. Используйте `\Rapira\get_mode()` в скриптах, поддерживающих несколько режимов.

| Метод | Поведение |
| --- | --- |
| `receive(int $timeout = -1): Exchange` | Ожидает следующий запрос. Таймаут задаётся в микросекундах (`-1` ждёт бесконечно, `0` возвращается немедленно). Выбрасывает `Rapira\Exception\TimeoutException` по таймауту. |
| `tryReceive(): ?Exchange` | Возвращает следующий запрос или `null` без ожидания (в том числе когда у этого воркера уже открыто `128` незавершённых обменов). |
| `getInfo(): HttpDispatcherInfo` | Возвращает `pendingCount()` (запросы в очереди для этого воркера) и `activeCount()` (`0` до `128` незавершённых обменов). |
| `name(): string` | Возвращает `"http"`. |

`receive()` блокирует поток PHP-воркера с нулевой нагрузкой на CPU во время ожидания и пропускает запросы в очереди, чьи клиенты уже отключились. Таймер PHP `max_execution_time` приостанавливается во время ожидания в `receive()` в простое или ожидания места в потоке ответа и сбрасывается, когда свободный воркер принимает запрос. Когда параллельно выполняется несколько обменов и один из них завершается при наличии других открытых, Rapira продлевает `max_execution_time` от текущего лимита PHP без перезаписи `set_time_limit()`. Поведение `execution_clock` и многоворкерного таймера описано в разделе [Управление пулом](/ru/docs/process-model/#pool-management).

## Параллельные обмены {#concurrent-exchanges}

Каждый поток воркера может удерживать до `128` незавершённых обменов одновременно, позволяя циклу событий на PHP Fibers мультиплексировать запросы, ограниченные вводом-выводом. Вызывайте `tryReceive()` внутри цикла Fibers, чтобы забирать новые запросы без блокировки потока воркера.

При достижении предела в `128` обменов `tryReceive()` возвращает `null`, `receive(0)` выбрасывает `Rapira\Exception\TimeoutException`, а `receive()` с любым другим таймаутом выбрасывает `\Error`. Управляющие события (перезагрузка, закрытие и запланированный перезапуск OPcache) имеют приоритет над проверкой лимита и доставляются немедленно.

Rapira удерживает резерв бюджета тела запроса для каждой единицы до тех пор, пока `$exchange->getRequest()` не скопирует данные в PHP или обмен не будет освобождён, и сразу же освобождает буферы тела и multipart на стороне Rust после чтения из PHP.

Эти вызовы завершают exchange:

- `writeBody()` или `sendFile()` с `$eos = true` (по умолчанию).
- `writeTrailers()`.

Освобождение последней ссылки на открытый exchange (например, через `unset($exchange)`) завершает ответ. Если PHP не отправил заголовки, Rapira отправляет `500` с пустым телом. Если PHP уже отправил заголовки, Rapira обрывает ответ. Если ошибка или фатальное завершение оставляют приостановленные Fibers, Rapira освобождает их утекшие C-стеки при некорректном завершении запроса.

Отправка всех объявленных байтов `Content-Length` с `$eos = false` не завершает exchange; завершите его, чтобы освободить слот и бюджет тела. Закрытие соединения после полной доставки ответа не отменяет exchange, тогда как ранний разрыв соединения может его отменить.

`http.pool.request_terminate_timeout_secs` начинает отсчёт с возврата из `receive()` или `tryReceive()`. Watchdog обновляет активность воркера при завершении параллельных единиц и пробуждает заблокированные записи ответа при достижении предела. См. [Управление пулом](/ru/docs/process-model/#pool-management).

### Пример цикла событий на Fibers {#fiber-example}

Этот пример обрабатывает до `64` HTTP-запросов одновременно в одном потоке воркера. Он переиспользует фиксированный пул PHP Fibers и совмещает неблокирующее чтение по TCP к upstream-серверу через `stream_select()`.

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

const MAX_CONCURRENT = 64; // Не более 128 на один поток воркера.
const POLL_TIMEOUT_US = 1_000; // Пробуждать stream_select() раз в 1 мс для опроса tryReceive().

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

// Предварительно создайте пул Fibers, чтобы не выделять C-стек размером 2 МиБ на каждый запрос.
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
                // Клиент отключился до завершения ответа.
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
                // Сбросьте ссылку перед переходом в ожидание, чтобы Rapira сразу освободила слот.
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
            $dispatch($dispatcher->receive()); // Блокирующее ожидание с нулевым потреблением CPU при простое.
        } catch (ClosedException) {
            break;
        }
    }

    if (!$closed) {
        try {
            while ($idle !== [] && ($exchange = $dispatcher->tryReceive()) !== null) {
                $dispatch($exchange);
                $exchange = null; // Освободите ссылку в цикле, чтобы обменом владел только Fiber.
            }
        } catch (ClosedException) {
            // Прекратите приём новых запросов и дождитесь завершения активных Fibers ниже.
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
            continue; // Повторите после EINTR от сигнала перезагрузки или остановки.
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

Соблюдайте эти правила при написании параллельного цикла на Fibers:

- **Переиспользуйте пул Fibers:** создание нового `\Fiber` на каждый запрос выделяет и освобождает C-стек размером 2 МиБ. Фиксированный пул до `128` экземпляров устраняет эти накладные расходы.
- **Спите в простое и опрашивайте под нагрузкой:** вызывайте `receive()`, когда активных Fibers нет, чтобы ожидать с нулевой нагрузкой на CPU. Когда Fibers ждут сокеты, передавайте короткий таймаут в `stream_select()`, чтобы цикл опрашивал `tryReceive()`. Передавайте `null` во время дренирования или при заполнении пула. Повторяйте `stream_select()` после `EINTR`.
- **Сбрасывайте ссылки до перехода в ожидание:** присваивайте `$exchange = null` в блоке `finally` внутри Fiber и в цикле приёма. Rapira освобождает слот и временные файлы загрузок сразу после удаления последней ссылки.
- **Дождитесь активных Fibers после `ClosedException`:** после `ClosedException` прекратите вызовы `tryReceive()`. Завершите все выполняющиеся Fibers перед выходом из цикла.
- **Оставляйте CPU-ограниченные и блокирующие обработчики последовательными:** блокирующие драйверы (например, стандартный PDO) и CPU-интенсивный код не перекрываются в Fibers. Используйте для них последовательный цикл `receive()`. Масштабируйте параллелизм параметром `http.pool.workers`.

> [!TIP]
> **Использование `revolt/event-loop` или Amphp**
> Неблокирующие PHP-библиотеки на базе `revolt/event-loop` работают по той же схеме. Ждите в `receive()`, когда активных запросов нет. Опрашивайте `tryReceive()` по короткому повторяющемуся таймеру, пока запросы выполняются. Завершите активные Fibers после `ClosedException`.

## Как завершается цикл

При остановке Rapira закрывает диспетчер. После закрытия диспетчера и опустошения очереди `receive()` и `tryReceive()` выбрасывают `Rapira\Exception\ClosedException`. После `http.pool.max_requests` или перезагрузки диспетчер закрывается немедленно для текущего экземпляра приложения. Запросы в очереди ждут следующий экземпляр приложения в том же потоке. Перехватывайте `ClosedException` и выходите из цикла, чтобы входной скрипт завершился.

Непойманное исключение или фатальная ошибка перезапускают входной скрипт в том же потоке воркера. Клиент любого открытого exchange получает ошибку или неполный ответ.

<section class="faq-section">
<details class="faq-item">
<summary>Что происходит, если входной скрипт завершается до <code>ClosedException</code>?</summary>
<div class="faq-answer">

Если скрипт уже обработал хотя бы один запрос, Rapira перезапускает его в том же потоке воркера. Если он завершился до обработки какого-либо запроса, Rapira засчитывает сбой запуска и повторяет попытки с задержкой. Пока пул не обслужил ни одного запроса, достижение `http.pool.max_boot_failures` завершает процесс с кодом `70`. См. [Управление пулом](/ru/docs/process-model/#pool-management).

</div>
</details>
</section>

## Запрос

`$exchange->getRequest()` возвращает доступный только для чтения `Rapira\Http\Request` (тот же объект при повторных вызовах):

| Свойство | Тип | Значение |
| --- | --- | --- |
| `method` | `string` | Метод запроса, например `GET`. |
| `uri` | `string` | Абсолютный URI, например `http://example.com/a?b=1`. Схема всегда `http`; при отсутствии authority используется адрес сервера. |
| `target` | `string` | Необработанная цель запроса, например `/a?b=1` для запросов в форме origin. |
| `authority` | `?string` | Значение заголовка `Host` или URI authority в запросе HTTP/1.0 в абсолютной форме без `Host`; `null`, если оба отсутствуют. |
| `protocol` | `string` | `HTTP/1.1` или `HTTP/1.0`. |
| `headers` | `array<string, list<string>>` | Заголовки запроса с именами в нижнем регистре и списками значений. |
| `body` | `string` или `Multipart` | Сырая строка тела или `Rapira\Http\Multipart` для `multipart/form-data`. |
| `remote` | `InetAddress` или `UnixAddress` | Адрес клиента (`ip`/`port` или `path`). |
| `server` | `InetAddress` или `UnixAddress` | Адрес слушателя. |
| `tls` | `?Rapira\Tls` | Всегда `null` (у Rapira нет TLS-слушателя). |
| `receivedAt` | `float` | Отметка времени Unix в секундах получения запроса Rapira. |

Rapira читает сырые тела и поля multipart в память до того, как PHP получит запрос, а файлы multipart сохраняет на диск. `http.max_body_size_mb` ограничивает общий размер тела. См. [HTTP](/ru/docs/http/).

`$_SERVER` сохраняет свои стартовые значения между запросами в режиме Dispatcher. См. [`$_SERVER` до первого запроса](/ru/docs/execution-modes/#server-before-the-first-request).

## Ответ

`Rapira\Http\Exchange` использует `array<string, list<string>>` для `$headers` и `$trailers`:

| Метод | Поведение |
| --- | --- |
| `writeHead(int $status, array $headers = []): void` | Задаёт статус (`100` - `599`) и заголовки. Rapira не пересылает заголовки `1xx`, а `101` отправляет клиенту `502`. Отправляется с первой записью тела, `flush()` или `writeTrailers()`. |
| `writeBody(string $content, bool $eos = true): void` | Записывает байты тела. По умолчанию статус `200`, если вызвано без `writeHead()`. Передайте `$eos = false` для потоковой отправки следующих фрагментов. |
| `sendFile(string $path, int $offset = 0, ?int $length = null, bool $eos = true): void` | Передаёт потоком файл или диапазон байтов как данные тела. См. [Отправка файла](#send-a-file). |
| `writeTrailers(array $trailers): void` | Завершает ответ после `writeHead()` или записи тела. Rapira не передаёт HTTP-трейлеры клиенту. |
| `flush(): void` | Отправляет заголовки ответа немедленно (статус `200`, если `writeHead()` не вызывался). |
| `isFinalized(): bool` | Возвращает `true`, когда PHP завершил exchange или Rapira обнаружила отмену. |
| `isCancelled(): bool` | Возвращает `true`, когда Rapira обнаружила отмену до полной доставки. |

Задавайте `content-length` в `writeHead()`, когда общий размер известен. Запись сверх него отправляет только оставшиеся байты, завершает ответ и выбрасывает `ContentLengthExceededError`. Без `content-length` Rapira управляет фреймингом тела автоматически. См. [Передача ответа](/ru/docs/http/#response-transmission).

Для потоковой отправки ответа вызывайте `writeBody()` с `$eos = false` для каждого фрагмента. Затем вызовите `writeBody('')`, чтобы завершить ответ.

Если медленный клиент заполняет канал ответа, записи блокируют поток PHP-воркера до освобождения места или закрытия канала. Это блокирует все Fibers в данном потоке воркера.

## Загрузки файлов

Rapira разбирает тела `multipart/form-data` до передачи запроса в PHP и устанавливает `Request::$body` в `Rapira\Http\Multipart`:

| Класс | Свойства |
| --- | --- |
| `Multipart` | `fields` (список `FormField`), `files` (список `UploadedFile`). |
| `FormField` | `name`, `value`, `headers`. |
| `UploadedFile` | `name`, `clientFilename`, `clientMediaType`, `headers`, `tmpPath`, `size`. |

Внутри параметра `name` или `filename` в кавычках заголовка `content-disposition` Rapira преобразует `\\` в `\` и `\"` в `"`. Это соответствует поведению PHP в режимах Classic и Worker и оставляет другие обратные косые черты без изменений. Замыкающий символ `\` внутри значения в кавычках экранирует закрывающую кавычку, вызывая `400` или объединяя последующие параметры со значением.

Rapira записывает каждый загруженный файл в пронумерованный подкаталог каталога `rapira-spool-<pid>` внутри `http.uploads.dir` и указывает его путь в `UploadedFile::$tmpPath`. Rapira удаляет временные файлы при завершении ответа. Переместите файл через `rename()` до завершения ответа, чтобы сохранить его.

Rapira возвращает `400` для некорректных тел multipart и `413`, когда запрос превышает лимиты [`[http.uploads]`](/ru/docs/configuration/#the-http-uploads-table), без вызова PHP.

## Отправка файла {#send-a-file}

`sendFile()` читает только файлы внутри корня sendfile (по умолчанию: каталог `http.pool.entrypoint`). Относительные пути отсчитываются от рабочего каталога PHP, а `chdir()` сохраняется между exchange в одном экземпляре приложения. Rapira разрешает символические ссылки до проверки расположения внутри корня и вычисляет корень один раз на экземпляр приложения, чтобы деплои с символическими ссылками вступали в силу при перезагрузке. См. [Таблица `[http.sendfile]`](/ru/docs/configuration/#the-http-sendfile-table).

Хост открывает файл напрямую, поэтому `open_basedir` в PHP не ограничивает `sendFile()`; ограничение обеспечивает корень sendfile.

Rapira проверяет путь и открывает файл в два отдельных шага. Запись внутри корня sendfile может подменить символическую ссылку между этими шагами. Ограничьте права на запись в корень sendfile и его подкаталоги только доверенными пользователями.

В упакованном бинарнике с VFS `/app` в памяти `sendFile()` разрешает корни `/app` и относительные пути относительно рабочего каталога VFS. Он передаёт байты потоком прямо из памяти без открытия файла на диске и гонок символических ссылок. Корни VFS и хоста остаются изолированы: корни `/app` отклоняют файлы хоста, а корни хоста отклоняют файлы `/app`. См. [VFS `/app` в памяти](/ru/docs/packing/#vfs).

`sendFile()` выбрасывает `Rapira\Http\Exception\FileNotSendableException` без записи данных, если:

- Путь разрешается за пределами корня sendfile.
- Файл не существует или не является обычным файлом.
- `$offset` или `$length` выходит за конец файла.

Передача `$offset < 0`, `$length < 1` или `$path`, содержащего нулевой байт, выбрасывает `\ValueError`.

Rapira не задаёт `content-type`, `etag` или заголовки диапазонов для `sendFile()`. Установите их с помощью `writeHead()`:

```php
$exchange->writeHead(200, ['content-type' => ['application/pdf']]);
$exchange->sendFile(__DIR__ . '/files/report.pdf');
```

## Исключения

Все классы исключений `Rapira\*` реализуют `Rapira\Exception\RapiraThrowable`; обычные `\Error` и `\ValueError` его не реализуют.

| Исключение | Где выбрасывается | Причина |
| --- | --- | --- |
| `Rapira\Exception\ClosedException` | `receive()`, `tryReceive()` | Rapira закрыла диспетчер; новые запросы для этого экземпляра приложения больше не поступят. |
| `Rapira\Exception\TimeoutException` | `receive()` | Запрос не поступил до истечения таймаута (или вызван `receive(0)` при лимите `128` обменов). |
| `Rapira\Exception\NoDispatcherError` | `\Rapira\get_dispatcher()` | Пул не работает в режиме Dispatcher. |
| `Rapira\Exception\WorkDiscardedException` | Методы записи | Rapira отменила exchange до того, как PHP завершил его. |
| `Rapira\Exception\AlreadyFinalizedError` | `writeBody()`, `sendFile()`, `writeTrailers()`, `flush()` | Ответ уже завершён. |
| `Rapira\Http\Exception\HeadAlreadyWrittenError` | `writeHead()` | PHP уже задал заголовки или завершил ответ. |
| `Rapira\Http\Exception\HeadNotWrittenError` | `writeTrailers()` | Ни заголовки, ни тело ещё не записаны. |
| `Rapira\Http\Exception\ContentLengthExceededError` | `writeBody()`, `sendFile()` | Запись превышает объявленный `content-length`. |
| `Rapira\Http\Exception\FileNotSendableException` | `sendFile()` | Файл отсутствует, находится вне корня, не является обычным файлом или короче запрошенного диапазона. |
| `\Error` | `receive()` | Воркер уже удерживает `128` незавершённых обменов. |
| `\Error` | `rapira_finish_request()` | Недоступно в режиме Dispatcher; завершите exchange вместо этого. |
| `\ValueError` | Различные методы | Недопустимый аргумент: статус вне `100..599`, повторяющийся или некорректный `content-length`, недопустимый заголовок или трейлер (например, `content-type` в трейлерах) или недопустимые `$offset`/`$length`/`$path` в `sendFile()`. |

## Вывод через `echo`

В режиме Dispatcher `echo`, `print` и другой вывод PHP направляются в цель лога `php` на уровне `info` вместо отправки клиенту. Уровень логирования по умолчанию `error` скрывает их; см. [Уровни для отдельных целей](/ru/docs/logging/#per-target-overrides).

## Стабы для IDE

Добавьте [`rapira.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira.stub.php), [`rapira_http.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/plugins/http/rapira_http.stub.php) и [`rapira_exception.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira_exception.stub.php) в проект для автодополнения в IDE.

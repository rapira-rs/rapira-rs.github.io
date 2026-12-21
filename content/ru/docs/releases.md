---
title: Релизы
description: "Ключевые изменения, ломающие изменения, руководства по обновлению и примеры для релизов Rapira."
---

Откройте страницу [Скачать](/ru/download/), чтобы получить бинарники для Linux, macOS и Windows, пакеты и контрольные суммы SHA-256.

## v0.12.0 {#v0-12-0}

Rapira v0.12.0 добавляет нативное хранилище ключ-значение с драйверами в памяти и Redis/Valkey, общий асинхронный дескриптор `Rapira\Future` и подкоманду CLI `rapira php`. Релиз также добавляет потоковый вывод `flush()` в режимах Classic и Worker, сборки Linux `x86_64` и `arm64` с PGO, мультиархитектурные Docker-образы Alpine musl с аттестацией SLSA, прямую отдачу статических файлов по RFC 9110 и повышение `RLIMIT_NOFILE` при запуске.

### Хранилище ключ-значение, `Rapira\Future` и таймауты на дескриптор {#v0-12-0-kv icon="layers" badge="major"}

Настраивайте именованные хранилища в секциях `[kv.<name>]` файла `rapira.toml` со встроенными драйверами `memory` или `redis` (одиночный сервер, Cluster и Sentinel) и обращайтесь к ним из режимов Classic, Worker или Dispatcher через `\Rapira\Kv\get_client()`. Каждая операция возвращает `\Rapira\Future` (`isComplete()` и `await()`), а `KvStorage::withTimeout(?int $timeout)` ограничивает операцию с момента вызова, включая подключение, переподключение и ответ. См. [Хранилище ключ-значение](/ru/docs/kv/) и [Секция `[kv]`](/ru/docs/configuration/#kv).

### Встроенная подкоманда CLI `rapira php` {#v0-12-0-cli icon="package" badge="major"}

Запускайте автономные CLI-скрипты командой `rapira php [-c PATH] [-n] [-d KEY=VAL] <SCRIPT> [ARGS...]` в классическом режиме (`PHP_SAPI === "cli"`) со стандартными настройками INI для CLI и без классов серверных плагинов. См. [Запуск PHP CLI команд](/ru/docs/cli/#php-cli).

### Потоковый вывод при `flush()` в режимах Classic и Worker {#v0-12-0-flush icon="stream"}

Вызов `\flush()` в режиме Classic или Worker отправляет заголовки и передаёт вывод по частям с объединением записей до 64 КиБ, проверкой `Content-Length` и обработкой отключения клиента, сохраняя буферизацию без копирования для ответов без `flush()`. См. [Передача ответа](/ru/docs/http/#response-transmission) и [Потоковая передача и большие ответы](/ru/docs/classic/#large-responses).

### Сборки Linux с PGO, образы Alpine musl и аттестация SLSA {#v0-12-0-packages icon="bolt"}

Релизные бинарники для Linux `x86_64` и `arm64` (динамические и статические) и Docker-образы Debian Trixie/Distroless теперь собираются с нативной оптимизацией Profile-Guided Optimization. Мультиархитектурные образы (`amd64` и `arm64`) Alpine musl (`php8.4-alpine`, `php8.5-alpine`, `php8.6-alpine`) дополняют Debian Trixie и Distroless через Docker Bake с подписанными аттестациями происхождения SLSA v1.0 в GHCR. См. [Docker](/ru/docs/intro/installation/#docker) и [Проверка контрольных сумм](/ru/docs/intro/installation/#verifying-checksums).

### Улучшения рантайма, HTTP, статики, gRPC и OpenTelemetry {#v0-12-0-fixes icon="package"}

- **Повышение `RLIMIT_NOFILE` при запуске и логирование `EMFILE`:** повышает мягкий лимит файловых дескрипторов до `min(rlim_max, 524288)` при запуске на Unix без снижения более высоких лимитов и логирует исчерпание `EMFILE`/`ENFILE` в `accept` на уровне `error` с ограничением частоты.
- **Прямая отдача статических файлов по RFC 9110:** заменяет `tower-http::ServeDir` прямой отдачей, сильными ETag по хешу содержимого, переиспользуемыми буферами диапазонов байтов и проверкой выбранного ответа.
- **Укрепление HTTP, загрузок и gRPC:** сохраняет временные файлы spool до завершения обмена в режиме Dispatcher, пакетно разбирает multipart (`+274%` к пропускной способности), отклоняет повторяющиеся параметры multipart, поддерживает смещения multipart свыше 4 ГиБ, допускает 5-байтовый заголовок кадра gRPC внутри лимита сообщения 4 МиБ и соблюдает дедлайны вплоть до кодирования ответа.
- **Pid-файлы, Unix-сокеты, VFS и OpenTelemetry:** блокирует pid-файлы и сериализует запуск Unix-сокетов, изолирует курсоры `php://input` на каждый дескриптор, выравнивает `glob()` в VFS `/app` и убирает `php_strlcat` для совместимости с glibc 2.38+, завершает ожидающие экспорты спанов OTLP в пределах таймаута остановки и переключает TLS в `rustls` с `ring` на `aws-lc-rs`.

## v0.11.0 {#v0-11-0}

Rapira v0.11.0 добавляет нативную трассировку OpenTelemetry с экспортом спанов из PHP и позволяет каждому потоку воркера HTTP- и gRPC-диспетчера удерживать до 128 параллельных единиц с PHP Fibers. Релиз также удаляет поддержку непотокобезопасного (NTS) PHP, убирает Oniguruma (`--disable-mbregex`), переходит на C23, ограничивает память декодирования Connect JSON и ускоряет промахи кеша статических файлов.

### Ломающие изменения и обновление {#v0-11-0-breaking-changes icon="warning" badge="breaking"}

#### 1. Требуется ZTS PHP (поддержка NTS удалена) {icon="warning"}

Rapira удаляет запасные пути для NTS PHP и цели сборки NTS. При самостоятельной сборке необходимо линковать потокобезопасный (ZTS) PHP с `--enable-zts --disable-zend-signals`; заголовки NTS отклоняются на этапе сборки. См. [Сборка из исходников](/ru/docs/intro/build-from-source/) и [Установка](/ru/docs/intro/installation/).

#### 2. Удалены `mbregex` и Oniguruma {icon="warning"}

Релизные архивы Linux и macOS, флаги сборки PHP и образы Docker для PHP 8.6 собирают `mbstring` с `--disable-mbregex` и не включают Oniguruma. Замените вызовы `mb_ereg*()` и `mb_split()` на функции PCRE с модификатором `/u`, предварительно преобразовав строки не в UTF-8 в UTF-8. См. [Установка](/ru/docs/intro/installation/).

#### 3. Компилятор C23 и `libclang` 18 для сборки из исходников {icon="warning"}

C-исходники SAPI и Bindgen теперь используют `-std=gnu23`. Сборка из исходников на Linux требует GCC 14 или новее (либо Clang 18 или новее) и `libclang` 18 или новее (`LIBCLANG_PATH`, если системный пакет `libclang-dev` старше). См. [Сборка из исходников](/ru/docs/intro/build-from-source/).

---

### Нативная трассировка OpenTelemetry и экспорт спанов PHP {#v0-11-0-otel icon="layers" badge="major"}

Rapira добавляет встроенный экспорт трейсов OpenTelemetry с настройкой через `[otel]` или стандартные переменные окружения `OTEL_*` по протоколам OTLP (`http/protobuf`, `http/json` или `grpc`, с автоматическим отключением TLS для сокетов `unix:`). Сервер записывает хостовые спаны HTTP и gRPC, извлекает и заменяет входящий заголовок W3C `traceparent`, сохраняя `tracestate` и `baggage`, а также публикует счётчик `rapira_otel_spans_dropped_total` в `/metrics`.

PHP-приложения могут отправлять дочерние спаны через [`rapira/opentelemetry`](https://github.com/rapira-rs/sdk-php) или встроенный рантайм-API `Rapira\OpenTelemetry\export_span()`. В режиме Worker вызывайте `\OpenTelemetry\API\Globals::tracerProvider()` до цикла `handle_request()`, чтобы shutdown-функция SDK не останавливала экспорт после первого запроса. См. [OpenTelemetry](/ru/docs/opentelemetry/) и [Shutdown-функции](/ru/docs/worker/#shutdown-functions).

### Параллельные единицы диспетчера на PHP Fibers {#v0-11-0-dispatcher icon="bolt" badge="major"}

Каждый поток воркера HTTP- и gRPC-диспетчера может удерживать до 128 незавершённых единиц одновременно, позволяя циклам событий на PHP Fibers мультиплексировать задачи, ограниченные вводом-выводом, через `tryReceive()`. Rapira резервирует бюджет тела запроса на единицу до чтения данных из PHP, сразу освобождает буферы тела и multipart на стороне Rust после мемоизации, продлевает `max_execution_time` и активность watchdog по мере завершения параллельных единиц и очищает утекшие C-стеки Fibers при некорректном завершении запроса.

См. [Режим Dispatcher](/ru/docs/dispatcher/#concurrent-exchanges) и [gRPC](/ru/docs/grpc/#concurrent-calls).

### Лимиты Connect JSON, скорость статических файлов и исправления рантайма {#v0-11-0-fixes icon="package"}

- **Точность чисел с плавающей точкой и лимиты декодирования Connect JSON:** сохраняет 17-значные числа `double` и `FLT_MAX` через `float_roundtrip` в `serde_json` и ограничивает декодирование запросов Connect JSON до 32 МиБ на поле и глубины вложенности protobuf до 100 уровней за один потоковый проход.
- **Защита рефлексии `ErrorDetail` и безопасность потоков на Fibers:** запрещает `ReflectionClass::newInstanceWithoutConstructor()` для `ErrorDetail` и не даёт `ServerStreamingCall::respond()` возобновить генератор, уже запущенный в другом Fiber.
- **Пропускная способность при промахах кеша статических файлов:** проверяет метаданные до каноникализации пути, пропускает блокировку записи при промахах, рано отклоняет пути с завершающим слешем и кеширует канонический корень по `(dev, ino)` и TTL.
- **Стабильность VFS и рантайма:** разрешает висячие символические ссылки до проверки `open_basedir` в VFS `/app`, применяет права доступа к Unix-сокету до `listen()`, уступает задачи в очереди свободным воркерам при блокирующем приёме и досрочно прерывает запись ответа при истечении таймаута.

## v0.10.0 {#v0-10-0}

Rapira v0.10.0 переходит на однопроцессный рантайм с потоками ZTS-воркеров и добавляет серверно-потоковый gRPC и загрузку наборов дескрипторов по удалённому URL. Релиз также включает `rapira pack` с виртуальной файловой системой `/app` в памяти, встроенный middleware сжатия HTTP, PHP 8.6, статические бинарники для Linux и образы контейнеров Distroless.

### Ломающие изменения и руководство по обновлению {#v0-10-0-breaking-changes icon="warning" badge="breaking"}

#### 1. Обновите ключи сервера и пула в `rapira.toml` {icon="warning"}

Rapira отклоняет неизвестные ключи при запуске. Примените следующие переименования и удаления в `rapira.toml`:

- Переименуйте `[supervisor]` в `[server]`.
- Переименуйте `process_control_timeout_secs` в `stop_timeout_secs`.
- Переименуйте `[http.pool].processes` и `[grpc.pool].processes` в `workers`.
- Удалите `[http.pool].max_memory_mb`, `[grpc.pool].max_memory_mb` и `[http].io_threads`.
- Проверьте относительные пути слушателей `unix:` в `[http]`, `[grpc]` и `[observability]`. Теперь они разрешаются относительно каталога `rapira.toml`, а не текущего рабочего каталога.

До (v0.9):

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

После (v0.10):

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

Все поддерживаемые ключи описаны на странице [Конфигурация](/ru/docs/configuration/).

#### 2. Переведите собственные сборки PHP на ZTS и проверьте версии OPcache {icon="warning"}

Один процесс сервера теперь запускает PHP-воркеры как [потоки](/ru/docs/process-model/). Релизные бинарники, пакеты и образы контейнеров поставляются с потокобезопасным (ZTS) PHP.

- При сборке из исходников на Linux и macOS сконфигурируйте PHP с флагами `--enable-zts --disable-zend-signals --enable-embed=shared`. См. [Сборка из исходников](/ru/docs/intro/build-from-source/).
- Собственная сборка `libphp` с NTS на Linux или macOS по-прежнему запускается, но разрешает только один пул и ограничивает `workers` значением `1`.

> [!WARNING]
> **Требование к версии PHP для OPcache с несколькими воркерами**
>
> Работа более одного воркера суммарно во всех пулах при включённом OPcache требует PHP **8.4.29**, **8.5.14**, **8.6.1** или новее. На более старых патч-релизах задайте общее число воркеров равным `1` или установите `opcache.enable = 0`.

#### 3. Обновите Dockerfile для полных образов ZTS и удаления `redis` {icon="warning"}

Теги `ghcr.io/rapira-rs/rapira` (`php8.4`, `php8.5`, `php8.6`) теперь являются полными образами Debian Trixie ZTS вместо заготовки `scratch` для `COPY --from`. Они строятся на [официальных образах PHP](https://hub.docker.com/_/php) (`php:8.4-zts-trixie`, `php:8.5-zts-trixie` и `php:8.6-cli-trixie`). В Rapira также удалено расширение PHP `redis`, потому что `redis` небезопасно при работе с ZTS PHP.

Замените слои с `COPY --from` на `FROM ghcr.io/rapira-rs/rapira:php8.6` или `FROM ghcr.io/rapira-rs/rapira:php8.6-distroless`:

```dockerfile
FROM ghcr.io/rapira-rs/rapira:php8.6
WORKDIR /app
COPY . /app
CMD ["rapira", "serve", "/app/rapira.toml"]
```

> [!WARNING]
> Замените расширение `redis` на клиент на чистом PHP, например Predis, или соберите расширение, совместимое с ZTS. См. [Docker](/ru/docs/intro/installation/#docker) и [Distroless](/ru/docs/intro/installation/#distroless).

#### 4. Удалите убранные метрики Prometheus {icon="warning"}

Поскольку воркеры работают как потоки в одном процессе, Rapira удалила следующие семейства попроцессных метрик из `/metrics`:

- `rapira_worker_exits_total`
- `rapira_worker_rss_bytes`
- `rapira_worker_pss_bytes`

Удалите эти ряды из дашбордов Prometheus и правил оповещений. Отслеживайте память процесса через метрики контейнера или хоста. См. [Метрики и проверки состояния](/ru/docs/observability/).

#### 5. Не сохраняйте `$call->getResponseMetadata()` после завершения вызова {icon="warning"}

В плагине gRPC `$call->getResponseMetadata()` возвращает сам объект вызова (`UnaryCall` или `ServerStreamingCall`). Не сохраняйте это возвращаемое значение в свойстве или статической переменной между итерациями.

```php
$call->getResponseMetadata()->addHeader('x-server', 'rapira');
$call->respond($payload);
```

См. [Метаданные](/ru/docs/grpc/#metadata).

#### 6. Проверяйте заголовки `Content-Length` в режиме HTTP Dispatcher {icon="warning"}

`Exchange::writeHead()` выбрасывает `\ValueError`, если `content-length` повторяется или не является неотрицательным целым числом. Удалите дублирующиеся записи `Content-Length` до вызова `writeHead()`. См. [Режим Dispatcher](/ru/docs/dispatcher/).

---

### Серверно-потоковый gRPC и удалённые наборы дескрипторов {#v0-10-0-grpc icon="stream" badge="major"}

Rapira обслуживает серверно-потоковые RPC по gRPC, бинарному gRPC-Web и потоковому Connect. `GrpcDispatcher::receive()` возвращает либо `UnaryCall`, либо `ServerStreamingCall`.

Определите серверно-потоковый метод в `proto/echo.proto` и соберите набор дескрипторов:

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

Обрабатывайте унарные и серверно-потоковые вызовы в `grpc.php`, передавая `\Generator` в `ServerStreamingCall::respond()`:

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

Вы можете загружать `[grpc].descriptor_set` по URL `http://` или `https://` при запуске. Интерцептор `auth` проверяет Bearer-токены со сравнением SHA-256 за постоянное время:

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

Проверьте потоковый эндпоинт с помощью `grpcurl`:

```sh
grpcurl -plaintext -H 'authorization: Bearer ci.deploy-token' -d '{"text":"hello"}' 127.0.0.1:50051 example.v1.Echo/Watch
```

См. [Серверно-потоковые вызовы](/ru/docs/grpc/#server-streaming), [Загрузка набора дескрипторов по URL](/ru/docs/grpc/#descriptor-set-url) и [Аутентификация](/ru/docs/grpc/#authentication).

### Упаковка приложений с `rapira pack` и VFS `/app` {#v0-10-0-pack icon="package" badge="major"}

`rapira pack` встраивает ваше PHP-приложение, `rapira.toml` и необязательный `php.ini` в 64-битный исполняемый файл `rapira` формата Linux ELF или macOS Mach-O.

Упакуйте каталог приложения и запустите полученный бинарник прямо из памяти:

```bash
rapira pack . -o dist/my-app --php-ini php.ini
./dist/my-app
```

Используйте [статический бинарник для Linux](/ru/docs/intro/installation/#static-linux) с `--base`, чтобы создать один самодостаточный исполняемый файл со встроенным PHP и вашим приложением:

```bash
rapira pack . -o dist/my-app --base ./rapira-v0.10.0-php8.6-linux-x86_64-static/bin/rapira
./dist/my-app
```

> [!NOTE]
> **VFS `/app` в памяти требует PHP 8.5 или новее**
>
> На PHP 8.5 и PHP 8.6 упакованный исполняемый файл монтирует файлы только для чтения в памяти по пути `/app` без извлечения файлов. Он поддерживает потоки PHP, `stat`, `glob`, `SplFileInfo`, `SplFileObject`, `opcache.preload`, `open_basedir`, статические файлы и `Exchange::sendFile()`.

На PHP 8.4 или когда приложению нужны файлы на диске, распакуйте бандл один раз с помощью `--extract-dir` или `RAPIRA_EXTRACT_DIR`:

```bash
./dist/my-app --extract-dir /var/cache/my-app
```

См. [Упаковка приложения](/ru/docs/packing/), [VFS `/app` в памяти](/ru/docs/packing/#vfs) и [Распаковка на диск](/ru/docs/packing/#extract-dir).

### Однопроцессный рантайм ZTS и управление пулами {#v0-10-0-runtime icon="layers" badge="major"}

v0.10 добавляет [переменные окружения пула](/ru/docs/configuration/#http-pool-env), измерение процессорного времени выполнения, задержку повтора при сбоях запуска, [инспекцию живых объектов](/ru/docs/worker/#object-inspection) и скоординированные перезагрузки OPcache.

Настройте переменные окружения пула, учёт процессорного времени и лимиты сбоев запуска в `rapira.toml`:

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

Инспектируйте живые объекты PHP в режиме Worker или Dispatcher без добавления сильных ссылок:

```php
$counts = \Rapira\count_objects();
\Rapira\log('live objects', \Rapira\LogLevel::Info, [
    'orders' => $counts[App\Order::class] ?? 0,
]);

$instances = \Rapira\get_objects([App\Order::class]);
foreach ($instances as $order => $_) {
    // Инспектируйте каждый удерживаемый объект через слабую ссылку.
}
```

На Linux и macOS переключите символическую ссылку релиза при деплое и перезагрузите каждый пул со скоординированным сбросом OPcache:

```bash
ln -sfn /srv/releases/2026-12-03 /srv/current
kill -HUP "$(cat /run/rapira.pid)"
```

См. [Модель процессов](/ru/docs/process-model/), [Таблица `[http.pool]`](/ru/docs/configuration/#http-pool) и [Коды завершения](/ru/docs/cli/#exit-codes).

### Middleware сжатия HTTP и производительность ввода-вывода {#v0-10-0-http icon="bolt"}

HTTP-соединения работают на выделенных однопоточных шардах ввода-вывода `LocalSet` с потоковым разбором multipart и передачей сырых фрагментов тела без лишнего копирования.

Включите встроенное сжатие ответов `zstd` и `gzip` с помощью `"compress"` в `http.middleware`:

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
> Укажите `"compress"` перед `"static"` в `http.middleware`, чтобы сжимать и статические файлы, и ответы PHP.

Проверьте сжатие с помощью `curl`:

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

Статический middleware разделяет кеш файлов в процессе сервера и определяет атомарные переименования по идентификатору файла. Он также ограничивает символические ссылки пределами настроенного статического корня как на диске, так и в VFS `/app`.

См. [Таблица `[http.compress]`](/ru/docs/configuration/#http-compress), [Запросы и ответы HTTP](/ru/docs/http/) и [Статические файлы](/ru/docs/static-files/).

### Статические бинарники для Linux, образы Distroless и PHP 8.6 {#v0-10-0-distribution icon="download"}

v0.10 добавляет сборки с PHP 8.6 и статические однофайловые архивы для Linux (`-static.tar.gz` для PHP 8.5 и 8.6). Также поставляются образы контейнеров Distroless без прав root на `gcr.io/distroless/cc-debian13:nonroot`. Образы контейнеров пересобираются автоматически при обновлении базовых образов PHP или Distroless.

Скачайте и проверьте статический бинарник для Linux:

```bash
curl -LO https://github.com/rapira-rs/rapira/releases/download/v0.10.0/rapira-v0.10.0-php8.6-linux-x86_64-static.tar.gz
curl -LO https://github.com/rapira-rs/rapira/releases/download/v0.10.0/rapira-v0.10.0-SHA256SUMS.txt
sha256sum -c --ignore-missing rapira-v0.10.0-SHA256SUMS.txt
tar xzf rapira-v0.10.0-php8.6-linux-x86_64-static.tar.gz
./rapira-v0.10.0-php8.6-linux-x86_64-static/bin/rapira --version
```

Запустите приложение в контейнере Distroless только для чтения:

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

См. [Статические бинарники для Linux](/ru/docs/intro/installation/#static-linux), [Distroless](/ru/docs/intro/installation/#distroless) и [Скачать](/ru/download/).

## Предыдущие релизы {#earlier-releases}

- **[v0.9.2](https://github.com/rapira-rs/rapira/releases/tag/v0.9.2)** (2026-11-01): перезапуск приложений при достижении `max_requests` и при перезагрузке, `HttpDispatcherInfo::serverName()` и `serverPort()`, исправления корректного завершения HTTP/gRPC и расширение Sodium. Читайте [пост о Rapira 0.9.2](/ru/blog/rapira-0-9-2/).
- **[v0.9.1](https://github.com/rapira-rs/rapira/releases/tag/v0.9.1)** (2026-10-07): исправлены падения `isCancelled()` и `isFinalized()` в релизных сборках x86-64 и обработка заголовков `Transfer-Encoding` и `Connection` в HTTP/1.1.
- **[v0.9.0](https://github.com/rapira-rs/rapira/releases/tag/v0.9.0)** (2026-10-05): независимые пулы воркеров HTTP и gRPC, унарный плагин gRPC/gRPC-Web/Connect с аутентификацией по Bearer-токенам, `/metrics` Prometheus, пробы `/livez` и `/readyz` и встроенные расширения PHP.
- **[v0.8.1](https://github.com/rapira-rs/rapira/releases/tag/v0.8.1)** (2026-09-05): улучшено распределение HTTP-соединений между воркерами на Linux.
- **[v0.8.0](https://github.com/rapira-rs/rapira/releases/tag/v0.8.0)** (2026-09-02): HTTP/1.1-сервер на Hyper и Tower, API времени выполнения `\Rapira\Mode` и отдача статических файлов с кешем в памяти.

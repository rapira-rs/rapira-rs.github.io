---
title: Логирование
description: Уровни логов Rapira, переопределения по целям, диагностика PHP, записи приложения, форматы и RUST_LOG.
---

Rapira пишет все записи лога в stderr: события сервера, статус пулов, события HTTP и gRPC, диагностику PHP и сообщения приложения. PHP направляет свою диагностику в этот лог, когда `error_log` в `php.ini` пуст (по умолчанию).

Уровень по умолчанию - `error`. Измените `[log]` в `rapira.toml` или задайте `RUST_LOG` для настройки подробности.

## Уровни и формат

Настройте логирование в stderr в секции `[log]` файла `rapira.toml`:

```toml
[log]
level = "error"   # error, warn, info, debug или trace. По умолчанию: error.
format = "plain"  # plain или json. По умолчанию: plain.
```

`level` задаёт минимальную подробность для всех целей (`error` - самый тихий; `trace` логирует всё). `format` выбирает читаемые строки в терминале или один JSON-объект на строку. См. [Конфигурация](/ru/docs/configuration/).

## Уровни для отдельных целей {#per-target-overrides}

`[log.targets]` переопределяет `level` для конкретных целей:

```toml
[log]
level = "error"

[log.targets]
php = "debug"
http = "warn"
```

Ключи сопоставляются **по префиксу**, поэтому `h2` также совпадает с `h2::codec` и `h2::proto`.

| Цель | Охват |
| --- | --- |
| `rapira` | Запуск сервера, статус пулов по `SIGUSR1`, жизненный цикл воркеров, таймауты watchdog, ошибки `Future` без `await()`, остановка |
| `http` | Слушатели HTTP, обработка заголовков, статические файлы, остановка |
| `grpc` | Слушатели gRPC, сбои транспорта, остановка |
| `net` | Циклы приёма и ошибки приёма слушателей (`EMFILE` и `ENFILE` на уровне `error`, не чаще одного раза в 5 секунд при сохранении ошибки; прочие временные ошибки на уровне `warn`) |
| `observability` | [Слушатель метрик и проб](/ru/docs/observability/): слушатель, завершение соединений, сбои |
| `otel` | [OpenTelemetry](/ru/docs/opentelemetry/#monitoring): предупреждения о некорректных ID спанов PHP и предупреждения сброса при остановке |
| `kv` | [Хранилище ключ-значение](/ru/docs/kv/#logging-and-shutdown): запуск хранилищ, предупреждения обновления Sentinel и предупреждения при остановке |
| `php` | Вывод и диагностика из PHP |
| `app` | Записи приложения через `\Rapira\log()` |

Rapira не ведёт по-запросный журнал доступа. Зависимости записывают логи под путями своих модулей Rust с теми же правилами префиксов.

## Диагностика PHP

Rapira сопоставляет диагностику PHP с целью `php`:

| Диагностика | Уровень |
| --- | --- |
| Фатальные ошибки: `E_ERROR`, `E_PARSE`, `E_CORE_ERROR`, `E_COMPILE_ERROR`, `E_USER_ERROR`, `E_RECOVERABLE_ERROR` | `error` |
| Предупреждения: `E_WARNING`, `E_CORE_WARNING`, `E_COMPILE_WARNING`, `E_USER_WARNING` | `warn` |
| Уведомления: `E_NOTICE`, `E_USER_NOTICE` | `info` |
| Устаревания: `E_DEPRECATED`, `E_USER_DEPRECATED` | `debug` |

Устаревания используют уровень `debug`, чтобы предупреждения из сторонних пакетов не скрывали ошибки и предупреждения.

Когда [`error_reporting`](https://www.php.net/manual/en/function.error-reporting.php) маскирует диагностику, Rapira понижает её уровень до `trace`:

```php
<?php
error_reporting(E_ALL & ~E_DEPRECATED & ~E_USER_DEPRECATED);
```

Задайте `level = "trace"`, чтобы записывать маскированную диагностику. Если PHP не логирует диагностику, режим Worker записывает последнюю из них после инициализации, после каждого запроса и при выходе. Режим Dispatcher проверяет только при выходе входного скрипта, а режим Classic не логирует маскированную диагностику.

Фатальные ошибки сохраняют уровень `error` даже при `error_reporting(0)`. `E_CORE_ERROR` и `E_CORE_WARNING` игнорируют маски скрипта, так как PHP порождает их до запуска скриптов.

> [!NOTE]
> Rapira по умолчанию задаёт `display_errors = 0` и `log_errors = 1`, чтобы PHP отправлял диагностику в лог вместо ответов HTTP. Настройка в `php.ini` переопределяет оба значения по умолчанию.

Вывод PHP вне HTTP-ответа (например `echo` во время инициализации Worker или любой `echo` в [режиме Dispatcher](/ru/docs/dispatcher/)) записывается в `php` на уровне `info`. Задайте `php = "info"` в `[log.targets]`, чтобы видеть его.

## Логирование из приложения

`\Rapira\log()` пишет в цель `app` во всех режимах выполнения, принимая сообщение, необязательный `\Rapira\LogLevel` (по умолчанию `Info`) и необязательный массив контекста:

```php
<?php

\Rapira\log('order placed');
\Rapira\log('payment declined', \Rapira\LogLevel::Warning);
\Rapira\log('cache miss', \Rapira\LogLevel::Debug, ['key' => 'user:42', 'ttl' => 300]);
```

| Вариант `LogLevel` | Уровень записи |
| --- | --- |
| `Error` | `error` |
| `Warning` | `warn` |
| `Info` | `info` |
| `Debug` | `debug` |
| `Trace` | `trace` |

Поскольку уровень по умолчанию равен `error`, задайте `app = "info"` в `[log.targets]`, чтобы записывать вызовы `Info`.

Rapira кодирует массив контекста как текст JSON в поле `context`. В JSON-выводе лога `fields.context` является JSON-строкой, поэтому при необходимости разбирайте её в сборщике логов:

```php
<?php

\Rapira\log('checkout failed', \Rapira\LogLevel::Error, [
    'order' => 41,
    'totals' => ['net' => 1250, 'tax' => 250],
]);
```

Поскольку `json_encode()` превращает `Throwable` в `{}`, Rapira автоматически раскрывает значения `Throwable` верхнего уровня. Раскрытые объекты содержат класс, сообщение, код, файл, строку и до четырёх исключений `previous` без трассировки стека. Вложенные значения `Throwable` по-прежнему кодируются как `{}`:

```php
<?php

try {
    $gateway->charge($order);
} catch (\Throwable $e) {
    \Rapira\log('charge failed', \Rapira\LogLevel::Error, ['exception' => $e]);
}
```

`\Rapira\log()` никогда не выбрасывает исключений. Если `jsonSerialize()` выбрасывает исключение на каком-либо значении, Rapira записывает `null` для этого ключа и сохраняет остальные.

## Форматы

Перенаправляйте stderr в файл или позвольте вашему менеджеру служб собирать его. См. [Запуск в продакшене](/ru/docs/deployment/).

**`plain`** выводит читаемые строки с отметкой времени, уровнем, целью и сообщением:

```text
2026-07-30T09:12:34.567890Z ERROR php: …
```

Цвета появляются только когда stderr является терминалом. Задайте [`NO_COLOR`](https://no-color.org/) в любое непустое значение, чтобы отключить цвета.

**`json`** выводит один бесцветный JSON-объект на строку с микросекундным UTC-временем RFC 3339 в `timestamp`, `level`, `target` и `fields`:

```text
{"timestamp":…,"level":"ERROR","fields":{"message":…},"target":…}
```

Rapira экранирует переводы строк в сообщениях (например в трассировках стека PHP), чтобы каждая запись оставалась в одной строке.

## `RUST_LOG`

Задайте `RUST_LOG`, чтобы переопределить фильтр логов без редактирования `rapira.toml`:

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
RUST_LOG=info rapira serve rapira.toml
RUST_LOG=error,rapira=debug,php=info rapira serve rapira.toml
RUST_LOG=warn,rapira=trace,http=debug rapira serve rapira.toml
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
$env:RUST_LOG = "info"
rapira serve rapira.toml

$env:RUST_LOG = "error,rapira=debug,php=info"
rapira serve rapira.toml

Remove-Item Env:RUST_LOG
```
{{< /code-tab >}}
{{< /code-group >}}

Цели, пропущенные в `RUST_LOG`, ничего не выводят. Например, `RUST_LOG=php=info` скрывает ошибки `rapira` и `http`; добавьте общий резервный уровень вроде `error,php=info`, чтобы сохранить другие цели.

> [!WARNING]
> Непустое значение `RUST_LOG` полностью **заменяет** и `level`, и `[log.targets]` (не меняя `format`). Сбросьте `RUST_LOG` или задайте его пустым, чтобы вернуть фильтры из `rapira.toml`.

<section class="faq-section">
<details class="faq-item">
<summary>Как Rapira сериализует большие или не-UTF-8 контексты логов?</summary>
<div class="faq-answer">

Rapira нормализует приватную копию массива контекста без изменения данных вызывающего кода, затем кодирует её с флагом `JSON_PARTIAL_OUTPUT_ON_ERROR`. Ресурсы, некорректные строки UTF-8, `NAN`, `INF`, `-INF`, чистые перечисления (pure enums), циклы и значения с превышенной вложенностью становятся `null`. Остальные ключи остаются нетронутыми. Rapira не усекает массивы или строки, поэтому логируйте идентификаторы вместо крупных объектов.

</div>
</details>
</section>

---
title: Laravel
description: Запуск Laravel в режимах Classic, Worker и Dispatcher с мостом rapira/laravel поверх Laravel Octane.
---

Пакет [`rapira/laravel`](https://github.com/rapira-rs/laravel) интегрирует Laravel с Rapira. Один входной скрипт обслуживает все три [режима выполнения](/ru/docs/execution-modes/), выбираемые через `http.pool.mode`, без изменения кода приложения.

В режимах Worker и Dispatcher приложение инициализируется один раз и остаётся в памяти, пока воркер [Laravel Octane](https://laravel.com/docs/octane) сбрасывает состояние запроса между запросами. Octane устанавливается как зависимость; не запускайте `octane:start`, так как Rapira заменяет сервер Octane.

## Требования

- PHP 8.4 или новее.
- Laravel 11, 12 или 13.
- Rapira 0.9 или новее. См. [Установка](/ru/docs/intro/installation/).

Для обслуживания HTTP не требуется бинарник `php` на хосте. Запускайте `artisan` командой `rapira php artisan`, доступной в Rapira v0.12.0 и новее. Запускайте Composer в стандартном образе Docker или с помощью бинарника `php` на хосте. См. [Запуск команд PHP CLI](/ru/docs/cli/#php-cli).

Новому приложению `laravel/laravel` требуется `pdo_sqlite` (включён во все релизы Rapira). Если вы [собираете из исходников](/ru/docs/intro/build-from-source/), включите расширения, необходимые вашим драйверам.

## Установка

Установите мост и опубликуйте `worker.php` и `rapira.toml`:

```sh
composer require rapira/laravel
php artisan vendor:publish --tag=rapira
```

`worker.php` обслуживает все три режима:

```php
<?php

declare(strict_types=1);

use Rapira\Laravel\Runner;

require __DIR__ . '/vendor/autoload.php';

(new Runner(__DIR__))->run();
```

Передайте корень приложения (каталог, содержащий `bootstrap/app.php`) в `Runner`. Начальный `rapira.toml` настраивает режим Dispatcher:

```toml
[http]
listen = "127.0.0.1:8000"
middleware = ["static"]

[http.static]
root = "public"

[http.pool]
entrypoint = "worker.php"
# "dispatcher", "worker" или "classic": один и тот же worker.php обслуживает все три.
mode = "dispatcher"
```

Запустите сервер:

```sh
rapira serve rapira.toml
```

Сервер слушает `http://127.0.0.1:8000/`. Нажмите `Ctrl-C`, чтобы остановить его. Относительные пути `entrypoint` разрешаются относительно каталога, содержащего `rapira.toml`; см. [Конфигурация](/ru/docs/configuration/).

## Режимы выполнения

Меняйте `http.pool.mode` без редактирования `worker.php`:

| Режим | Время жизни приложения | Источник запроса |
| --- | --- | --- |
| `classic` | Один запрос | Суперглобальные переменные, заполненные Rapira |
| `worker` | Цикл приложения в потоке воркера | Суперглобальные переменные, заполненные Rapira |
| `dispatcher` | Цикл приложения в потоке воркера | Объекты `Rapira\Http\Exchange` |

- **Режим Classic** повторяет `public/index.php` (загружает `bootstrap/app.php`, обрабатывает запрос, отправляет ответ, вызывает `terminate()`, учитывает `storage/framework/maintenance.php`) и сбрасывает состояние после каждого запроса. См. [Режим Classic](/ru/docs/classic/).
- **Режим Worker** сохраняет один экземпляр приложения на поток воркера, захватывает суперглобальные переменные через `Request::capture()` и записывает ответы через `header()` и буферы вывода. См. [Режим Worker](/ru/docs/worker/).
- **Режим Dispatcher** (по умолчанию) получает объекты `Rapira\Http\Exchange` от HTTP-[диспетчера](/ru/docs/dispatcher/), строит `Illuminate\Http\Request` и пишет напрямую в exchange.

Мост Laravel обрабатывает один запрос за раз в каждом потоке воркера, а Octane сбрасывает состояние приложения после каждого запроса.

### Суперглобальные переменные в режиме Dispatcher

В режиме Dispatcher ни Rapira, ни мост не заполняют `$_GET`, `$_POST`, `$_COOKIE`, `$_FILES` или по-запросные ключи `$_SERVER`. Стандартные API Laravel `Request`, `Response`, сессий и cookie работают без суперглобальных переменных.

Переключитесь на режим Worker, если ваше приложение или пакет читает суперглобальные переменные напрямую, отправляет заголовки через `header()`/`setcookie()` или вызывает встроенный `session_start()`.

Мост устанавливает `SCRIPT_NAME` в `/index.php` и `DOCUMENT_ROOT` в `public/`. Он сопоставляет заголовки с ключами `HTTP_*` на `Request`, как если бы запрос обрабатывал `public/index.php`.

## Состояние между запросами

В режимах Worker и Dispatcher Octane инициализирует приложение один раз на экземпляр приложения и клонирует его в по-запросную песочницу. Затем Octane запускает слушатели `warm` и `flush` для сброса состояния запроса. Опубликуйте `config/octane.php`, чтобы настроить слушатели:

```sh
php artisan vendor:publish --tag=octane-config
```

Специфичные для сервера ключи в `config/octane.php` не применяются; настраивайте Rapira в `rapira.toml`.

Octane не сбрасывает статические свойства, глобальные переменные и синглтоны, хранящие ссылки на запрос или контейнер. См. [Dependency injection and Octane](https://laravel.com/docs/octane#dependency-injection-and-octane) и [Интеграция с фреймворками](/ru/docs/frameworks/). `Octane::concurrently()` выполняется последовательно на Rapira, а хранилище кеша Swoole и `Octane::table()` недоступны.

## Маршрутизация и URL

Rapira направляет каждый нестатический запрос в `worker.php`. Генерируемые URL являются абсолютными и никогда не содержат `worker.php` или `index.php`.

Начальный `rapira.toml` отдаёт `public/` через [middleware статических файлов](/ru/docs/static-files/); вместо этого ресурсы могут отдавать CDN или обратный прокси. Маршрут `/up` Laravel возвращает `200`, либо используйте пробы `/livez` и `/readyz` Rapira (см. [Метрики и проверки состояния](/ru/docs/observability/)).

Поскольку Rapira принимает только незашифрованный HTTP, Laravel видит `http`, даже когда присутствует `X-Forwarded-Proto`. Настройте [доверенные прокси](https://laravel.com/docs/requests#configuring-trusted-proxies) Laravel за [TLS-прокси](/ru/docs/deployment/).

## Сессии, CSRF и формы

Сессии и CSRF-токены Laravel работают через настроенный драйвер сессий без дополнительных настроек Rapira. Данные форм с вложенными полями и загрузки файлов работают во всех трёх режимах. В режиме Dispatcher мост разбирает тела форм для `POST`, `PUT`, `PATCH` и `DELETE`.

`http.max_body_size_mb` ограничивает общий размер тела запроса до запуска PHP (по умолчанию `8` МиБ; более крупные тела получают `413`). В режиме Dispatcher также скорректируйте лимиты [`[http.uploads]`](/ru/docs/configuration/#the-http-uploads-table), такие как `max_file_size_mb` (по умолчанию `2` МиБ). В режимах Classic и Worker увеличьте `post_max_size` и `upload_max_filesize` в `php.ini`. См. [Тела запросов](/ru/docs/http/#request-bodies).

## Ответы

Мост поддерживает буферизованные ответы, потоковые ответы (`response()->stream()`) и файловые ответы (`response()->download()` / `response()->file()`, отправляемые через `Exchange::sendFile()` в режиме Dispatcher с откатом на PHP). Пошаговая потоковая передача чанков через `ob_flush()`/`flush()` требует режима Dispatcher; режимы Classic и Worker буферизуют весь ответ до возврата обработчика или вызова `rapira_finish_request()`. Вывод `echo` в контроллере печатается перед телами буферизованных и потоковых ответов.

В режимах Classic и Worker мост вызывает [`rapira_finish_request()`](/ru/docs/http/#finishing-the-response-early) после отправки ответа. Затем выполняются terminable middleware и очистка Octane после того, как клиент получил тело.

## Ошибки

Исключения в маршрутах возвращают ответ `500` Laravel и оставляют воркер работать. Если исключение выходит за пределы ядра HTTP (например из обратного вызова потокового ответа), Octane сообщает о нём и возвращает текстовый ответ `500` (с деталями только при `app.debug`, равном `true`). Затем Octane выходит из цикла воркера, чтобы Rapira чисто перезапустила приложение в том же потоке.

## Продакшен

Прогрейте кеши Laravel до запуска Rapira:

```sh
rapira php artisan config:cache
rapira php artisan route:cache
```

Настройте число воркеров и перезапуск приложения в `rapira.toml`:

```toml
[http.pool]
entrypoint = "worker.php"
mode = "dispatcher"
workers = 4
max_requests = 500
```

`max_requests` перезапускает каждый экземпляр приложения после случайного числа запросов (вплоть до `1.5 × max_requests`) для ограничения роста памяти. См. [Модель процессов](/ru/docs/process-model/).

После деплоя отправьте `SIGUSR2` для перезагрузки приложений и сброса OPcache. Правила перезапуска для `opcache.file_cache`, `opcache.restrict_api` и `opcache.preload` см. в разделе [Деплой без простоя](/ru/docs/deployment/#zero-downtime-deploys).

В [контейнере Distroless](/ru/docs/intro/installation/#distroless) только для чтения установите `LOG_CHANNEL=stderr` перед запуском `rapira php artisan config:cache`. Также выполните `rapira php artisan view:cache`. Используйте внешние драйверы сессий, кеша и очередей (или доступную для записи внешнюю БД) вместо SQLite. Смонтируйте `/tmp` доступным для записи при запуске.

Проверка состояния `/up` в Laravel компилирует некешированный Blade-шаблон пакета через `tempnam()`, что требует доступной для записи точки монтирования `/app/storage/framework/views`. Поскольку пустой `tmpfs` скрывает шаблоны, скомпилированные при сборке, используйте пробы `/livez` и `/readyz` Rapira или маршрут проверки без Blade, чтобы оставить представления только для чтения. Если вы используете файловые драйверы сессий или кеша, смонтируйте `/app/storage` доступным для записи.

## Разработка

В режимах Worker и Dispatcher перезапускайте Rapira после изменений кода PHP. Для автоматической перезагрузки во время разработки задайте `mode = "classic"` в `[http.pool]`, сохранив `entrypoint = "worker.php"`.

<section class="faq-section">
<details class="faq-item">
<summary>Можно ли запускать Laravel в режиме Classic без моста?</summary>
<div class="faq-answer">

Да. Задайте `entrypoint = "public/index.php"` и `mode = "classic"` в `[http.pool]`, чтобы запускать стандартный входной скрипт Laravel без `rapira/laravel`. Режимы Worker и Dispatcher требуют мост.

</div>
</details>
</section>

---
title: Symfony
description: Запуск Symfony в режиме Worker со скриптом воркера, сбросом сервисов между запросами и значениями .env в контейнере.
---

Symfony работает в режиме Worker без изменения кода приложения. Скрипт `worker.php` заменяет `public/index.php`, инициализирует ядро один раз на поток-воркер и вызывает `handle()` для каждого запроса.

## Поведение в режиме Worker

Скрипт воркера инициализирует ядро один раз вне цикла. Автозагрузчик, контейнер, маршрутизатор, диспетчер событий и соединения остаются в памяти до перезапуска воркера. См. [Режим Worker](/ru/docs/worker/) и [Режимы выполнения](/ru/docs/execution-modes/).

Для каждого запроса обработчик строит `Request` из суперглобальных переменных, вызывает `handle()`, `send()` и `terminate()` и запускает `services_resetter` для сброса сервисов с состоянием. Встроенные сессии PHP изолируют клиентов между запросами. Каждый поток-воркер запускает одно ядро без совместного использования объектов PHP между потоками. См. [Модель процессов](/ru/docs/process-model/).

## Предварительные требования

Установите [Rapira](/ru/docs/intro/installation/) и поместите `worker.php` рядом с `composer.json`. Для обслуживания HTTP не требуется бинарник `php` на хосте. Запускайте `bin/console` командой `rapira php bin/console`, доступной в Rapira v0.12.0 и новее. Запускайте Composer в стандартном образе Docker или с помощью бинарника `php` на хосте. См. [Запуск команд PHP CLI](/ru/docs/cli/#php-cli).

Symfony требует нативные расширения `ctype` и `iconv` (включены во все релизы Rapira). Включите оба в PHP CLI на хосте и при [сборке из исходников](/ru/docs/intro/build-from-source/).

Воркер использует `symfony/dotenv` для чтения `.env` без `symfony/runtime`. Оставьте `symfony/runtime` для `bin/console` и `public/index.php`, либо удалите вызов Dotenv, если среда развёртывания передаёт все переменные.

## Скрипт воркера

Сохраните `worker.php` в корне проекта (работает и для Symfony 7, и для Symfony 8):

```php
<?php

declare(strict_types=1);

use App\Kernel;
use Symfony\Component\Dotenv\Dotenv;
use Symfony\Component\HttpFoundation\Request;

require __DIR__ . '/vendor/autoload.php';

// public/index.php делегирует это symfony/runtime; воркер запускает один раз при загрузке.
(new Dotenv())->bootEnv(__DIR__ . '/.env');

$kernel = new Kernel($_SERVER['APP_ENV'], (bool) $_SERVER['APP_DEBUG']);
$kernel->boot();
$container = $kernel->getContainer();

$handler = static function () use ($kernel, $container): void {
    $request = Request::createFromGlobals();

    try {
        $response = $kernel->handle($request);
        $response->send();
        $kernel->terminate($request, $response);
    } finally {
        // Сбрасывает каждый сервис с тегом kernel.reset, даже если send() или terminate() выбросили исключение.
        if ($container->has('services_resetter')) {
            $container->get('services_resetter')->reset();
        }
    }
};

while (\Rapira\handle_request($handler)) {
    gc_collect_cycles();
}
```

Ключевые части этого воркера:

- **`(new Dotenv())->bootEnv(...)`:** загружает `.env` один раз перед инициализацией ядра. Rapira сохраняет значения `$_ENV` между запросами.
- **Одно ядро на экземпляр приложения:** `new Kernel(...)`, `boot()` и `getContainer()` выполняются один раз до цикла и читают `$_SERVER['APP_ENV']`.
- **`$container->has('services_resetter')`:** использует публичный ID сервиса вместо имени класса, привязанного к версии. Один и тот же скрипт работает на Symfony 7 и 8 без ошибок при отсутствии сервиса.
- **Цикл запросов:** `\Rapira\handle_request()` запускает `$handler` для каждого запроса и возвращает `false` при остановке или перезапуске. См. [Режим Worker](/ru/docs/worker/).

При отладке утечки вы можете проверить `$container->reset()` (очищает созданные сервисы) или `$kernel->reboot(null)` (пересобирает контейнер; затем получите новый контейнер через `$kernel->getContainer()`). Не используйте ни один из них на каждом запросе в продакшене.

## `$_ENV` и окружение процесса

Rapira сохраняет `$_ENV` до перезапуска воркера, даже при `variables_order = "GPCS"` и `auto_globals_jit = On`.

Поскольку `GPCS` включает `S`, до первого запроса `$_SERVER` содержит стартовое и пуловое окружение. Dotenv не перезаписывает переменные, уже присутствующие в `$_SERVER` или `$_ENV`, поэтому переменные окружения всегда имеют приоритет над `.env`.

Вызывайте `usePutenv()` только если код приложения читает значения Dotenv через `getenv()`:

```php
(new Dotenv())->usePutenv()->bootEnv(__DIR__ . '/.env');
```

`usePutenv()` пишет в локальный для потока слой `putenv()` в Rapira без изменения окружения процесса ОС, поэтому это безопасно в потоках ZTS-воркеров. Symfony `%env(...)%` читает `$_ENV` без этого вызова. Symfony Process передаёт дочерним процессам только ключи, присутствующие в `$_SERVER` или `$_ENV`. Добавьте ключи вроде `PATH` или `HOME` в `[http.pool.env]`, либо добавьте `E` в `variables_order`, если они нужны дочерним процессам.

В продакшене задавайте переменные в [`[http.pool.env]`](/ru/docs/configuration/#http-pool-env), systemd или среде контейнеризации вместо `.env`.

## Запуск Rapira

Создайте `rapira.toml` рядом с `worker.php`:

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "worker.php"
mode = "worker"
```

Запустите сервер:

```sh
rapira serve rapira.toml
```

Проверьте с помощью `curl -i http://127.0.0.1:8000/` (или `curl.exe` на Windows), затем нажмите `Ctrl-C`, чтобы остановить Rapira.

Поскольку `$_SERVER['SCRIPT_NAME']` равен `/worker.php` и не совпадает с префиксом URI, Symfony устанавливает базовый URL равным `""`. Маршрутизация и `generateUrl()` работают без `/worker.php` и переопределений `$_SERVER`.

## Продакшен

Установите продакшен-зависимости и прогрейте кеш до запуска Rapira:

```sh
composer install --no-dev --optimize-autoloader
APP_ENV=prod rapira php bin/console cache:warmup
```

Задайте `DEFAULT_URI` равным origin вашего приложения (Symfony по умолчанию ставит `router.default_uri` в `http://localhost` для консольных и почтовых URL).

Используйте продакшен-конфигурацию `rapira.toml`:

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "worker.php"
mode = "worker"
workers = 4
max_requests = 500
request_terminate_timeout_secs = 30

[http.pool.env]
APP_ENV = "prod"
```

`max_requests` ограничивает утечки памяти перезапуском каждого экземпляра приложения, а `request_terminate_timeout_secs` задаёт таймер watchdog на запрос. См. [Конфигурация](/ru/docs/configuration/) и [Модель процессов](/ru/docs/process-model/).

После деплоя отправьте `SIGUSR2` для перезагрузки приложений и сброса OPcache. Правила перезапуска для `opcache.file_cache`, `opcache.restrict_api` и `opcache.preload` см. в разделе [Деплой без простоя](/ru/docs/deployment/#zero-downtime-deploys).

В [контейнере Distroless](/ru/docs/intro/installation/#distroless) только для чтения предварительно прогрейте `var/cache/prod` на этапе сборки. Смонтируйте `/tmp` доступным для записи при запуске. Поскольку Symfony по умолчанию пишет пулы `FilesystemAdapter` в каталог кеша, задайте `APP_SHARE_DIR=var/share` перед `cache:warmup` и во время выполнения. Затем смонтируйте `/app/var/share` для записи (`--tmpfs /app/var/share:rw,mode=1777`). Либо настройте внешний бэкенд кеша, оставляя `/app/var/cache/prod` только для чтения.

## Что сбрасывается между запросами

`services_resetter` вызывает `reset()` для каждого сервиса с тегом `kernel.reset` (например буферизованных обработчиков логов и сборщиков отладочной информации). Он не сбрасывает статические свойства, глобальные переменные, реестры библиотек и изменения `ini_set()`; сбрасывайте их в коде приложения. См. [Интеграция с фреймворками](/ru/docs/frameworks/).

Если память процесса растёт со временем, код приложения или бандл удерживает состояние запроса. Используйте [инспекцию живых объектов](/ru/docs/worker/#object-inspection) и `max_requests` для изоляции и ограничения утечек.

## Работа после ответа

Вызывайте [`rapira_finish_request()`](/ru/docs/http/#finishing-the-response-early) между `$response->send()` и `$kernel->terminate()`, чтобы доставить ответ до запуска слушателей после ответа. Воркер остаётся занятым до возврата из `terminate()`.

## Разработка

В режиме Worker перезапускайте Rapira после изменений кода PHP. Для автоматической перезагрузки кода во время разработки задайте `entrypoint = "public/index.php"` и `mode = "classic"` в `[http.pool]`. Режим Classic запускает свежее приложение на каждый запрос, поэтому сохранённые правки вступают в силу немедленно.

## Ошибки и логи

Symfony обрабатывает непойманные исключения и возвращает собственную страницу `500` (`dev` показывает подробности; `prod` показывает общую страницу). Блок `finally` сбрасывает сервисы, и воркер продолжает обслуживание. Rapira логирует необработанные ошибки PHP в stderr; см. [Логирование](/ru/docs/logging/).

---
title: Yii3
description: Запуск Yii3 в режиме Worker с резидентным HttpApplicationRunner, StateResetter или с по-запросным раннером.
---

Yii3 поддерживает постоянные воркеры с помощью двух публичных API (по аналогии с официальным [`yiisoft/yii-runner-roadrunner`](https://github.com/yiisoft/yii-runner-roadrunner)):

- `ApplicationRunner::getContainer()` предоставляет DI-контейнер без подклассов и доступа к закрытому состоянию.
- `Yiisoft\Di\StateResetter` выполняет все зарегистрированные обратные вызовы сброса за один вызов `reset()` после каждого запроса.

Сервисы, хранящие состояние запроса, регистрируют обратный вызов `'reset' => function (): void { ... }` в своём DI-описании (`yiisoft/session` и `yiisoft/router` делают это автоматически). См. [Интеграция с фреймворками](/ru/docs/frameworks/) и [Режим Worker](/ru/docs/worker/).

## Предварительные требования

Установите [Rapira](/ru/docs/intro/installation/). В этих примерах используется шаблон [`yiisoft/app`](https://github.com/yiisoft/app) с `worker.php` в корне проекта рядом с `composer.json`. Для обслуживания HTTP не требуется бинарник `php` на хосте. Запускайте PHP-скрипты и консольные команды через подкоманду `rapira php`, доступную в Rapira v0.12.0 и новее. Запускайте Composer в стандартном образе Docker или с помощью бинарника `php` на хосте. См. [Запуск команд PHP CLI](/ru/docs/cli/#php-cli).

## Резидентный воркер

Используйте эту схему по умолчанию. Сохраните `worker.php` в корне проекта:

```php
<?php

declare(strict_types=1);

use App\Environment;
use Yiisoft\Di\StateResetter;
use Yiisoft\Yii\Runner\Http\HttpApplicationRunner;

require_once __DIR__ . '/src/bootstrap.php';

$runner = new HttpApplicationRunner(
    rootPath: __DIR__,
    debug: Environment::appDebug(),
    checkEvents: Environment::appDebug(),
    environment: Environment::appEnv(),
);
$container = $runner->getContainer();

$handler = static function () use ($runner, $container): void {
    try {
        $runner->run();
    } finally {
        // Выполняется даже при исключении в run(), сбрасывая сервисы с состоянием перед следующим запросом.
        $container->get(StateResetter::class)->reset();
    }
};

while (\Rapira\handle_request($handler)) {
    gc_collect_cycles();
}
```

Как работает скрипт:

- **`src/bootstrap.php`** загружает автозагрузчик Composer, читает `.env` при наличии и вызывает `Environment::prepare()`.
- **Один раннер на экземпляр приложения** повторно использует аргументы `rootPath`, `debug`, `checkEvents` и `environment` из `public/index.php` без пересборки контейнера на каждом запросе.
- **`run()` и `reset()`** обрабатывают каждый запрос и запускают все зарегистрированные обратные вызовы `StateResetter` после него.

## По-запросный раннер

Если порядок инициализации или настройка запроса не позволяют использовать полный обратный вызов `StateResetter`, создавайте `HttpApplicationRunner` внутри обработчика, чтобы объекты контейнера жили в течение одного запроса:

```php
<?php

declare(strict_types=1);

use App\Environment;
use Yiisoft\Yii\Runner\Http\HttpApplicationRunner;

require_once __DIR__ . '/src/bootstrap.php';

$handler = static function (): void {
    $runner = new HttpApplicationRunner(
        rootPath: __DIR__,
        debug: Environment::appDebug(),
        checkEvents: Environment::appDebug(),
        environment: Environment::appEnv(),
    );
    $runner->run();
};

while (\Rapira\handle_request($handler)) {
    gc_collect_cycles();
}
```

Статические свойства, глобальные переменные и состояние инициализации по-прежнему сохраняются между запросами и должны сбрасываться в коде приложения. Пересборка контейнеров на каждый запрос добавляет накладные расходы и вызывает циклический рост памяти до сборки старых графов объектов в PHP, поэтому задайте `http.pool.max_requests` для периодического перезапуска приложений. См. [Память и перезапуск воркеров](/ru/docs/frameworks/#memory-and-recycling).

В отличие от [режима Classic](/ru/docs/classic/), автозагрузчик, инициализация и цикл запросов остаются резидентными.

## Запуск Rapira

Создайте `rapira.toml` рядом с `worker.php`:

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "worker.php"
mode = "worker"
```

```sh
rapira serve rapira.toml
```

Для продакшена добавьте число воркеров, перезапуск, таймаут watchdog и логирование в JSON:

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "/srv/app/worker.php"
mode = "worker"
workers = 8
max_requests = 500
request_terminate_timeout_secs = 30

[log]
level = "info"
format = "json"
```

См. [Конфигурация](/ru/docs/configuration/) и [Запуск в продакшене](/ru/docs/deployment/).

## Статические файлы

Отдавайте `public/` (`favicon.ico`, `robots.txt`, опубликованные ресурсы) через [middleware статических файлов](/ru/docs/static-files/), CDN или обратный прокси:

```toml
[http]
listen = "127.0.0.1:8000"
middleware = ["static"]

[http.static]
root = "public"
```

Список `forbid` по умолчанию блокирует `public/index.php`.

## Маршрутизация, сессии и ошибки

- **Маршрутизация работает без переопределений `$_SERVER`:** Rapira задаёт `SCRIPT_NAME` в `/worker.php`, а FastRoute маршрутизирует по `REQUEST_URI` без изменения `SCRIPT_NAME`, `REQUEST_URI` или `DOCUMENT_ROOT`.
- **Генерируемые URL не содержат `worker.php`:** `UrlGeneratorInterface::generate()` возвращает обычные пути приложения.
- **Сессии изолируют каждого клиента:** обе схемы воркера держат состояние сессий разделённым между клиентами.
- **CSRF-токены работают без изменений:** `CsrfTokenMiddleware` хранит токен в сессии. Если режим Worker отклоняет POST, проверьте, отправляет ли форма CSRF-токен, вместо правки `worker.php`.
- **Данные запроса отображаются в `ServerRequest`:** `$_POST`, JSON-тела из `php://input` и загруженные временные файлы заполняют PSR-7 `ServerRequest`.
- **Исключения в действиях оставляют воркер работать:** `ErrorCatcher` формирует ответ `500` и логирует исключение. О фатальных ошибках, перезапускающих приложение, см. в [Режиме Worker](/ru/docs/worker/).

## Альтернатива в режиме Classic

Чтобы запускать Yii3 без `worker.php`, направьте `[http.pool]` на `public/index.php` с `mode = "classic"`. Оставьте `public/index.php` для режима Classic и встроенного сервера PHP. См. [Режим Classic](/ru/docs/classic/).

<section class="faq-section">
<details class="faq-item">
<summary>Какие части шаблона пропускает <code>worker.php</code>?</summary>
<div class="faq-answer">

Шаблон передаёт `temporaryErrorHandler` (логгер `StreamTarget`) и загружает `c3.php`, когда включён `APP_C3`. Без `temporaryErrorHandler` метод `HttpApplicationRunner::createTemporaryErrorHandler()` использует `NullLogger` и не логирует ошибки конфигурации или создания контейнера. Передайте обработчик из шаблона, если вам нужны эти логи запуска.

</div>
</details>
<details class="faq-item">
<summary>Читает ли резидентный раннер текущий запрос?</summary>
<div class="faq-answer">

Да. `run()` не кеширует запрос со старта. Каждый вызов разрешает `RequestFactory`, чтобы построить свежий PSR-7 `ServerRequest` из суперглобальных переменных и `php://input`, регистрирует обработчик ошибок, вызывает `runBootstrap()` и выполняет `checkEvents()`, когда включено. См. [Режим Worker](/ru/docs/worker/).

</div>
</details>
<details class="faq-item">
<summary>Нужно ли менять проверку <code>cli-server</code> в <code>public/index.php</code>?</summary>
<div class="faq-answer">

Нет. `worker.php` не запускает `public/index.php`. В режиме Classic Rapira никогда не входит в ветку `cli-server`, потому что `PHP_SAPI` равен `fastcgi` на PHP 8.4 и `rapira` на PHP 8.5 и PHP 8.6. См. [Установка](/ru/docs/intro/installation/).

</div>
</details>
</section>

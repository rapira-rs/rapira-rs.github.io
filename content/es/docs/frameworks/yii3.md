---
title: Yii3
description: Ejecutar Yii3 en modo Worker con un HttpApplicationRunner residente, StateResetter o un runner por petición.
---

Yii3 admite workers persistentes mediante dos APIs públicas (siguiendo el diseño oficial de [`yiisoft/yii-runner-roadrunner`](https://github.com/yiisoft/yii-runner-roadrunner)):

- `ApplicationRunner::getContainer()` expone el contenedor DI sin subclases ni acceso a estado privado.
- `Yiisoft\Di\StateResetter` ejecuta todos los callbacks de reinicio registrados en una sola llamada `reset()` tras cada petición.

Los servicios que mantienen estado de petición registran un callback `'reset' => function (): void { ... }` en su definición DI (`yiisoft/session` y `yiisoft/router` lo hacen automáticamente). Consulta [Integración con frameworks](/es/docs/frameworks/) y [Modo Worker](/es/docs/worker).

## Requisitos previos

Instala [Rapira](/es/docs/intro/installation). Estos ejemplos usan la plantilla [`yiisoft/app`](https://github.com/yiisoft/app) con `worker.php` en la raíz del proyecto junto a `composer.json`. Atender HTTP no requiere un binario `php` en el host. Ejecuta scripts PHP y comandos de consola con `rapira php`, disponible en Rapira v0.12.0 y versiones posteriores. Ejecuta Composer con la imagen Docker estándar o con un binario `php` del host. Consulta [Ejecutar comandos CLI de PHP](/es/docs/cli/#php-cli).

## Worker residente

Usa este diseño por defecto. Guarda `worker.php` en la raíz del proyecto:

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
        // Se ejecuta incluso si run() lanza, reiniciando los servicios con estado antes de la siguiente petición.
        $container->get(StateResetter::class)->reset();
    }
};

while (\Rapira\handle_request($handler)) {
    gc_collect_cycles();
}
```

Cómo funciona el script:

- **`src/bootstrap.php`** carga el autoloader de Composer, lee `.env` si existe y llama a `Environment::prepare()`.
- **Un runner por instancia de aplicación** reutiliza los argumentos `rootPath`, `debug`, `checkEvents` y `environment` de `public/index.php` sin reconstruir el contenedor en cada petición.
- **`run()` y `reset()`** atienden cada petición y ejecutan después todos los callbacks registrados en `StateResetter`.

## Runner por petición

Si el orden de inicialización o la configuración de petición impide un callback completo de `StateResetter`, crea `HttpApplicationRunner` dentro del handler para que los objetos del contenedor vivan una sola petición:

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

Las propiedades estáticas, las variables globales y el estado de arranque siguen persistiendo entre peticiones y deben reiniciarse en código de aplicación. Reconstruir contenedores en cada petición añade sobrecarga y provoca crecimiento cíclico de memoria hasta que PHP recolecta los grafos de objetos antiguos, así que define `http.pool.max_requests` para reciclar aplicaciones periódicamente. Consulta [Memoria y reciclaje](/es/docs/frameworks/#memory-and-recycling).

A diferencia del [modo Classic](/es/docs/classic), el autoloader, el arranque y el bucle de peticiones permanecen residentes.

## Iniciar Rapira

Crea `rapira.toml` junto a `worker.php`:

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

Para producción, añade número de workers, reciclaje, timeout del watchdog y registro JSON:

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

Consulta [Configuración](/es/docs/configuration) y [En producción](/es/docs/deployment).

## Archivos estáticos

Sirve `public/` (`favicon.ico`, `robots.txt`, activos publicados) con el [middleware de archivos estáticos](/es/docs/static-files), una CDN o un proxy inverso:

```toml
[http]
listen = "127.0.0.1:8000"
middleware = ["static"]

[http.static]
root = "public"
```

La lista predeterminada `forbid` bloquea `public/index.php`.

## Enrutamiento, sesiones y errores

- **El enrutamiento funciona sin anular `$_SERVER`:** Rapira fija `SCRIPT_NAME` en `/worker.php` y FastRoute enruta sobre `REQUEST_URI` sin modificar `SCRIPT_NAME`, `REQUEST_URI` ni `DOCUMENT_ROOT`.
- **Las URLs generadas omiten `worker.php`:** `UrlGeneratorInterface::generate()` devuelve rutas normales de aplicación.
- **Las sesiones aíslan cada cliente:** Ambos diseños de worker mantienen el estado de sesión separado entre clientes.
- **Los tokens CSRF funcionan sin cambios:** `CsrfTokenMiddleware` guarda el token en la sesión. Si el modo Worker rechaza un POST, comprueba que el formulario envía el token CSRF en lugar de editar `worker.php`.
- **Los datos de petición pasan a `ServerRequest`:** `$_POST`, cuerpos JSON de `php://input` y archivos temporales subidos rellenan el `ServerRequest` PSR-7.
- **Las excepciones en acciones mantienen el worker activo:** `ErrorCatcher` formatea la respuesta `500` y registra la excepción. Consulta [Modo Worker](/es/docs/worker) para errores fatales que reciclan una aplicación.

## Alternativa en modo Classic

Para ejecutar Yii3 sin `worker.php`, apunta `[http.pool]` a `public/index.php` con `mode = "classic"`. Conserva `public/index.php` para el modo Classic y el servidor integrado de PHP. Consulta [Modo Classic](/es/docs/classic).

<section class="faq-section">
<details class="faq-item">
<summary>¿Qué partes de la plantilla omite <code>worker.php</code>?</summary>
<div class="faq-answer">

La plantilla pasa `temporaryErrorHandler` (un logger `StreamTarget`) y carga `c3.php` cuando `APP_C3` está activado. Sin `temporaryErrorHandler`, `HttpApplicationRunner::createTemporaryErrorHandler()` usa un `NullLogger` y no registra errores de configuración ni de creación del contenedor. Pasa el handler de la plantilla si necesitas esos registros de arranque.

</div>
</details>
<details class="faq-item">
<summary>¿Lee el runner persistente la petición actual?</summary>
<div class="faq-answer">

Sí. `run()` no guarda en caché una petición del arranque. Cada llamada resuelve `RequestFactory` para construir un `ServerRequest` PSR-7 nuevo desde las superglobales y `php://input`, registra el manejador de errores, llama a `runBootstrap()` y ejecuta `checkEvents()` cuando está activado. Consulta [Modo Worker](/es/docs/worker).

</div>
</details>
<details class="faq-item">
<summary>¿Debo cambiar la comprobación de <code>cli-server</code> en <code>public/index.php</code>?</summary>
<div class="faq-answer">

No. `worker.php` no ejecuta `public/index.php`. En modo Classic, Rapira nunca entra en la rama `cli-server` porque `PHP_SAPI` es `fastcgi` en PHP 8.4 y `rapira` en PHP 8.5 y PHP 8.6. Consulta [Instalación](/es/docs/intro/installation).

</div>
</details>
</section>

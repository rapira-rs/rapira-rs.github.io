---
title: Laravel
description: Ejecutar Laravel en los modos Classic, Worker y Dispatcher con el bridge rapira/laravel sobre Laravel Octane.
---

El paquete [`rapira/laravel`](https://github.com/rapira-rs/laravel) integra Laravel con Rapira. Un script de entrada atiende los tres [modos de ejecución](/es/docs/execution-modes) seleccionados por `http.pool.mode` sin cambiar el código de la aplicación.

En los modos Worker y Dispatcher, la aplicación arranca una vez y permanece en memoria mientras el worker de [Laravel Octane](https://laravel.com/docs/octane) reinicia el estado de la petición entre peticiones. Octane se instala como dependencia; no ejecutes `octane:start` porque Rapira sustituye al servidor de Octane.

## Requisitos

- PHP 8.4 o posterior.
- Laravel 11, 12 o 13.
- Rapira 0.9 o posterior. Consulta [Instalación](/es/docs/intro/installation).

Atender HTTP no requiere un binario `php` en el host. Ejecuta `artisan` con `rapira php artisan`, disponible en Rapira v0.12.0 y versiones posteriores. Ejecuta Composer con la imagen Docker estándar o con un binario `php` del host. Consulta [Ejecutar comandos CLI de PHP](/es/docs/cli/#php-cli).

Una aplicación nueva de `laravel/laravel` requiere `pdo_sqlite` (incluida en todas las versiones de Rapira). Si [compilas desde el código](/es/docs/intro/build-from-source), activa las extensiones que necesiten tus drivers.

## Instalación

Instala el bridge y publica `worker.php` y `rapira.toml`:

```sh
composer require rapira/laravel
php artisan vendor:publish --tag=rapira
```

`worker.php` atiende los tres modos:

```php
<?php

declare(strict_types=1);

use Rapira\Laravel\Runner;

require __DIR__ . '/vendor/autoload.php';

(new Runner(__DIR__))->run();
```

Pasa la raíz de la aplicación (el directorio que contiene `bootstrap/app.php`) a `Runner`. El `rapira.toml` inicial configura el modo Dispatcher:

```toml
[http]
listen = "127.0.0.1:8000"
middleware = ["static"]

[http.static]
root = "public"

[http.pool]
entrypoint = "worker.php"
# "dispatcher", "worker" o "classic": el mismo worker.php sirve los tres.
mode = "dispatcher"
```

Inicia el servidor:

```sh
rapira serve rapira.toml
```

El servidor escucha en `http://127.0.0.1:8000/`. Pulsa `Ctrl-C` para detenerlo. Las rutas relativas de `entrypoint` se resuelven respecto al directorio que contiene `rapira.toml`; consulta [Configuración](/es/docs/configuration).

## Modos de ejecución

Cambia `http.pool.mode` sin editar `worker.php`:

| Modo | Duración de la aplicación | Origen de la petición |
| --- | --- | --- |
| `classic` | Una petición | Superglobales rellenadas por Rapira |
| `worker` | Ciclo de aplicación en un hilo worker | Superglobales rellenadas por Rapira |
| `dispatcher` | Ciclo de aplicación en un hilo worker | Objetos `Rapira\Http\Exchange` |

- **Modo Classic** refleja `public/index.php` (carga `bootstrap/app.php`, atiende la petición, envía la respuesta, llama a `terminate()`, respeta `storage/framework/maintenance.php`) y descarta el estado tras cada petición. Consulta [Modo Classic](/es/docs/classic).
- **Modo Worker** mantiene una instancia de aplicación por hilo worker, captura superglobales con `Request::capture()` y escribe respuestas mediante `header()` y búferes de salida. Consulta [Modo Worker](/es/docs/worker).
- **Modo Dispatcher** (predeterminado) recibe objetos `Rapira\Http\Exchange` del [dispatcher](/es/docs/dispatcher) HTTP, construye una `Illuminate\Http\Request` y escribe directamente en el exchange.

El bridge de Laravel atiende una petición a la vez en cada hilo worker, y Octane reinicia el estado de la aplicación después de cada petición.

### Superglobales en modo Dispatcher

En modo Dispatcher, ni Rapira ni el bridge rellenan `$_GET`, `$_POST`, `$_COOKIE`, `$_FILES` ni claves de petición de `$_SERVER`. Las APIs estándar de Laravel `Request`, `Response`, sesión y cookies funcionan sin superglobales.

Pasa al modo Worker si tu aplicación o un paquete lee superglobales directamente, envía cabeceras mediante `header()`/`setcookie()` o llama a `session_start()` nativo.

El bridge fija `SCRIPT_NAME` en `/index.php` y `DOCUMENT_ROOT` en `public/`. Asigna cabeceras a claves `HTTP_*` en `Request` como si `public/index.php` atendiera la petición.

## Estado entre peticiones

En los modos Worker y Dispatcher, Octane arranca la aplicación una vez por instancia de aplicación y la clona en un sandbox por petición. Octane ejecuta entonces listeners `warm` y `flush` para reiniciar el estado de la petición. Publica `config/octane.php` para personalizar listeners:

```sh
php artisan vendor:publish --tag=octane-config
```

Las claves específicas de servidor en `config/octane.php` no se aplican; configura Rapira en `rapira.toml`.

Octane no reinicia propiedades estáticas, variables globales ni singletons que retengan referencias a la petición o al contenedor. Consulta [Dependency injection and Octane](https://laravel.com/docs/octane#dependency-injection-and-octane) e [Integración con frameworks](/es/docs/frameworks/). `Octane::concurrently()` se ejecuta secuencialmente en Rapira, y el almacén de caché Swoole de Octane y `Octane::table()` no están disponibles.

## Enrutamiento y URLs

Rapira dirige toda petición no estática a `worker.php`. Las URLs generadas son absolutas y nunca incluyen `worker.php` ni `index.php`.

El `rapira.toml` inicial sirve `public/` mediante el [middleware de archivos estáticos](/es/docs/static-files); una CDN o proxy inverso puede servir los activos en su lugar. La ruta `/up` de Laravel devuelve `200`, o usa las sondas `/livez` y `/readyz` de Rapira (consulta [Métricas y comprobaciones de estado](/es/docs/observability)).

Como Rapira acepta solo HTTP sin cifrar, Laravel ve `http` incluso cuando `X-Forwarded-Proto` está presente. Configura los [proxies de confianza](https://laravel.com/docs/requests#configuring-trusted-proxies) de Laravel detrás de un [proxy TLS](/es/docs/deployment).

## Sesiones, CSRF y formularios

Las sesiones de Laravel y los tokens CSRF funcionan mediante el driver de sesión configurado sin ajustes adicionales en Rapira. Los datos de formulario con campos anidados y subidas de archivos funcionan en los tres modos. En modo Dispatcher, el bridge analiza cuerpos de formulario para `POST`, `PUT`, `PATCH` y `DELETE`.

`http.max_body_size_mb` limita los cuerpos totales de petición antes de ejecutar PHP (por defecto `8` MiB; cuerpos mayores reciben `413`). En modo Dispatcher, ajusta también los límites de [`[http.uploads]`](/es/docs/configuration#the-http-uploads-table) como `max_file_size_mb` (por defecto `2` MiB). En los modos Classic y Worker, aumenta `post_max_size` y `upload_max_filesize` en `php.ini`. Consulta [Cuerpos de petición](/es/docs/http#request-bodies).

## Respuestas

El bridge admite respuestas con búfer, respuestas en streaming (`response()->stream()`) y respuestas de archivo (`response()->download()` / `response()->file()`, enviadas mediante `Exchange::sendFile()` en modo Dispatcher con respaldo en PHP). El streaming incremental de fragmentos con `ob_flush()`/`flush()` requiere modo Dispatcher; los modos Classic y Worker almacenan en búfer toda la respuesta hasta que el handler termina o llama a `rapira_finish_request()`. La salida `echo` de controladores se imprime antes del cuerpo en respuestas con búfer y en streaming.

En los modos Classic y Worker, el bridge llama a [`rapira_finish_request()`](/es/docs/http#finishing-the-response-early) tras enviar la respuesta. El middleware terminable y la limpieza de Octane se ejecutan después de que el cliente reciba el cuerpo.

## Errores

Las excepciones de ruta devuelven la respuesta `500` de Laravel y mantienen el worker en ejecución. Si una excepción escapa del kernel HTTP (como desde un callback en streaming), Octane informa de ella y devuelve `500` en texto plano (con detalles solo cuando `app.debug` es `true`). Octane sale entonces del bucle del worker para que Rapira reinicie la aplicación limpiamente en el mismo hilo.

## Producción

Precalienta las cachés de Laravel antes de iniciar Rapira:

```sh
rapira php artisan config:cache
rapira php artisan route:cache
```

Configura el número de workers y el reciclaje en `rapira.toml`:

```toml
[http.pool]
entrypoint = "worker.php"
mode = "dispatcher"
workers = 4
max_requests = 500
```

`max_requests` recicla cada instancia de aplicación tras un conteo aleatorio (hasta `1.5 × max_requests`) para acotar el crecimiento de memoria. Consulta [Modelo de procesos](/es/docs/process-model).

Tras un despliegue, envía `SIGUSR2` para recargar las aplicaciones y reiniciar OPcache. Consulta [Despliegues sin cortes](/es/docs/deployment#zero-downtime-deploys) para ver las reglas de reinicio con `opcache.file_cache`, `opcache.restrict_api` y `opcache.preload`.

En un [contenedor Distroless](/es/docs/intro/installation#distroless) de solo lectura, define `LOG_CHANNEL=stderr` antes de ejecutar `rapira php artisan config:cache`. Ejecuta también `rapira php artisan view:cache`. Usa drivers externos de sesión, caché y colas (o una base de datos externa con permisos de escritura) en lugar de SQLite. Monta `/tmp` con permisos de escritura en ejecución.

La comprobación de estado `/up` de Laravel compila una vista Blade de `vendor` sin caché usando `tempnam()`, lo que requiere un montaje `/app/storage/framework/views` con permiso de escritura. Como un `tmpfs` vacío oculta las vistas compiladas en compilación, usa las sondas `/livez` y `/readyz` de Rapira o una ruta de estado sin Blade para mantener las vistas en solo lectura. Si usas drivers de sesión o caché en archivos, monta `/app/storage` con permisos de escritura.

## Desarrollo

En los modos Worker y Dispatcher, reinicia Rapira tras cambios en el código PHP. Para recarga automática durante el desarrollo, define `mode = "classic"` bajo `[http.pool]` manteniendo `entrypoint = "worker.php"`.

<section class="faq-section">
<details class="faq-item">
<summary>¿Puedo ejecutar Laravel en modo Classic sin el bridge?</summary>
<div class="faq-answer">

Sí. Define `entrypoint = "public/index.php"` y `mode = "classic"` bajo `[http.pool]` para ejecutar el script de entrada estándar de Laravel sin `rapira/laravel`. Los modos Worker y Dispatcher requieren el bridge.

</div>
</details>
</section>

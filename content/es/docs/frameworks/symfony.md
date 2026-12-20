---
title: Symfony
description: Ejecutar Symfony en modo Worker con un script de worker, reinicios de servicios entre peticiones y valores .env en el contenedor.
---

Symfony funciona en modo Worker sin cambios en el código de la aplicación. Un script `worker.php` sustituye a `public/index.php`, arranca el kernel una vez por hilo worker y llama a `handle()` en cada petición.

## Comportamiento en modo Worker

El script del worker arranca el kernel una vez fuera del bucle. El autoloader, el contenedor, el router, el despachador de eventos y las conexiones permanecen en memoria hasta que el worker se reinicia. Consulta [Modo Worker](/es/docs/worker) y [Modos de ejecución](/es/docs/execution-modes).

En cada petición, el handler construye un `Request` desde las superglobales, llama a `handle()`, `send()` y `terminate()`, y llama a `services_resetter` para reiniciar los servicios con estado. Las sesiones nativas de PHP aíslan cada cliente entre peticiones. Cada hilo worker ejecuta un kernel sin compartir objetos PHP entre hilos. Consulta [Modelo de procesos](/es/docs/process-model).

## Requisitos previos

Instala [Rapira](/es/docs/intro/installation) y coloca `worker.php` junto a `composer.json`. Atender HTTP no requiere un binario `php` en el host. Rapira actualmente no tiene un subcomando PHP CLI. Ejecuta Composer y `bin/console` con la imagen Docker estándar o con un binario `php` del host. Consulta [Ejecutar comandos CLI de PHP](/es/docs/cli/#php-cli).

Symfony requiere las extensiones nativas `ctype` e `iconv` (incluidas en todas las versiones de Rapira). Activa ambas en un PHP CLI del host y al [compilar desde el código](/es/docs/intro/build-from-source).

El worker usa `symfony/dotenv` para leer `.env` sin `symfony/runtime`. Conserva `symfony/runtime` para `bin/console` y `public/index.php`, o elimina la llamada a Dotenv si tu entorno de despliegue aporta todas las variables.

## El script del worker

Guarda `worker.php` en la raíz del proyecto (funciona tanto en Symfony 7 como en Symfony 8):

```php
<?php

declare(strict_types=1);

use App\Kernel;
use Symfony\Component\Dotenv\Dotenv;
use Symfony\Component\HttpFoundation\Request;

require __DIR__ . '/vendor/autoload.php';

// public/index.php delega esto a symfony/runtime; el worker lo ejecuta una vez al arrancar.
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
        // Reinicia cada servicio etiquetado con kernel.reset, incluso si send() o terminate() lanzan.
        if ($container->has('services_resetter')) {
            $container->get('services_resetter')->reset();
        }
    }
};

while (\Rapira\handle_request($handler)) {
    gc_collect_cycles();
}
```

Partes clave de este worker:

- **`(new Dotenv())->bootEnv(...)`:** Carga `.env` una vez antes de arrancar el kernel. Rapira conserva los valores de `$_ENV` entre peticiones.
- **Un kernel por instancia de aplicación:** `new Kernel(...)`, `boot()` y `getContainer()` se ejecutan una vez antes del bucle y leen `$_SERVER['APP_ENV']`.
- **`$container->has('services_resetter')`:** Usa el ID público del servicio en lugar de un nombre de clase dependiente de versión. El mismo script funciona en Symfony 7 y 8 sin errores si el servicio está ausente.
- **Bucle de peticiones:** `\Rapira\handle_request()` ejecuta `$handler` por cada petición y devuelve `false` al detener o reiniciar. Consulta [Modo Worker](/es/docs/worker).

Al depurar una fuga, puedes probar `$container->reset()` (limpia servicios instanciados) o `$kernel->reboot(null)` (reconstruye el contenedor; obtén después el nuevo contenedor mediante `$kernel->getContainer()`). No uses ninguno en cada petición en producción.

## `$_ENV` y el entorno del proceso

Rapira conserva `$_ENV` hasta que el worker se reinicia, incluso con `variables_order = "GPCS"` y `auto_globals_jit = On`.

Como `GPCS` incluye `S`, `$_SERVER` contiene el entorno de arranque y del pool antes de la primera petición. Dotenv no sobrescribe variables ya presentes en `$_SERVER` o `$_ENV`, por lo que las variables de entorno siempre tienen prioridad sobre `.env`.

Llama a `usePutenv()` solo si el código de la aplicación lee valores de Dotenv con `getenv()`:

```php
(new Dotenv())->usePutenv()->bootEnv(__DIR__ . '/.env');
```

`usePutenv()` escribe en la capa `putenv()` local al hilo de Rapira sin mutar el entorno del proceso del SO, por lo que es seguro entre hilos worker ZTS. `%env(...)%` de Symfony lee `$_ENV` sin esta llamada. Symfony Process reenvía solo claves presentes en `$_SERVER` o `$_ENV` a procesos hijos. Añade claves como `PATH` o `HOME` a `[http.pool.env]`, o añade `E` a `variables_order`, si los procesos hijos las necesitan.

En producción, define las variables en [`[http.pool.env]`](/es/docs/configuration#http-pool-env), systemd o tu runtime de contenedores en lugar de `.env`.

## Iniciar Rapira

Crea `rapira.toml` junto a `worker.php`:

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "worker.php"
mode = "worker"
```

Inicia el servidor:

```sh
rapira serve rapira.toml
```

Comprueba con `curl -i http://127.0.0.1:8000/` (o `curl.exe` en Windows) y luego pulsa `Ctrl-C` para detener Rapira.

Como `$_SERVER['SCRIPT_NAME']` es `/worker.php` y no coincide con el prefijo de la URI, Symfony fija la URL base en `""`. El enrutamiento y `generateUrl()` funcionan sin `/worker.php` ni anulaciones de `$_SERVER`.

## Producción

Instala dependencias de producción y precalienta la caché antes de iniciar Rapira:

```sh
composer install --no-dev --optimize-autoloader
APP_ENV=prod php bin/console cache:warmup
```

Define `DEFAULT_URI` con el origen de tu aplicación (Symfony fija `router.default_uri` en `http://localhost` por defecto para URLs de consola y correo).

Usa un `rapira.toml` de producción:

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

`max_requests` acota las fugas de memoria reciclando cada instancia de aplicación, y `request_terminate_timeout_secs` fija un watchdog de reloj de pared por petición. Consulta [Configuración](/es/docs/configuration) y [Modelo de procesos](/es/docs/process-model).

Tras un despliegue, envía `SIGUSR2` para recargar las aplicaciones y reiniciar OPcache. Consulta [Despliegues sin cortes](/es/docs/deployment#zero-downtime-deploys) para ver las reglas de reinicio con `opcache.file_cache`, `opcache.restrict_api` y `opcache.preload`.

En un [contenedor Distroless](/es/docs/intro/installation#distroless) de solo lectura, precalienta `var/cache/prod` en la etapa de compilación. Monta `/tmp` con permiso de escritura en ejecución. Como Symfony escribe pools de `FilesystemAdapter` en el directorio de caché por defecto, define `APP_SHARE_DIR=var/share` antes de `cache:warmup` y en ejecución. Después monta `/app/var/share` con permiso de escritura (`--tmpfs /app/var/share:rw,mode=1777`). O configura un backend de caché externo manteniendo `/app/var/cache/prod` de solo lectura.

## Qué se reinicia entre peticiones

`services_resetter` llama a `reset()` en cada servicio etiquetado con `kernel.reset` (como handlers de registro con búfer y recolectores de depuración). Rapira restaura automáticamente los cambios de `ini_set()` por petición. Las propiedades estáticas, las variables globales y los registros de bibliotecas aún requieren reinicio en el código de la aplicación. Consulta [Integración con frameworks](/es/docs/frameworks/).

Si la memoria del proceso crece con el tiempo, código de la aplicación o un bundle está reteniendo estado de petición. Usa la [inspección de objetos vivos](/es/docs/worker#object-inspection) y `max_requests` para aislar y acotar fugas.

## Trabajo posterior a la respuesta

Llama a [`rapira_finish_request()`](/es/docs/http#finishing-the-response-early) entre `$response->send()` y `$kernel->terminate()` para entregar la respuesta antes de que se ejecuten los listeners posteriores a la respuesta. El worker permanece ocupado hasta que `terminate()` retorna.

## Desarrollo

En modo Worker, reinicia Rapira tras cambios en el código PHP. Para recarga automática de código durante el desarrollo, define `entrypoint = "public/index.php"` y `mode = "classic"` bajo `[http.pool]`. El modo Classic ejecuta una aplicación nueva por petición para que los cambios guardados surtan efecto al instante.

## Errores y registros

Symfony gestiona las excepciones no capturadas y devuelve su propia página `500` (`dev` muestra detalles; `prod` muestra una página genérica). El bloque `finally` reinicia los servicios y el worker sigue atendiendo. Rapira registra en stderr los errores de PHP no gestionados; consulta [Registros](/es/docs/logging).

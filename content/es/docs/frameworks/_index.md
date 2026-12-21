---
title: Integración con frameworks
description: Bucles de worker para frameworks, estado de petición, estado persistente, manejo de errores, archivos estáticos y OPcache.
---

Una aplicación de framework se ejecuta sin cambios en modo Classic con su script de entrada existente. En modo Worker, el worker mantiene el estado de la aplicación en memoria entre peticiones. Estas reglas se aplican a todos los frameworks.

## Modos Classic y Worker

**El modo Classic** ejecuta tu `public/index.php` existente en una petición PHP nueva para cada petición HTTP. Consulta [Modo Classic](/es/docs/classic). Solo se aplican al modo Classic las secciones de archivos estáticos, TLS y OPcache que siguen a continuación.

**El modo Worker** inicializa la aplicación una vez y llama a `\Rapira\handle_request()` en un bucle, manteniendo el estado de la aplicación entre peticiones. Consulta [Modos de ejecución](/es/docs/execution-modes) y [Modo Worker](/es/docs/worker).

Un mismo código base puede mantener tanto `public/index.php` como `worker.php` en la raíz del proyecto y alternar mediante `http.pool.mode` y `http.pool.entrypoint`.

Cada worker empieza en el directorio resuelto del script de entrada. Las rutas relativas en `worker.php` se resuelven respecto a la raíz del proyecto, y las rutas relativas en `public/index.php` se resuelven respecto a `public/`. En los modos Worker y Dispatcher, `chdir()` persiste para las peticiones posteriores de esa instancia de aplicación. En modo Classic, cada petición restaura el directorio de arranque guardado antes de ejecutar los callbacks de shutdown.

## Bucle del worker

Todos los frameworks siguen el mismo bucle de worker:

```php
<?php
// worker.php
require __DIR__ . '/vendor/autoload.php';

$app = new App(); // Se crea una vez por instancia de aplicación y se reutiliza.

$handler = static function () use ($app): void {
    header('Content-Type: text/plain');
    http_response_code(200);
    echo $app->handle($_SERVER['REQUEST_URI']);
};

while (\Rapira\handle_request($handler)) {
    gc_collect_cycles();
}
```

Cómo funciona el script:

- **`require .../vendor/autoload.php`** carga el autoloader una vez hasta que el worker se reinicia.
- **`$app = new App()`** arranca la aplicación o el kernel del framework antes del bucle.
- **`$handler = static function () use ($app): void`** define un handler sin argumentos que lee superglobales y escribe respuestas mediante `header()`, `http_response_code()` y `echo`. Consulta [HTTP](/es/docs/http).
- **`while (\Rapira\handle_request($handler))`** espera cada petición, rellena las superglobales, ejecuta `$handler` y devuelve `true` (o `false` al detener o reiniciar). Llámala solo desde el bucle de nivel superior del script; fuera del modo Worker lanza `Rapira\Exception\NotInWorkerModeError`.
- **`gc_collect_cycles()`** recolecta ciclos de referencias entre peticiones (no corrige fugas; consulta [Memoria y reciclaje](#memory-and-recycling)).

Dentro del handler, `SCRIPT_NAME` es `/worker.php`, `DOCUMENT_ROOT` es el directorio del script y `REQUEST_URI` es la ruta del cliente. Los frameworks que enrutan sobre `REQUEST_URI` generan URLs sin `/worker.php`; comprueba si tu framework lee `SCRIPT_NAME` antes de integrarlo.

Antes de la primera petición, `$_SERVER` contiene el entorno de arranque y del pool, `SCRIPT_NAME` contiene la ruta absoluta del script y `DOCUMENT_ROOT` está vacío. Durante una petición, `$_SERVER` contiene entradas de [`[http.pool.env]`](/es/docs/configuration#http-pool-env) y variables de petición sin el entorno del proceso del SO (las variables de petición sobrescriben las entradas homónimas del pool). Lee las variables de entorno del proceso antes del bucle o llama a `getenv()` en el handler, y no calcules un prefijo de URL desde `$_SERVER` antes del bucle. Consulta [`$_SERVER` antes de la primera petición](/es/docs/execution-modes#server-before-the-first-request).

## Estado por petición y residente

Rapira reconstruye la columna izquierda en cada petición; la columna derecha permanece en memoria entre peticiones:

| Nuevo en cada petición | Permanece entre peticiones |
| --- | --- |
| `$_GET`, `$_POST`, `$_SERVER`, `$_COOKIE`: rellenados con datos de petición y entradas de [`[http.pool.env]`](/es/docs/configuration#http-pool-env) | Autoloader de Composer y clases cargadas |
| `php://input`, `CONTENT_TYPE` y `CONTENT_LENGTH` | Propiedades y variables `static` |
| `$_FILES` y archivos temporales subidos | Objetos creados antes del bucle (contenedor, kernel, aplicación) |
| Datos de sesión (`session_start()`, cookies) | Recursos abiertos (conexiones de base de datos, clientes de caché, streams) |
| Código de estado, cabeceras, `setcookie()` y búferes de salida | Hilo worker PHP ZTS residente |
| Funciones de shutdown registradas **dentro** del handler | Valores de `$_ENV` cargados antes del bucle |
| Temporizador `max_execution_time`, rearmado por petición | |

Rapira inicia un temporizador `max_execution_time` nuevo en cada petición y lo pausa mientras espera trabajo o espacio en el stream de respuesta. `http.pool.execution_clock` usa `"wall"` por defecto; define `"cpu"` en Linux para tiempo de CPU del hilo worker. Cuando no hay temporizadores por hilo disponibles en pools multiworker, Rapira define `max_execution_time=0` y `max_input_time=-1` mientras `request_terminate_timeout_secs` sigue aplicando.

> [!WARNING]
> **Los objetos residentes no ejecutan destructores tras cada petición**
>
> PHP llama a `__destruct()` solo cuando no quedan referencias o cuando termina el ciclo del worker. Reinicia el estado por petición dentro del handler, no en destructores.

> [!WARNING]
> **Registra las funciones de shutdown de la petición dentro del handler**
>
> PHP ejecuta una vez las funciones de shutdown registradas fuera del handler cuando termina el ciclo del worker. PHP ejecuta las funciones de shutdown registradas dentro del handler al final de esa petición.

> [!WARNING]
> **`$_ENV` persiste entre peticiones**
>
> Rapira no reconstruye `$_ENV` por petición. Carga la configuración de entorno antes del bucle y nunca guardes datos de petición en `$_ENV`. `putenv()` actualiza una capa local al hilo para `getenv()` sin modificar el entorno del proceso del SO; pasa `getenv()` a `proc_open()` cuando los hijos necesiten esos valores. En producción, define variables en [`[http.pool.env]`](/es/docs/configuration#http-pool-env), systemd o tu runtime de contenedores.

## Manejo de errores

- **`exit` o `die` dentro del handler** envía el estado y la salida actuales, incrementa `handled` y mantiene el worker en ejecución. Si un callback de `ob_start()` llama a `exit()` durante el cierre o `rapira_finish_request()`, Rapira corta la salida ya iniciada o suprime la salida de respaldo y devuelve `500`. Rapira incrementa `errors`, y el modo Worker recicla la aplicación cuando se llama dentro de `rapira_finish_request()`.
- **Una excepción no capturada o `Error`** invoca `set_exception_handler()` si está registrado. De lo contrario conserva cualquier estado distinto de `200` y cabeceras ya establecidas, o devuelve `500` (cuerpo vacío con `display_errors = 0`). Si la salida ya comenzó, Rapira corta la respuesta. Incrementa `errors` y mantiene el worker en ejecución.
- **Un error fatal de PHP** termina el script persistente, reinicia la aplicación en el mismo hilo e incrementa `recycles`. Consulta [Modelo de procesos](/es/docs/process-model).

## Archivos estáticos {#static-files}

Sirve activos del framework desde `public/` con el [middleware de archivos estáticos](/es/docs/static-files), un proxy inverso o una CDN:

```toml
[http]
middleware = ["static"]

[http.static]
root = "public"
```

La lista predeterminada `forbid` bloquea archivos `.php`, y las URLs de directorios siempre pasan a tu script de entrada. Consulta [En producción](/es/docs/deployment).

## TLS y proxies

Rapira acepta solo HTTP sin cifrar, por lo que `$_SERVER['HTTPS']` está siempre vacío y `$_SERVER['REQUEST_SCHEME']` es siempre `http`. Termina TLS en un proxy mediante loopback o un socket Unix, reenvía cabeceras con guiones (`X-Forwarded-Proto`, `X-Forwarded-For`) y configura los proxies de confianza del framework. Consulta [HTTP](/es/docs/http) y [En producción](/es/docs/deployment).

## Memoria y reciclaje {#memory-and-recycling}

Crear la aplicación dentro del handler construye un grafo de objetos nuevo en cada petición. Los ciclos de referencias pueden retrasar la liberación hasta que se ejecute el recolector de ciclos, por lo que el pico de memoria puede superar la memoria de una sola petición incluso sin fuga. Llamar a `gc_collect_cycles()` no recupera grafos aún referenciados por una inicialización posterior.

Define `memory_limit` por encima del pico de memoria medido. Configura `http.pool.max_requests` para reciclar cada worker cada `max_requests + 1` a `1.5 × max_requests` peticiones sin perder peticiones:

```toml
[http.pool]
max_requests = 100
```

Incluso cuando la memoria del framework permanece estable, mantén `max_requests` activado para acotar crecimientos inesperados. Consulta [Configuración](/es/docs/configuration) y [Modelo de procesos](/es/docs/process-model).

## OPcache y código modificado

Todos los hilos worker comparten una única región de memoria OPcache inicializada en el hilo principal. En PHP 8.4, carga `opcache.so` mediante `zend_extension` en `php.ini` (PHP 8.5 y PHP 8.6 integran OPcache en `libphp`; consulta [php.ini](/es/docs/intro/installation#php-ini)).

En producción con `opcache.validate_timestamps = 0`, una recarga con `SIGUSR2` vacía OPcache y carga el código nuevo salvo que `opcache.file_cache` u `opcache.restrict_api` estén activados. Los cambios en scripts de `opcache.preload` requieren un reinicio completo. Consulta [Despliegues sin cortes](/es/docs/deployment#zero-downtime-deploys).

Durante el desarrollo, reinicia Rapira (`Ctrl-C`, luego `rapira serve rapira.toml`) para recargar código Worker residente, o cambia temporalmente al [modo Classic](/es/docs/classic).

## Guías de frameworks

- **[Symfony](/es/docs/frameworks/symfony):** Kernel persistente con `services_resetter` para Symfony 7 y 8.
- **[Laravel](/es/docs/frameworks/laravel):** Bridge `rapira/laravel` ejecutando los modos Classic, Worker y Dispatcher sobre Laravel Octane.
- **[Yii3](/es/docs/frameworks/yii3):** `HttpApplicationRunner` persistente con `StateResetter`, o runner por petición.

Otros frameworks pueden seguir el mismo bucle. Empieza creando la aplicación dentro del handler; una vez funcione, mueve la inicialización fuera del bucle y reinicia el estado de la petición después de cada petición. Usa el [modo Classic](/es/docs/classic) si la aplicación o una dependencia retiene estado global inseguro.

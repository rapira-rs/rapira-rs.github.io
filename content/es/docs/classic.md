---
title: Modo Classic
description: El modo Classic ejecuta un script de entrada PHP normal con un estado nuevo en cada petición.
---

El modo Classic ejecuta un script de entrada PHP estándar como `public/index.php` en una petición PHP nueva por cada petición HTTP. Rapira vuelve a rellenar las superglobales, ejecuta el script, envía su salida como respuesta y borra el estado de la petición. La mayoría de las aplicaciones de php-fpm funcionan en modo Classic sin cambios en el código.

## Estado nuevo en cada petición

Cada petición ejecuta un ciclo completo de petición PHP: inicialización, ejecución del script y cierre. PHP descarta las variables globales, las propiedades estáticas, el contenedor de inyección de dependencias, los mapas de identidad del ORM y los cambios de `ini_set()` antes de la siguiente petición. Las conexiones persistentes y el estado de las extensiones permanecen en el hilo worker.

Cada petición comienza en el directorio resuelto del script de entrada. Al final de una petición, PHP restaura el directorio guardado antes de ejecutar el script de entrada (normalmente el directorio de arranque del servidor). Después PHP ejecuta los callbacks de shutdown y los destructores finales. Usa rutas absolutas como `__DIR__ . '/var/last.log'` en el código de shutdown.

Cada hilo worker de PHP mantiene su propio directorio de trabajo. Llamar a `proc_open()` sin `$cwd` inicia el proceso hijo en el directorio de arranque del servidor. Pasa `getcwd()` como `$cwd` para usar el directorio de la aplicación. `exec()`, `shell_exec()` y `popen()` usan el directorio de trabajo de PHP.

Rapira no incluye `fastcgi_finish_request()` de php-fpm. Usa [`rapira_finish_request()`](/es/docs/http#finishing-the-response-early) para enviar la respuesta antes de que termine el script.

## Selección del modo

Establece `mode = "classic"` bajo `[http.pool]` en `rapira.toml`. Solo el pool HTTP admite el modo Classic. Consulta [Configuración](/es/docs/configuration#http-pool).

Un script de entrada Classic es PHP estándar:

```php
<?php
// index.php
header('Content-Type: text/plain');
echo "Hello, " . ($_GET['name'] ?? 'anonymous') . "!\n";
echo "Method: {$_SERVER['REQUEST_METHOD']}\n";
```

Configura `rapira.toml`:

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "public/index.php"
mode = "classic"
```

Inicia el servidor con `rapira serve rapira.toml`. Un `http.pool.entrypoint` relativo se resuelve respecto al directorio que contiene `rapira.toml`. Cada worker atiende una petición a la vez, por lo que `http.pool.workers` fija la concurrencia máxima. Consulta [Modelo de procesos](/es/docs/process-model).

## Script de entrada

Rapira no asigna URLs a archivos PHP. Cada petición ejecuta el script de entrada configurado con la ruta del cliente en `$_SERVER['REQUEST_URI']`.

El [middleware de archivos estáticos](/es/docs/static-files) sirve los archivos coincidentes de `GET` y `HEAD` antes de que PHP se ejecute. Como alternativa, sirve los activos estáticos mediante una CDN o un [proxy inverso](/es/docs/deployment).

`SCRIPT_FILENAME` contiene la ruta absoluta del script de entrada. `SCRIPT_NAME` contiene su nombre de archivo con barra inicial, como `/index.php`. `DOCUMENT_ROOT` contiene el directorio del script de entrada.

## Subidas

PHP analiza los cuerpos `multipart/form-data` y rellena `$_FILES`, aplicando `upload_max_filesize` y `post_max_size` de `php.ini`.

Rapira aplica `http.max_body_size_mb` (por defecto `8` MiB) al cuerpo completo de la petición antes de ejecutar PHP y devuelve `413` para cuerpos mayores. Aumenta `http.max_body_size_mb` hasta igualar `post_max_size` cuando permitas subidas mayores. Consulta [Cuerpos de petición](/es/docs/http#request-bodies).

La tabla `[http.uploads]` se aplica solo al modo Dispatcher. Rapira la rechaza en modo Classic. Consulta [La tabla `[http.uploads]`](/es/docs/configuration#the-http-uploads-table).

## OPcache

Rapira inicializa PHP una vez antes de iniciar los workers, por lo que todos los hilos worker comparten una única región de memoria de OPcache. Con OPcache activado, las peticiones reutilizan el bytecode compilado en lugar de recompilar scripts sin cambios. Consulta [En producción](/es/docs/deployment) para ver las reglas de recarga de OPcache.

## Streaming y respuestas grandes {#large-responses}

El modo Classic almacena en búfer una respuesta sin `flush()` en memoria hasta que el script termina o llama a `rapira_finish_request()`, con un límite máximo de 1 GiB. Llama a `flush()` para enviar las cabeceras de inmediato y transmitir fragmentos sin alcanzar el límite de 1 GiB. Activar `ob_implicit_flush(true)` vacía la salida después de cada escritura.

```php
<?php
// stream.php
header('Content-Type: text/event-stream');
header('Cache-Control: no-cache');

for ($i = 1; $i <= 3; $i++) {
    echo "data: event {$i}\n\n";
    flush();
    sleep(1);
}
```

Cuando el almacenamiento en búfer de salida de PHP esté activo (`ob_start()`), llama a `ob_flush()` antes de `flush()`. Para transmitir archivos sin copias (`Exchange::sendFile()`), usa el [modo Dispatcher](/es/docs/dispatcher#send-a-file) o una cabecera de proxy inverso como `X-Accel-Redirect`. Consulta [Transmisión de la respuesta](/es/docs/http#response-transmission).

## Modo Classic frente a modo Worker

Usa el modo Classic cuando una aplicación o biblioteca guarde datos de petición en propiedades estáticas o variables globales, o al migrar desde php-fpm con cambios mínimos. Pasa al [modo Worker](/es/docs/worker) en cuanto la aplicación reinicie el estado de la petición limpiamente para evitar la sobrecarga de inicialización en cada petición.

> [!NOTE]
> `\Rapira\handle_request()` lanza `Rapira\Exception\NotInWorkerModeError` en modo Classic. Un script Classic termina al finalizar cada petición y no puede ejecutar un bucle de peticiones.

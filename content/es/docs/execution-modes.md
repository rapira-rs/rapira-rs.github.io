---
title: Modos de ejecución
description: Comportamiento, selección e identificación en tiempo de ejecución de Classic, Worker y Dispatcher.
---

El pool HTTP ejecuta PHP en uno de tres modos de ejecución. El [pool gRPC](/es/docs/grpc) usa siempre el modo Dispatcher.

| Modo | Comportamiento |
| --- | --- |
| [Classic](/es/docs/classic) | Ejecuta el script de entrada en una petición PHP nueva cada vez, como php-fpm. |
| [Worker](/es/docs/worker) | Inicializa la aplicación una vez y atiende peticiones en un bucle rellenando las superglobales de PHP. |
| [Dispatcher](/es/docs/dispatcher) | Inicializa la aplicación una vez y entrega cada petición como un objeto mediante una llamada a la API. |

Estos nombres de modo son valores de `http.pool.mode` y casos del enum `Rapira\Mode`. Classic borra el estado de la aplicación después de cada petición. Worker y Dispatcher mantienen una misma aplicación inicializada entre peticiones.

## Classic

Rapira ejecuta el script de entrada en una petición PHP nueva cada vez, rellena las superglobales, envía la respuesta y borra el estado de la petición. Las conexiones persistentes y el estado de las extensiones permanecen en el hilo worker. Las aplicaciones existentes de php-fpm funcionan sin cambios en el código, con PHP incrustado directamente en el proceso del servidor en lugar de sobre FastCGI. Consulta [Modo Classic](/es/docs/classic).

## Worker

El modo Worker usa las mismas superglobales y funciones de salida (`echo`, `header()`) que el modo Classic. El script de entrada inicializa la aplicación una vez y espera en un bucle. En cada petición, Rapira rellena las superglobales y llama al handler.

La inicialización se ejecuta una vez por instancia de aplicación en lugar de en cada petición, lo que reduce la latencia por petición. Las propiedades estáticas, los singletons y el estado global persisten entre peticiones. Configura [`http.pool.max_requests`](/es/docs/configuration#http-pool) para reciclar instancias de aplicación y acotar fugas de memoria. Consulta [Modo Worker](/es/docs/worker) y [HTTP](/es/docs/http).

## Dispatcher

En modo Dispatcher, el script de entrada recibe cada unidad de trabajo mediante `\Rapira\get_dispatcher()->receive()`. Los pools HTTP entregan objetos `Rapira\Http\Exchange` (que envuelven un `Rapira\Http\Request` y métodos de respuesta). Los pools gRPC entregan objetos `Rapira\Grpc\UnaryCall` o `Rapira\Grpc\ServerStreamingCall`.

Rapira no rellena las superglobales en este modo. El código que lee superglobales requiere el modo Worker o un adaptador. La salida de PHP mediante `echo` va al target de registro `php` con nivel `info` en lugar del cliente.

Un hilo worker en modo Dispatcher puede mantener hasta 128 unidades de trabajo concurrentes con PHP Fibers cuando recoges trabajo con `tryReceive()`. Llamar a `receive()` bloquea el hilo worker mientras espera. Con 128 unidades abiertas, `tryReceive()` devuelve `null`, `receive(0)` lanza `Rapira\Exception\TimeoutException` y `receive()` con un timeout distinto de cero lanza `\Error`. Aumenta `http.pool.workers` o `grpc.pool.workers` para añadir hilos worker en paralelo. Consulta [Modo Dispatcher](/es/docs/dispatcher) y [gRPC](/es/docs/grpc).

## `$_SERVER` antes de la primera petición {#server-before-the-first-request}

En los modos Worker y Dispatcher, el script de entrada arranca antes de la primera petición. En el arranque, Rapira rellena `$_SERVER` como hace el PHP CLI para `php entrypoint.php`:

| Clave | Valor |
| --- | --- |
| Variables de entorno del pool y del proceso | Valores de [`[http.pool.env]`](/es/docs/configuration#http-pool-env), `[grpc.pool.env]` o el entorno de arranque |
| `PHP_SELF`, `SCRIPT_NAME`, `SCRIPT_FILENAME`, `PATH_TRANSLATED` | Ruta absoluta del script de entrada |
| `DOCUMENT_ROOT` | Cadena vacía |
| `REQUEST_TIME`, `REQUEST_TIME_FLOAT` | Hora de inicio del script de entrada |
| `argv` | Lista con la ruta absoluta del script de entrada |
| `argc` | `1` |

`$_SERVER` recibe variables de entorno cuando `variables_order` incluye `S`. `$_ENV` las recibe solo cuando `variables_order` incluye `E` (`GPCS` de producción omite `E`). La ruta del script de entrada sustituye cualquier variable de entorno homónima, como `SCRIPT_FILENAME`. `$argv` y `$argc` coinciden con `$_SERVER`.

En modo Dispatcher, `$_SERVER` conserva estos valores de arranque hasta que se reinicia el script de entrada, y los datos de la petición residen en el objeto de petición. En modo Worker, Rapira rellena `$_SERVER` con las entradas de [`[http.pool.env]`](/es/docs/configuration#http-pool-env) y los datos de la petición en cada petición. Las variables de petición sobrescriben las entradas del pool con el mismo nombre, y `SCRIPT_NAME` contiene `/<entry-script>`. En modo Classic, el `$_SERVER` de cada petición contiene únicamente las entradas de [`[http.pool.env]`](/es/docs/configuration#http-pool-env) y ninguna otra variable de entorno del proceso.

## Leer el modo en tiempo de ejecución {#reading-the-mode-at-runtime}

`\Rapira\get_mode()` devuelve el modo del pool como un caso del enum `Rapira\Mode` (`Classic`, `Worker` o `Dispatcher`). No acepta argumentos y nunca lanza excepciones. Rapira lee el modo una vez al arrancar e ignora las recargas, así que reinicia el servidor para cambiarlo.

```php
<?php
// entry.php

use Rapira\Mode;

$app = require __DIR__ . '/bootstrap.php';

match (\Rapira\get_mode()) {
    Mode::Classic => $app->handleOnce(),
    Mode::Worker => $app->runWorkerLoop(),
    Mode::Dispatcher => $app->runDispatcherLoop(),
};
```

## Selección de modo

La clave `mode` en `[http.pool]` selecciona el modo HTTP (por defecto `"dispatcher"`). Defínela explícitamente en `rapira.toml`:

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "public/index.php"
mode = "classic"                      # "classic", "worker" o "dispatcher". Por defecto: "dispatcher".
```

```sh
rapira serve rapira.toml
```

El pool HTTP admite los tres modos. El pool gRPC admite solo `"dispatcher"` y rechaza otros valores al arrancar.

En los modos Worker y Dispatcher, el script de entrada debe iterar sobre las peticiones entrantes. Si un script normal de php-fpm termina antes de aceptar una petición, Rapira contabiliza un fallo de arranque. Consulta [Gestión del pool](/es/docs/process-model#pool-management).

Usa Classic cuando el estado global no pueda persistir entre peticiones. Usa Worker cuando la aplicación lea superglobales y reinicie el estado de la petición limpiamente (consulta [Frameworks](/es/docs/frameworks/)). Un modo se aplica a todo un pool. Los pools HTTP y gRPC pueden usar modos distintos en el mismo servidor. Ejecuta las rutas HTTP incompatibles en una instancia Classic separada.

> [!TIP]
> Empieza con Classic al migrar desde php-fpm. Pasa a Worker tras confirmar que la aplicación reinicia el estado de la petición entre peticiones.

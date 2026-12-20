---
title: Modo Worker
description: "Bucle de worker de Rapira, contrato de handle_request(), estado persistente y errores frecuentes."
---

El modo Worker mantiene inicializada la aplicación PHP en cada hilo worker entre peticiones. El script arranca la aplicación una vez y procesa peticiones en un bucle mientras Rapira rellena las superglobales. A diferencia del [modo Classic](/es/docs/classic), el estado de la aplicación permanece en memoria, por lo que el script del worker debe reiniciar el estado por petición. Consulta [Modos de ejecución](/es/docs/execution-modes) y [Frameworks](/es/docs/frameworks/).

## El bucle persistente

Inicializa la aplicación, define un handler de peticiones y llama a `\Rapira\handle_request()` hasta que `handle_request()` devuelva `false`:

```php
<?php
// worker.php
require __DIR__ . '/vendor/autoload.php';

$app = new App(); // El worker crea este objeto una vez y lo reutiliza.

$handler = static function () use ($app): void {
    header('Content-Type: text/plain');
    http_response_code(200);
    echo $app->handle($_SERVER['REQUEST_URI']);
};

while (\Rapira\handle_request($handler)) {
    gc_collect_cycles();
}
```

Dispatcher es el modo predeterminado. Selecciona el modo Worker con `mode = "worker"` en `[http.pool]` de `rapira.toml`:

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "app/worker.php"
mode = "worker"
```

```sh
rapira serve rapira.toml
```

Consulta [Configuración](/es/docs/configuration#http-pool) para ver todas las claves del pool.

## El contrato de `handle_request()`

`\Rapira\handle_request(callable $handler): bool` se comporta así:

- **Espera sin usar CPU:** Bloquea el hilo worker hasta que llega una petición.
- **Rellena las superglobales:** Rellena `$_GET`, `$_POST`, `$_SERVER`, `$_COOKIE`, `$_FILES` y `$_REQUEST` antes de ejecutar el handler.
- **Llama a `$handler` sin argumentos:** Usa `function (): void` y captura las dependencias con `use`. Rapira ignora cualquier valor de retorno.
- **Envía la salida del handler:** `echo`, `print`, `header()`, `http_response_code()` y `setcookie()` construyen la respuesta. Consulta [HTTP](/es/docs/http).
- **Señala el cierre:** Devuelve `true` tras cada petición y `false` cuando el worker se detiene o reinicia la aplicación. Sal del bucle y del script cuando devuelva `false`.
- **Solo en el bucle de nivel superior:** Llamar a `handle_request()` dentro de su handler, una función de shutdown o un destructor lanza `\Error`.

Después de que cada handler retorne, Rapira ejecuta las funciones de shutdown de la petición, vacía los búferes de salida, cierra la sesión, envía la respuesta y restaura los cambios INI en tiempo de ejecución.

Antes de la primera llamada a `handle_request()`, `$_SERVER` contiene el entorno de arranque y del pool más la ruta del script de entrada, como en el PHP CLI. Consulta [`$_SERVER` antes de la primera petición](/es/docs/execution-modes#server-before-the-first-request).

## Un bucle por worker

Ejecuta un bucle `handle_request()` con un handler enrutador por script de worker. En este ejemplo, el segundo bucle empieza solo después de que el primer bucle `handle_request()` devuelva `false` durante el apagado o el reinicio de la aplicación:

```php
while (\Rapira\handle_request($api)) {
}

// Solo se alcanza durante el apagado.
while (\Rapira\handle_request($web)) {
}
```

## Estado que permanece entre peticiones

Los objetos creados fuera del handler persisten hasta que termina el ciclo de la aplicación, incluidos el autoloader, el contenedor, la configuración, las rutas, las conexiones y las cachés. Los valores creados dentro del handler pertenecen a una petición y se liberan cuando desaparecen sus últimas referencias.

Cada instancia de aplicación comienza en el directorio resuelto del script de entrada, y `chdir()` persiste en las peticiones posteriores de esa instancia de aplicación. Llamar a `proc_open()` sin `$cwd` inicia el proceso hijo en el directorio de arranque del servidor. Pasa `getcwd()` como `$cwd` para usar el directorio de la aplicación.

Abre `php://input` dentro del handler para cada petición. Reutilizar un manejador de una petición anterior o del arranque puede leer el cuerpo equivocado o fallar.

Rapira restaura los cambios INI en tiempo de ejecución hechos durante una petición después de finalizar la respuesta. Esto cubre las llamadas a `ini_set()`, `error_reporting()`, `set_time_limit()`, `set_include_path()` y `session_set_save_handler()` realizadas dentro del handler. Los ajustes INI y las llamadas a `session_set_save_handler()` realizados antes del bucle permanecen activos como línea base del ciclo. Cuando termina el ciclo, PHP restaura esos ajustes a los valores iniciales de `php.ini`. Si una petición aumenta `memory_limit` y mantiene memoria activa por encima de la línea base, el worker se recicla limpiamente tras enviar la respuesta.

> [!WARNING]
> Las propiedades estáticas, los singletons y los registros persisten entre peticiones. Usa el [modo Classic](/es/docs/classic) hasta que tu aplicación reinicie el estado global limpiamente.

## Funciones de shutdown {#shutdown-functions}

Un ciclo del worker abarca desde el inicio hasta la salida del script de entrada. PHP ejecuta una vez al final del ciclo las funciones de shutdown registradas antes del bucle. PHP ejecuta las funciones de shutdown registradas dentro del handler al final de esa petición en el directorio actual de la aplicación.

Al final del ciclo, PHP restaura el directorio guardado antes de ejecutar el script de entrada (normalmente el directorio de arranque del servidor). Después PHP ejecuta los callbacks de shutdown de la inicialización y los destructores finales en orden de registro, seguidos por los callbacks registrados después del bucle. Usa rutas absolutas como `__DIR__ . '/var/last.log'` en el código de shutdown de ciclo.

```php
register_shutdown_function(static function (): void {
    // Se ejecuta una vez cuando termina el ciclo del worker.
});

$handler = static function (): void {
    register_shutdown_function(static function (): void {
        // Se ejecuta al final de esta petición.
    });
};

while (\Rapira\handle_request($handler)) {
}
```

PHP destruye un objeto solo cuando no quedan referencias a él, no automáticamente al final de una petición. Los objetos retenidos fuera del handler ejecutan `__destruct()` una vez cuando termina el ciclo del worker.

Una excepción no capturada en una función de shutdown de la petición invoca el callback de `set_exception_handler()`. Sin él, Rapira registra el error y devuelve `500`, o corta la respuesta si la salida ya comenzó. El bucle del worker continúa, pero PHP omite las demás funciones de shutdown de esa petición.

<section class="faq-section">
<details class="faq-item">
<summary>¿Por qué no se ejecuta después de la primera petición una función de shutdown de la inicialización?</summary>
<div class="faq-answer">

PHP almacena las funciones de shutdown en el estado de la petición y las borra durante el cierre de la petición. En la primera llamada a `handle_request()`, Rapira guarda y elimina los callbacks de inicialización para que cada petición ejecute solo sus propios callbacks. Al final del ciclo, Rapira restaura los callbacks guardados más los registrados después del bucle.

</div>
</details>
</section>

## Streaming y respuestas grandes {#large-responses}

El modo Worker almacena en búfer una respuesta sin `flush()` en memoria hasta que el handler retorna o llama a `rapira_finish_request()`, con un límite de 1 GiB. Llama a `flush()` para enviar las cabeceras de inmediato y transmitir fragmentos sin alcanzar el límite de 1 GiB. Activar `ob_implicit_flush(true)` vacía la salida después de cada escritura.

```php
<?php
// stream-worker.php
$handler = static function (): void {
    header('Content-Type: text/event-stream');
    header('Cache-Control: no-cache');

    for ($i = 1; $i <= 3; $i++) {
        echo "data: event {$i}\n\n";
        flush();
        sleep(1);
    }
};

while (\Rapira\handle_request($handler)) {
}
```

Cuando el almacenamiento en búfer de salida de PHP esté activo (`ob_start()`), llama a `ob_flush()` antes de `flush()`. Si el cliente se desconecta durante el streaming, Rapira termina solo la petición actual y mantiene activo el bucle del worker salvo que esté configurado `ignore_user_abort(true)`. Para transmitir archivos sin copias (`Exchange::sendFile()`), usa el [modo Dispatcher](/es/docs/dispatcher#send-a-file) o una cabecera de proxy inverso como `X-Accel-Redirect`. Consulta [Transmisión de la respuesta](/es/docs/http#response-transmission).

## Solo en modo Worker

`\Rapira\handle_request()` lanza `Rapira\Exception\NotInWorkerModeError` en los modos Classic y Dispatcher. Todas las clases de excepción de Rapira implementan `Rapira\Exception\RapiraThrowable`. Los errores de uso como las llamadas anidadas a `handle_request()` lanzan `\Error` o `\ValueError` simples, que `catch (RapiraThrowable)` no captura.

Usa `\Rapira\get_mode()` en scripts que admitan múltiples modos. Consulta [Leer el modo en tiempo de ejecución](/es/docs/execution-modes#reading-the-mode-at-runtime).

## Problemas frecuentes

- **Estado de petición filtrado:** Reinicia dentro del handler los arrays estáticos crecientes, los objetos de petición guardados en singletons y el contexto por usuario en loggers. Configura `http.pool.max_requests` para reciclar cada instancia de aplicación cada `max_requests` a `1.5 × max_requests` peticiones y acotar las fugas de memoria.
- **Ciclos de referencias sin recoger:** El conteo de referencias libera los objetos acíclicos al instante, mientras los grafos cíclicos esperan al recolector de ciclos. Llamar a `gc_collect_cycles()` entre peticiones mantiene predecible el momento de recolección.
- **Peticiones bloqueadas:** Configura `http.pool.request_terminate_timeout_secs` para interrumpir PHP y despertar escrituras de respuesta bloqueadas cuando una petición supera el límite. Consulta [Gestión del pool](/es/docs/process-model#pool-management) para ver el período de gracia del watchdog y el código de salida `124`.
- **Arranques fallidos:** Si el script termina antes de llamar a `handle_request()`, Rapira reintenta con espera progresiva. Tras alcanzar `http.pool.max_boot_failures` (por defecto `5`) antes de atender cualquier petición, Rapira sale con código `70`. Consulta [Gestión del pool](/es/docs/process-model#pool-management).
- **Excepciones no capturadas frente a errores fatales:** Una excepción no capturada en el handler invoca `set_exception_handler()` o devuelve `500` (o corta una respuesta ya iniciada) sin terminar el bucle. `exit()` y `die()` terminan solo la petición actual y envían la salida acumulada. Un error fatal termina el script y lo reinicia limpiamente.
- **Trabajo posterior a la respuesta:** Llama a [`rapira_finish_request()`](/es/docs/http#finishing-the-response-early) para enviar la respuesta antes de ejecutar tareas posteriores a la respuesta.

## Inspeccionar objetos vivos {#object-inspection}

Usa dos funciones de runtime para inspeccionar objetos retenidos en los modos Worker y Dispatcher:

- `\Rapira\count_objects(): array` devuelve `array<class-string, int<1, max>>` con los objetos vivos en el proceso por clase sin añadir referencias fuertes.
- `\Rapira\get_objects(array $classes = []): \WeakMap` devuelve un `\WeakMap<object, null>` con los objetos vivos, filtrado opcionalmente por nombres de clase o interfaz mediante `instanceof` sin activar el autoloading.

```php
$counts = \Rapira\count_objects();
\Rapira\log('live objects', \Rapira\LogLevel::Debug, [
    'orders' => $counts[App\Order::class] ?? 0,
]);

$leaked = \Rapira\get_objects([App\Order::class]);
foreach ($leaked as $order => $_) {
    // Inspecciona las instancias retenidas de forma débil sin impedir la recolección.
}
```

Ambas funciones incluyen objetos en ciclos de referencias no recogidos hasta que PHP los recolecta. Pasar un elemento que no sea cadena en `$classes` lanza `\TypeError`.

## Stubs para el IDE

Añade [`rapira.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira.stub.php) y [`rapira_exception.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira_exception.stub.php) a tu proyecto para obtener autocompletado de tipos en el IDE.

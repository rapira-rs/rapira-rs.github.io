---
title: Modelo de procesos
description: La arquitectura de proceso único de Rapira, los hilos worker de PHP ZTS, el tamaño del pool, el reciclaje, el watchdog y las señales.
---

Rapira ejecuta un único proceso del servidor para todos los protocolos activados. El proceso es dueño de las escuchas, el motor PHP inicializado, el pidfile y un pool de hilos worker de PHP thread-safe (ZTS) por protocolo activado. Cada pool tiene una cola acotada y un número fijo de hilos worker.

HTTP y [gRPC](/es/docs/grpc) ejecutan escuchas, scripts de entrada, colas y pools separados (`[http.pool]` y `[grpc.pool]`). En modo Dispatcher, cada hilo worker puede mantener hasta 128 unidades concurrentes. El pool gRPC usa siempre el modo Dispatcher.

Cuando `[observability]` está configurado, Rapira inicia un hilo dedicado sin PHP (`rapira-obs`) dentro del mismo proceso. Las recargas no le afectan. Consulta [Métricas y comprobaciones de estado](/es/docs/observability).

Este modelo de hilos de proceso único es idéntico en los modos [Classic](/es/docs/classic), [Worker](/es/docs/worker) y [Dispatcher](/es/docs/dispatcher); `http.pool.mode` cambia solo cómo ejecuta PHP un hilo worker. Consulta [Modos de ejecución](/es/docs/execution-modes).

## Servidor y workers

El arranque sigue este orden:

1. **Validar la configuración.** El arranque falla con claves, rutas o valores no válidos.
2. **Enlazar las escuchas.** Los conflictos de puerto o socket fallan antes de inicializar PHP.
3. **Inicializar PHP una vez.** El hilo principal ejecuta `MINIT` y crea la memoria compartida de OPcache.
4. **Iniciar runtimes de E/S e hilos worker.** Cada pool crea sus hilos worker de PHP configurados.

{{< process-diagram server_title="proceso servidor" server_sub="hilo principal · señales · MINIT" io_label="shards de E/S HTTP (1..=16) / runtime de E/S asíncrono compartido" queue_label="cola del pool" worker_label="hilo worker PHP" pull_label="pull" >}}

El plugin HTTP ejecuta shards de E/S dedicados de un solo hilo (uno por CPU, limitado de `1` a `16`). El plugin gRPC y los plugins de cliente asíncronos (como el [driver clave-valor](/es/docs/kv/) `redis`) comparten un runtime de E/S multihilo (un hilo por CPU). Cada hilo worker de PHP extrae unidades de la cola de su pool.

Cada hilo worker de PHP tiene su propio directorio de trabajo y capa `putenv()` local al hilo. Todos los hilos comparten el ID de proceso, la tabla de descriptores de archivos, `umask()` y `setlocale()`. Al apagar, el hilo principal ejecuta el cierre de módulos PHP (`MSHUTDOWN`) después de que terminen todos los hilos worker.

## Gestión del pool {#pool-management}

- **Fallos de arranque:** En los modos Worker y Dispatcher, salir antes de aceptar una unidad cuenta como un arranque fallido. El retardo de reintento empieza en `500` ms, se duplica en cada fallo consecutivo y tiene un tope de `5` segundos. Las unidades entrantes durante la espera no disparan un arranque temprano. Mientras ningún worker del pool esté listo, las unidades en cola reciben HTTP `503` o gRPC `UNAVAILABLE`. Cualquier arranque correcto reinicia el contador y el retardo.
- **Parada por fallo de arranque:** `max_boot_failures` limita los arranques fallidos consecutivos (por defecto `5`; `0` desactiva). Alcanzar el límite antes de que el pool atienda ninguna unidad termina el servidor con código `70`. Una vez que el pool ha atendido una unidad, los workers fallidos siguen reintentando con espera en lugar de detener el servidor.
- **Reciclaje de la aplicación:** En los modos Worker y Dispatcher, `max_requests` limita las unidades por instancia de aplicación. Cada worker recicla su aplicación en el mismo hilo tras una cuenta aleatoria de hasta `1.5 × max_requests` para evitar reciclajes simultáneos. Escuchas, conexiones y unidades en cola permanecen intactas. El modo Classic ignora esta clave.
- **Watchdog de timeout de petición:** `request_terminate_timeout_secs` define un límite de reloj de pared por unidad. Al límite, el watchdog interrumpe PHP y despierta escrituras de respuesta bloqueadas (la E/S nativa bloqueante puede seguir esperando, así que fija también timeouts de socket y base de datos). Cinco segundos después, Rapira registra una vez un worker que sigue bloqueado mientras sus pares siguen atendiendo. Rapira sale con código `124` solo si todos los workers de un pool permanecen bloqueados pasado el período de gracia.
- **Señal del watchdog (`SIGRTMAX`):** En plataformas con `SIGRTMAX`, un watchdog activado la reserva al arrancar. El arranque falla si el hilo principal bloquea, maneja o ignora `SIGRTMAX`. Deja `SIGRTMAX` libre en aplicaciones y extensiones. macOS y Windows usan indicadores de interrupción de PHP sin una señal nativa de despertar.
- **Temporizadores de ejecución (`execution_clock`):** En Linux con temporizadores PHP por hilo, `max_execution_time` usa tiempo de reloj de pared por defecto y se pausa mientras espera trabajo o espacio en el stream de respuesta. Establece `execution_clock = "cpu"` para contar solo el tiempo de CPU del hilo worker, excluyendo `sleep()` y esperas de base de datos. Windows usa temporizadores de reloj de pared e ignora `"cpu"`. Cuando no hay temporizadores por hilo disponibles en pools multiworker, Rapira fija `max_execution_time=0` y `max_input_time=-1` mientras `request_terminate_timeout_secs` sigue aplicando.

## Tamaño del pool

Tanto `http.pool.workers` como `grpc.pool.workers` usan por defecto un hilo worker por CPU disponible (respetando los límites de CPU de contenedores). En los modos Classic y Worker, cada worker procesa una petición a la vez. En modo Dispatcher, cada hilo worker puede mantener hasta 128 unidades concurrentes mediante PHP Fibers. Cargas limitadas por E/S suelen beneficiarse de más workers que núcleos de CPU, mientras que cargas limitadas por CPU normalmente no.

El número de workers se mantiene fijo mientras el servidor está en marcha. Escala la capacidad horizontalmente ejecutando más instancias de Rapira. Consulta [Configuración](/es/docs/configuration#http-pool).

## Señales {#signals}

En Linux y macOS, envía señales al proceso `rapira` (define `server.pidfile` para scripts). En Windows, `Ctrl-C` y `Ctrl-Break` desencadenan la parada controlada (un segundo evento fuerza la salida `130`), y `SIGUSR1`, `SIGUSR2` y `SIGHUP` no existen:

| Señal | Acción del servidor |
| --- | --- |
| `SIGTERM`, `SIGINT` | Cierra escuchas, drena conexiones y detiene workers. Una segunda señal fuerza salida `130`. |
| `SIGQUIT` | Realiza el mismo drenaje y parada. Un segundo `SIGQUIT` no tiene efecto. |
| `SIGUSR2`, `SIGHUP` | Recarga la aplicación en cada worker de cada pool. |
| `SIGUSR1` | Registra el estado de los pools y workers. |

```bash
kill -USR2 "$(cat /run/rapira.pid)"   # Recargar la aplicación en cada worker.
kill -USR1 "$(cat /run/rapira.pid)"   # Registrar estado del pool.
kill -TERM "$(cat /run/rapira.pid)"   # Drenar conexiones y detener.
```

### Parada

Con `SIGTERM`, `SIGINT`, `SIGQUIT` (o `Ctrl-C` / `Ctrl-Break` en Windows), Rapira deja de aceptar nuevas conexiones. Drena las conexiones abiertas durante `[server].stop_timeout_secs - 5` segundos (o la mitad del timeout si es menor de 10 segundos). El valor predeterminado de `30` segundos da 25 segundos de drenaje y 5 segundos para el cierre de PHP. Después de que los workers de PHP se detengan, Rapira drena las operaciones `Future` de segundo plano en curso, apaga los [almacenamientos clave-valor](/es/docs/kv/#logging-and-shutdown) y vacía los spans almacenados en búfer de [OpenTelemetry](/es/docs/opentelemetry/#monitoring) dentro del presupuesto restante de `stop_timeout_secs`.

Si el timeout de parada expira, Rapira sale inmediatamente (código `0` para una parada del operador, o `1` tras un fallo de escucha). Consulta [Códigos de salida](/es/docs/cli#exit-codes).

### Una recarga reinicia las aplicaciones {#a-reload-restarts-the-apps}

En Linux y macOS, `SIGUSR2` o `SIGHUP` recicla la aplicación en cada hilo worker. Antes de reiniciar el script de entrada, cada worker resuelve enlaces simbólicos en la ruta del script. Después vacía la caché realpath de PHP y entra en el directorio resuelto. Escuchas, conexiones y unidades en cola permanecen abiertas.

El modo Classic recoge archivos modificados sin recarga salvo que definas `opcache.validate_timestamps = 0`. Todos los modos requieren una recarga tras cambiar un enlace simbólico en la ruta del script de entrada. Los modos Worker y Dispatcher mantienen el código en memoria, por lo que hay que recargar después de cada despliegue. Consulta [En producción](/es/docs/deployment#zero-downtime-deploys).

Una recarga ejecuta `opcache_reset()` en un worker mientras sus pares esperan, cargando el código nuevo incluso con `opcache.validate_timestamps = 0` (`opcache_get_status()['manual_restarts']` aumenta). Cuando defines `opcache.restrict_api`, las recargas no reinician OPcache; reinicia Rapira tras cada despliegue si `opcache.validate_timestamps = 0`. Con `opcache.file_cache` y `opcache.validate_timestamps = 0`, limpia la caché de archivos antes de recargar o reiniciar; consulta [En producción](/es/docs/deployment#zero-downtime-deploys).

Rapira ignora señales de recarga durante el apagado.

> [!NOTE]
> Una recarga recicla aplicaciones PHP sin reiniciar el proceso del servidor. Reinicia Rapira para aplicar cambios en el binario, en un paquete `/app` VFS incrustado, `rapira.toml`, `php.ini`, `grpc.descriptor_set`, `grpc.auth.tokens_file` o archivos de `opcache.preload`. Consulta [Empaquetar una aplicación](/es/docs/packing#php-ini-opcache).

Si código PHP llama a `opcache_reset()` o OPcache se llena, OPcache programa un reinicio y Rapira recarga cada pool con una advertencia. Rapira fija `opcache.force_restart_timeout` en `0` por defecto (anulable en `php.ini`). Mantenlo en `0` para que OPcache no mate workers activos durante un reinicio.

### Escribir estado en el registro

`SIGUSR1` registra el estado de pools y workers en el target `rapira` con nivel `info`:

```text
pool=http workers=4 pending=0 failed_on_full_queue=0 refused=0
pool=http worker=0 state=idle handled=1500 errors=2 recycles=0 last_activity_ms=42100
```

| Estado | Significado |
| --- | --- |
| `starting` | La aplicación aún no ha arrancado o su último arranque falló. |
| `idle` | Esperando trabajo. |
| `active` | Procesando una unidad. |
| `draining` | Terminando trabajo antes de detenerse. |

`recycles` cuenta los reciclajes de aplicación en ese hilo worker (por `max_requests`, errores fatales o recargas).

> [!TIP]
> Como el nivel de registro predeterminado es `error`, define `rapira = "info"` bajo `[log.targets]` para ver la salida de estado de `SIGUSR1`. Consulta [Registros](/es/docs/logging).

<section class="faq-section">
<details class="faq-item">
<summary>¿Usa Rapira transparent huge pages?</summary>
<div class="faq-answer">

No. En Linux, Rapira desactiva las transparent huge pages para su proceso antes de que PHP arranque, y los procesos hijos heredan ese ajuste. `USE_ZEND_ALLOC_HUGE_PAGES=1` y `opcache.huge_code_pages` no reciben transparent huge pages, aunque pueden usar huge pages explícitas reservadas con `vm.nr_hugepages`.

</div>
</details>
<details class="faq-item">
<summary>¿Cómo gestiona Rapira el límite de descriptores de archivos abiertos?</summary>
<div class="faq-answer">

En Linux y macOS, `rapira serve` y los paquetes incrustados suben el límite blando `RLIMIT_NOFILE` hacia el límite duro al arrancar. La subida automática se detiene en `524288`, y Rapira nunca reduce un límite blando mayor. `rapira php` y `rapira pack` mantienen el límite heredado del shell. En macOS, el kernel sigue aplicando `kern.maxfilesperproc` a los descriptores abiertos. Sube el límite duro en systemd o en tu runtime de contenedores cuando los sockets de cliente y los workers de PHP necesiten más descriptores.

</div>
</details>
<details class="faq-item">
<summary>¿Puede Rapira ejecutarse como PID 1 en un contenedor?</summary>
<div class="faq-answer">

No cuando PHP lanza procesos hijos. Ejecuta los contenedores con `docker run --init` para que un proceso init recoja los procesos hijos finalizados.

</div>
</details>
</section>

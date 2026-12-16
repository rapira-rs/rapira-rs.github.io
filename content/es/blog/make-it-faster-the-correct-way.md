---
title: "'Hazlo más rápido' de la forma correcta"
date: 2026-12-08
description: "Cómo detectamos y corregimos cuellos de botella reales de rendimiento en Rapira mediante fijación de CPU, compilaciones release con frame pointers, perf, flamegraphs, un entorno de benchmark multi-VM y PGO."
author: Rapira Team
image: /blog/make-it-faster-the-correct-way/preview.jpg
imageDark: /blog/make-it-faster-the-correct-way/preview-dark.jpg
---

Pedirle a un ingeniero o a un agente de IA que "lo haga más rápido" suele generar ruido. Sin mediciones, adivinas adónde va el tiempo de CPU. Añades cachés especulativas, reescribes reservas de memoria en código frío y ejecutas una sola prueba en un portátil sin fijación de núcleos.

La optimización real sigue un ciclo estricto. Primero, aísla el hardware y reproduce la carga de trabajo. Luego, perfila un binario optimizado con símbolos y analiza los contadores y los flamegraphs. Por último, corrige únicamente lo que demuestra el perfil y verifica el cambio frente al ruido medido.

Veamos una regresión real de nuestro panel de benchmarks. En la [PR #355](https://github.com/rapira-rs/rapira/pull/355), añadimos contención de enlaces simbólicos al [servicio de archivos estáticos](/es/docs/static-files/). Todas las pruebas unitarias y de extremo a extremo pasaron. Tras la fusión, [rapira.rs/benchmarks](https://rapira.rs/benchmarks/) marcó una caída en rojo en `hello-rapira-dispatcher-static`. La capacidad cayó un `36.15%`, de `359,801` a `229,716 req/s`, y la latencia `p99` subió un `31.17%`, de `2.75 ms` a `3.61 ms`. Mientras tanto, `hello-rapira-dispatcher` sin middleware de archivos estáticos varió un `+0.81%`, dentro de nuestro umbral de ruido del `2.5%`.

{{< static-regression-chart title="Capacidad de hello-rapira-dispatcher-static vs 2aa0751" y_axis="Delta de capacidad (%)" noise_label="Banda de ruido A/A (+-2.5%)" reg_title="PR #355 (-36.15%)" reg_sub="canonicalize() en cada fallo" fix_title="PR #415 (+22.44%)" fix_sub="sonda metadata + caché raíz" >}}

El panel ya aislaba el cambio a un único middleware en los fallos de caché. Ambos objetivos `hello` llaman a `GET /?name=you` y ejecutan el mismo script PHP. Solo el middleware `[http.static]` diferenciaba ambos escenarios. Este es el flujo de trabajo de ingeniería exacto que transformó esa regresión del `-36.15%` en una mejora del `+22.44%` sobre la línea base.

## Fija los procesos en núcleos de CPU disjuntos

Los benchmarks sin fijación de núcleos en un único host suelen producir cifras imposibles. Cuando el servidor y el generador de carga comparten núcleos, los hilos compiten por el tiempo de CPU y migran entre complejos de caché L3 (CCD). Cada migración entre CCD invalida líneas de caché locales y genera una gran varianza del planificador.

Nos encontramos con un caso de manual al hacer benchmarks de spans de host de OpenTelemetry en un huésped KVM de 32 vCPU respaldado por un AMD Ryzen 9 9950X3D. Probamos un dispatcher HTTP de 4 workers (`wrk -t4 -c64`, 5 s de calentamiento, 10 s de ejecución) en tres modos: trazado desactivado, `always_off` y `always_on`. Sin fijación de núcleos, registrar y exportar `56.5 MB` de spans parecía entre un `12%` y un `14%` más rápido que desactivar el trazado por completo. Incluso al invertir el orden de ejecución desde `always_on` de vuelta a `disabled` se mantuvo el orden invertido.

| Modo | Sin fijar directo (`a -> b -> c`) | Sin fijar inverso (`c -> b -> a`) | Fijado (`0-7` frente a `19,20,25-30`) | Delta fijado | `p99` fijado |
| --- | ---: | ---: | ---: | ---: | --- |
| OTel desactivado (`a`) | 382,276 req/s | 390,340 req/s | 575,417 req/s | 0.00% | 484 / 460 us |
| `always_off` (`b`) | 406,691 req/s | 412,344 req/s | 560,268 req/s | -2.63% | 699 / 671 us |
| `always_on` (`c`) | 437,198 req/s | 431,951 req/s | 516,811 req/s | -10.18% | 1.01 / 1.11 ms |

El huésped KVM ocultaba la topología de caché L3 de doble CCD del Ryzen 9 9950X3D físico. Las migraciones entre vCPU redujeron el rendimiento base en aproximadamente un `32%` y ocultaron el coste por petición del trazado. Fijar `rapira` y el colector OTLP local a las vCPU `0-7` y `wrk` a las vCPU inactivas disjuntas `19,20,25-30` resolvió ambos problemas. El rendimiento base subió a `575,417 req/s` y volvió el orden real de coste con una dispersión entre rondas inferior al `1%`.

Sigue cuatro reglas cuando ejecutes benchmarks localmente en un mismo host:

- **Comprueba primero la carga del host:** Inspecciona `/proc/stat` o `mpstat -P ALL` para excluir núcleos ruidosos usados por otros procesos.
- **Separa los núcleos del servidor y del cliente:** Usa `taskset -c` para colocar el servidor y el cliente en núcleos disjuntos.
- **Verifica el margen del cliente:** Confirma que el generador de carga no se satura. Herramientas como `ghz` y `k6` consumen aproximadamente 4x la CPU de Rapira por cada llamada gRPC.
- **Alterna el orden de ejecución y haz pruebas A/A:** Ejecuta pares `A -> B -> B -> A` en la misma configuración. Mide primero `A` frente a `A` para conocer tu umbral de ruido.

Con la fijación de núcleos en marcha, reprodujimos localmente la regresión de la PR #355 (`workers = 2`, PHP `8.6.1-dev` ZTS). Fijamos `rapira` a los núcleos `0-7` y ejecutamos `wrk -t8 -c256 -d10s --latency` desde los núcleos `8-15`:

```bash
taskset -c 0-7 ./rapira serve static.toml &
taskset -c 8-15 wrk -t8 -c256 -d10s --latency 'http://127.0.0.1:8080/?name=you'
```

En `GET /?name=you`, el rendimiento cayó de `578,608 req/s` (`#354`) a `316,165 req/s` (`#355`, `-45.4%`). En `GET /nonexistent?name=you`, el rendimiento cayó de `456,339 req/s` a `297,125 req/s` (`-34.9%`). Los aciertos de archivos en caché sobre `/expect.txt` se mantuvieron rápidos (`799,307` frente a `810,359 req/s`), y desactivar `[http.static]` no mostró cambios (`734,686` frente a `734,296 req/s`).

## Compila un binario release con símbolos y frame pointers

Nunca optimices a partir de una compilación debug `-O0` sin optimizar. Las compilaciones debug omiten el inlining de funciones, mantienen desenrolladas las máquinas de estados de los iteradores y añaden comprobaciones de desbordamiento de enteros. Los puntos calientes de un binario debug suelen desaparecer en modo release, mientras que los cuellos de botella reales permanecen ocultos.

En su lugar, compila tu perfil release exacto con información de depuración DWARF y frame pointers activados. Para Rapira (`lto = "thin"`, `codegen-units = 1` en `Cargo.toml`), ejecuta:

```bash
CARGO_PROFILE_RELEASE_DEBUG=true \
RUSTFLAGS="--cfg tokio_unstable -C force-frame-pointers=yes" \
cargo build --release --bin rapira
```

> [!NOTE]
> **Por qué `--cfg tokio_unstable` está en `RUSTFLAGS`**
>
> `--cfg tokio_unstable` no es una flag de perfilado ni de pruebas. Es la flag de compilación estándar de Rapira en compilaciones locales, CI y binarios de lanzamiento. Rapira activa la característica `io-uring` de Tokio en `Cargo.toml` para que las lecturas de archivos con `tokio::fs` puedan usar `io_uring` en Linux cuando el kernel lo permite. Tokio exige `--cfg tokio_unstable` para `io-uring`, así que mantenla cuando definas un `RUSTFLAGS` personalizado. Solo `CARGO_PROFILE_RELEASE_DEBUG=true` y `-C force-frame-pointers=yes` son flags de perfilado aquí. Consulta [Compilar desde el código](/es/docs/intro/build-from-source/) para ver las flags de compilación estándar.

La misma regla se aplica a cada biblioteca compartida nativa (`.so`) que tu proceso enlaza o carga en tiempo de ejecución. Si alguna biblioteca `.so` omite los símbolos de depuración o los frame pointers, las pilas de llamadas se detienen en marcos desconocidos cuando la ejecución entra en ella. Las dependencias nativas `.so` necesitan `-O2 -g -fno-omit-frame-pointer`, o símbolos `debuginfod` coincidentes en distribuciones que conservan frame pointers. En `x86_64`, confirma los frame pointers en cualquier `.so` revisando el prólogo desensamblado de una función en busca de `push %rbp; mov %rsp,%rbp`.

En Rapira, `libphp.so` es nuestro caso concreto de esta regla, así que inspeccionamos `execute_ex` para mantener completas las pilas de los workers de PHP. Cuando perfiles mediante `rapira-rs/benchmarks`, pasa `FRAME_POINTERS=1` para añadir `-C force-frame-pointers=yes` a las compilaciones del servidor.

Los frame pointers resuelven dos trampas habituales de perfilado que observamos en binarios Rust con thin-LTO:

- **Evita `--call-graph=dwarf` con thin LTO:** Con `lto = "thin"` y `codegen-units = 1`, el desenrollado DWARF se detenía en el primer marco de Rust. El desenrollado por frame pointers (`--call-graph=fp`) resolvió limpiamente el `99.9%` de las pilas.
- **Usa `--no-inline` con `perf script`:** La expansión sintética de funciones inline en binarios LTO introduce cadenas engañosas de `drop` y conteo de referencias.

Usa la compilación con frame pointers para encontrar los puntos calientes. Confirma las variaciones finales de rendimiento en una compilación release normal.

## Inspecciona contadores de hardware y perfiles de CPU con perf

Empieza por `perf stat` antes de abrir un árbol de llamadas. Los contadores de hardware muestran si una ralentización proviene de instrucciones adicionales, fallos de caché, fallos de predicción de saltos o cambios de contexto del planificador.

> [!WARNING]
> **Huéspedes KVM: cuidado con las trampas de hipervisor en `perf -p` por PID**
>
> Dentro de un huésped KVM, `perf stat -p <pid>` dispara trampas de hipervisor `amd_pmu_v2_enable_all` (`native_write_msr`) en cada cambio de `futex` y `epoll`. En nuestras pruebas de OpenTelemetry, la monitorización por PID redujo el rendimiento en aproximadamente un `64%` (`~206k req/s` plano entre modos). Cuando el servidor permanece fijado a los núcleos `0-7`, monitoriza esos núcleos con `-C 0-7` en lugar de `-p <pid>`. La monitorización global de CPU eliminó las trampas, restauró el rendimiento a `551.6k req/s`, mantuvo los contadores al `100.0%` y no perdió ninguna muestra.

Ejecuta `perf stat` y `perf record` sobre los núcleos fijados del servidor durante una carga estable:

```bash
# 1. Mide los contadores de hardware en los núcleos fijados del servidor 0-7
perf stat -C 0-7 -e cycles,instructions,cache-references,cache-misses,branches,branch-misses,context-switches -- sleep 8

# 2. Muestrea pilas de llamadas de CPU con frame pointers
perf record -C 0-7 -F 499 --call-graph=fp -o pr355.perf.data -- sleep 8

# 3. Imprime los principales árboles inclusivos de llamadas y compara dos capturas
perf report -i pr355.perf.data --stdio --no-inline --percent-limit 1
perf diff pre-static.perf.data pr355.perf.data
```

Esto es lo que imprimió `perf stat` en `GET /?name=you` y `GET /nonexistent?name=you` antes y después del commit `eed58801`:

| Compilación | Endpoint | Req/s | Ciclos/req | Instr./req | IPC | Saltos/req | % fallos caché |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `pre-static` (`13855cc0`) | `/?name=you` | 426,085 | 63,152 | 44,270 | 0.70 | 8,715 | 6.45% |
| `eed58801` | `/?name=you` | 260,093 | 124,394 (+97%) | 121,934 (+175%) | 0.98 | 24,758 (+184%) | 2.84% |
| `pre-static` (`13855cc0`) | `/nonexistent?name=you` | 338,918 | 80,564 | 58,828 | 0.73 | 11,711 | 6.43% |
| `eed58801` | `/nonexistent?name=you` | 244,530 | 126,670 (+57%) | 123,331 (+110%) | 0.97 | 24,850 (+112%) | 2.81% |

Fíjate en la trampa de los contadores aquí. Las instrucciones por ciclo (IPC) subieron de `0.70` a `0.98`, y el porcentaje de fallos de caché cayó a la mitad. Eso ocurrió porque la CPU ejecutaba un bucle compacto de llamadas al sistema favorable a la caché tres veces más largo por petición. Divide siempre los ciclos y las instrucciones entre las peticiones completadas en lugar de fiarte del IPC o de las tasas de fallo en bruto.

Después, `perf report --stdio` mostró por qué se duplicaron los ciclos por petición. El tiempo dentro de `StaticFiles::on_request` saltó del `13.32%` al `44.86%` del total de muestras (`32,603` muestras en `eed58801`). Casi todo ese crecimiento se concentraba en una sola cadena de llamadas: `CachingBackend::resolve_allowed` (`38.13%`), `std::sys::fs::unix::canonicalize` (`36.19%`), `libc::__readlink` (`34.19%`) y `__x64_sys_readlink` en el kernel (`24.17%`).

Ejecutar `strace` sobre una sola petición explicó el recuento exacto de syscalls. En Linux, `realpath()` de glibc ejecuta una syscall `readlink()` por cada componente de ruta desde `/` hasta la hoja. Antes de `eed58801`, `GET /?name=you` ejecutaba una syscall `statx` sobre el directorio raíz estático. El commit `eed58801` llamaba a `std::fs::canonicalize()` tanto sobre la ruta destino como sobre `self.root` antes de comprobar si la ruta existía o era un directorio. Eso convirtió una syscall `statx` en `18 readlink` más `1 statx` syscalls en local (10 `readlink` en la ruta más corta de CI). En `/nonexistent?name=you`, `ServeDir` de `tower-http` oculta `NotFound` durante `is_dir()` y aun así llama a `open()`, produciendo `20 readlink` syscalls por cada fallo.

## Analiza los flamegraphs

Las tablas de texto de `perf report` muestran los principales llamadores, mientras que los flamegraphs exponen todo el presupuesto de CPU en una sola pantalla. Convierte la salida de `perf script --no-inline` en un flamegraph SVG con las herramientas `FlameGraph` de Brendan Gregg, o carga las pilas plegadas en `go tool pprof`:

```bash
# Flamegraph de una sola captura
perf script -i pr355.perf.data --no-inline | stackcollapse-perf.pl | flamegraph.pl --minwidth 0.5 > pr355.svg

# Flamegraph diferencial (rojo = regresión, azul = mejora)
difffolded.pl pre-static.folded pr355.folded | flamegraph.pl > diff.svg
```

{{< flamegraph-diagram title="Flamegraph PR #355: GET /?name=you (32,603 muestras, núcleos 0-7)" y_axis="Profundidad de pila" x_axis="Proporción del total de muestras de CPU (no tiempo real)" all_label="todo (32,603 muestras, núcleos 0-7)" io_label="rapira-io-* (shards E/S HTTP, ~78%)" php_label="rapira-http-* (~22%)" tcp_label="hyper / tokio / kernel TCP (~33%)" plateau_title="Meseta superior = foco en hoja" plateau_sub="18 syscalls readlink() por fallo" side_title="Costes secundarios de fallo" side_sub="statx (2.5%) + RwLock::write (1.2%)" >}}

Lee un flamegraph siguiendo cuatro reglas:

- **La anchura muestra proporción de CPU, no tiempo:** El eje X ordena alfabéticamente los marcos hermanos y escala la anchura según el número de muestras. Una caja más ancha consume más CPU.
- **La altura muestra profundidad de pila:** Las cajas inferiores son raíces de hilo (como `rapira-io-*` y `rapira-http-*` en Rapira), y las pilas hacia arriba llevan al código hoja activo.
- **Busca mesetas superiores anchas:** Una barra superior ancha como `__x64_sys_readlink` quema CPU directamente. Traza hacia abajo para ver por qué la ejecuta el llamador.
- **Separa grupos de hilos y compara diferencias:** Inspecciona los hilos de E/S por separado de los hilos worker (en Rapira, los shards `rapira-io-*` frente a los workers PHP `rapira-http-*`). Los flamegraphs diferenciales destacan las regresiones en rojo y las mejoras en azul.

Leer toda la anchura de `StaticFiles::on_request` también reveló tres costes secundarios por fallo que las conjeturas nunca encuentran:

- **Bloqueos de escritura incondicionales:** `CachingBackend` adquiría `RwLock<Store>::write()` en cada fallo de caché incluso para claves ausentes, con un coste del `1.16%` al `1.64%` de CPU.
- **Reserva en heap antes de comprobar el fallo:** `CachingBackend::open()` reservaba `Box::pin(self.clone().fill(path))` y clonaba tres manejadores `Arc` antes de comprobar el disco.
- **Sondeos redundantes de directorio:** `StaticFiles::eligible()` reenviaba `/` y URL terminadas en barra a `ServeDir`, aunque `append_index_html_on_directories(false)` nunca sirve índices de directorio.

## Corrige solo lo que demostró el perfil

En la [PR #415](https://github.com/rapira-rs/rapira/pull/415), atacamos únicamente los cuatro cuellos de botella mostrados en el perfil manteniendo la contención estricta de enlaces simbólicos:

- **Sondea metadatos antes de `canonicalize()`:** Llama a `std::fs::metadata()` antes de `resolve_allowed()` para que las rutas ausentes y los directorios omitan `canonicalize()`. Los archivos regulares siguen comprobando la contención de enlaces simbólicos.
- **Omite bloqueos de escritura y `Box::pin` en fallos:** Las entradas ausentes retornan bajo el bloqueo de lectura mediante `CachingOpenFuture::Ready`. Los fallos nunca toman `RwLock::write()` ni crean un futuro en heap.
- **Rechaza rápido URL terminadas en barra:** `StaticFiles::eligible()` rechaza las rutas terminadas en `/` antes de tocar `ServeDir`.
- **Cachea la raíz canónica por identidad de inodo:** `Store` cachea `canon_root` por `(dev, ino)` con un TTL de 1 segundo, y lo refresca de inmediato ante cambios de enlaces simbólicos.

Tanto las ejecuciones locales fijadas (2 workers) como el entorno completo de benchmarks de CI verificaron la corrección:

| Entorno y caso | Antes de corregir (`PR #355`) | Después de corregir (`PR #415`) | vs línea base previa a #355 |
| --- | ---: | ---: | ---: |
| Local fijado `GET /?name=you` | 316,165 req/s | 720,869 req/s | +24.6% (vs 578,608) |
| Local fijado `GET /nonexistent?name=you` | 297,125 req/s | 558,834 req/s | +22.5% (vs 456,339) |
| CI `hello-rapira-dispatcher-static` cap | 229,716 req/s | 451,472 req/s | +22.44% (vs 2aa0751) |
| CI `hello-rapira-dispatcher-static` p99 | 3,611 us | 2,795 us | -1.81% (vs 2aa0751) |

Eso convirtió una regresión en rojo del `-36.15%` en [rapira.rs/benchmarks](https://rapira.rs/benchmarks/) en una mejora en verde del `+22.44%`, y `web-rapira-dispatcher` volvió al rango de ruido (`-0.66%`).

## Por qué usamos dos servidores generadores de carga y un servidor Rapira

Las pruebas con `taskset` en un único host aíslan regresiones rápido durante el desarrollo. Sin embargo, las pilas de loopback en localhost siguen difiriendo del tráfico TCP real entre varios hosts. En [`rapira-rs/benchmarks`](https://github.com/rapira-rs/benchmarks), automatizamos ejecuciones A/B nocturnas en hardware dedicado de Google Compute Engine.

{{< bench-rig-diagram title="Entorno GCE COLLOCATED (europe-west4, gVNIC, sin SMT)" loader1_title="loader-1" loader2_title="loader-2" loader_spec="c3d-highcpu-8 (4 cores)" loader_tools="wrk2 / h2load" traffic_label="HTTP / gRPC" server_title="servidor" server_spec="c3d-highcpu-16 (8 cores)" ab_label="base vs new (3 rondas)" pgo_label="PGO (-Cprofile-generate)" db_title="db (opcional)" db_spec="c3d-highcpu-8 (4 cores)" rate_stage="rate (~50% CPU) -> p99, RSS, PSS" cap_stage="cap (saturación) -> successful_rps" >}}

Un entorno estándar aprovisiona tres máquinas virtuales coubicadas en `europe-west4` (más una cuarta VM opcional `c3d-highcpu-8` con PostgreSQL 18.6 para objetivos con base de datos):

- **Un servidor Rapira (`c3d-highcpu-16`):** 8 núcleos físicos AMD EPYC Genoa con SMT desactivado (`threads_per_core = 1`).
- **Dos servidores generadores de carga independientes (`2x c3d-highcpu-8`):** 4 núcleos físicos cada uno (SMT desactivado), ejecutando `wrk2` para HTTP/1.1 y `h2load` para gRPC.
- **Entorno fijado:** Todas las VM usan `gVNIC`, una imagen fijada de Fedora Cloud 44, sincronización de reloj con `chrony` y autoeliminación GCE `max_run_duration` (~$2.13 por ejecución de CI de 85 minutos).

¿Por qué dividir el tráfico entre dos VM generadoras de carga dedicadas en lugar de usar una o ejecutar todo en una máquina? Primero, una sola VM generadora se saturaba al ~92% de CPU en cargas rápidas `hello`. Las ejecuciones anteriores con un solo generador retrasaban los intervalos de calibración de `wrk2` en un hilo sobrecargado. Eso causaba saltos fantasma en el `p99` de entre `+11%` y `+13%` sin cambios en el código de Rapira. Añadir una segunda VM generadora reduce a la mitad la CPU por generador para que nunca se conviertan en el cuello de botella.

Segundo, las VM en la nube de la misma familia de máquinas siguen variando hasta un `10%` entre arranques distintos (`10.19%` en capacidad de `grpc-rapira`, `15.36%` en `p99` HTTP). Nuestro driver elimina esa deriva con cuatro salvaguardas:

- **Rondas alternadas emparejadas:** Cada ejecución prueba `base` y `new` de forma consecutiva en las mismas VM durante tres rondas alternas (`base/new`, `new/base`, `base/new`).
- **Fases `rate` y `cap` separadas:** La fase `rate` mantiene una carga constante cerca del ~50% de CPU del servidor para medir `p99`, `RSS` y `PSS`. La fase `cap` lleva menos workers más allá de la saturación para medir `successful_rps`.
- **Umbrales de ruido A/A calibrados:** Probamos un binario contra sí mismo para fijar los umbrales de ruido (`2.5%` capacidad, `3.0%` HTTP `p99`, `2.0%` RSS, `19.5%` gRPC `p99`). Los puntos se marcan en verde o rojo solo cuando las tres rondas coinciden en signo y superan el umbral.
- **Anulaciones estrictas y reintentos por sesgo:** Cualquier pérdida de paquete en la NIC, error de transporte, fallo de sonda o registro `WARN`/`ERROR` del servidor anula la celda. Una calibración sesgada del generador `wrk2` dispara un reintento.

Puedes lanzar el mismo entorno desde local o sincronizar una copia de trabajo sin confirmar con `FRAME_POINTERS=1` para ejecutar `perf` en GCE:

```bash
make up RIG_NAME=dev-bench REF=main BASE=$(python3 -m rig base --suite ci) FRAME_POINTERS=1
make bench
make down
```

## Profile-Guided Optimization (PGO) sobre tráfico real

Una vez eliminadas las syscalls desperdiciadas y la contención de bloqueos, Profile-Guided Optimization (PGO) extrae rendimiento adicional de LLVM. PGO alimenta a `rustc` con probabilidades de salto y frecuencias de llamada para que LLVM disponga las rutas calientes y aparte el código frío.

Cuando termina `make bench` en el entorno GCE, `make pgo` recopila un perfil PGO fusionado a lo largo de toda la carga de CI (`box/pgo.sh` y `rig/pgo.py`). Compila un binario instrumentado de `rapira` y ejecuta cada objetivo `rate` desde ambos generadores:

```bash
RUSTFLAGS="--cfg tokio_unstable -Cprofile-generate=/opt/bench/pgo/data -Cllvm-args=-runtime-counter-relocation -Cllvm-args=-disable-vp" \
cargo build --release --locked --bin rapira --target x86_64-unknown-linux-gnu
```

Fíjate en dos flags poco obvias en esa compilación. Los procesos que terminan mediante `_exit` omiten los manejadores normales de salida y pierden silenciosamente todos los contadores `.profraw`. Definir `LLVM_PROFILE_FILE="/opt/bench/pgo/data/rapira-%p%c.profraw"` activa el modo continuo de LLVM (`%c`), que mapea en memoria (`mmap`) los contadores directamente a disco. En Linux, el modo continuo requiere `-Cllvm-args=-runtime-counter-relocation` y `-Cllvm-args=-disable-vp` (desactivar el perfilado de valores).

Cuando todos los objetivos terminan con cero errores de transporte, `box/pgo.sh` fusiona los archivos `.profraw` usando la herramienta `llvm-profdata` de la misma cadena de compilación:

```bash
llvm-profdata merge -o merged.profdata data/*.profraw
llvm-profdata show --counts --function=check_request merged.profdata
llvm-profdata show --counts --function=status_in_trailers merged.profdata
```

Esas dos comprobaciones de `llvm-profdata show` confirman conteos de bloques distintos de cero dentro de funciones calientes de HTTP (`check_request`) y gRPC (`status_in_trailers`) para que los perfiles vacíos fallen de inmediato. CI recopila perfiles nativos `x86_64` en GCE y perfiles nativos `aarch64` en runners de Linux ARM64. Publica archivos inmutables `pgo-<sha7>-<digest8>-linux-<arch>.tar.gz` y `pgo-index.json` en la [release `pgo` de `rapira-rs/benchmarks`](https://github.com/rapira-rs/benchmarks/releases/tag/pgo). Los flujos de trabajo de lanzamiento validan las versiones coincidentes de `rustc` y LLVM y aplican el perfil a binarios de Linux, binarios estáticos e imágenes Docker. Para aplicar un perfil de Linux compatible en local, pasa `-Cprofile-use`, `-Cllvm-args=-disable-vp` y `--target`:

```bash
RUSTFLAGS="--cfg tokio_unstable -Cprofile-use=/abs/path/merged.profdata -Cllvm-args=-disable-vp" \
cargo build --release --locked --bin rapira --target x86_64-unknown-linux-gnu
```

En ejecuciones A/B emparejadas en GCE sobre `x86_64`, PGO aumentó la capacidad entre un `1.3%` y un `7.2%` en 12 de 13 objetivos. También redujo la latencia `p99` hasta un `9.4%` y el tamaño del binario en un `4.4%`, con cero regresiones. Consulta [Compilar con PGO (Linux)](/es/docs/intro/build-from-source/#pgo) para aplicar un perfil publicado o recopilar uno para tu carga de trabajo.

## Lista de comprobación antes de decir "hazlo más rápido"

1. **Define el objetivo:** Elige un endpoint, una métrica (`p99`, `successful_rps` o RSS) y un objetivo medible.
2. **Fija los núcleos y comprueba el cliente:** Fija núcleos disjuntos con `taskset -c`. Excluye las CPU ocupadas del host y comprueba el margen del cliente.
3. **Compila en release con símbolos:** Mantén las optimizaciones de release, la información de depuración y los frame pointers tanto en tu binario como en las bibliotecas `.so` enlazadas.
4. **Perfila contadores y pilas:** Divide los totales de `perf stat` entre las peticiones completadas (`-C` en núcleos KVM fijados). Luego inspecciona `perf record` y los flamegraphs.
5. **Corrige solo los focos demostrados:** Elimina syscalls, bloqueos y reservas mostradas en mesetas anchas. Verifica las mejoras en una compilación release sin instrumentar.
6. **Valida con tráfico real:** Confirma las mejoras en rondas alternadas A/B por encima de tu umbral de ruido A/A. Aplica PGO al final para ajustar la disposición del compilador.

## Lecturas adicionales

### Libros

- **[Systems Performance: Enterprise and the Cloud (2nd Edition, 2020)](https://www.brendangregg.com/systems-performance-2nd-edition-book.html)** por Brendan Gregg. Esta obra de referencia clásica cubre la metodología de rendimiento en Linux, observabilidad de hardware, `perf` y perfilado con BPF.
- **[Understanding Software Dynamics (2021)](https://www.informit.com/store/understanding-software-dynamics-9780137589838)** por Richard L. Sites. Este libro moderno examina los pipelines de CPU, cachés, contención de bloqueos y medición de latencia de cola.
- **[Performance Analysis and Tuning on Modern CPUs (2nd Edition, 2024)](https://github.com/dendibakh/perf-book)** por Denis Bakhvalov. Este libro abierto cubre contadores PMU, análisis top-down de microarquitectura, predicción de saltos y PGO en x86 y ARM.
- **[Algorithms for Modern Hardware](https://en.algorithmica.org/hpc/)** por Sergey Slotin. Este libro moderno en línea conecta el pipelining de CPU, las jerarquías de caché, el código sin saltos y SIMD con mediciones de hardware.
- **[The Rust Performance Book](https://nnethercote.github.io/perf-book/)** por Nicholas Nethercote. Este manual mantenido activamente cubre perfilado, benchmarking, reservas de memoria, perfiles de compilación, LTO y PGO en Rust.
- **[Is Parallel Programming Hard, And, If So, What Can You Do About It?](https://www.kernel.org/pub/linux/kernel/people/paulmck/perfbook/perfbook.html)** por Paul E. McKenney. Este clásico libro abierto explica el escalado multinúcleo, coherencia de caché, contención de bloqueos y sincronización sin bloqueos.

### Artículos y publicaciones

- **[What Every Programmer Should Know About Memory (2007)](https://www.akkadia.org/drepper/cpumemory.pdf)** por Ulrich Drepper. Este artículo clásico explica las cachés de CPU, la memoria virtual, los TLB, la topología NUMA y el false sharing.
- **[Producing Wrong Data Without Doing Anything Obviously Wrong! (2009)](https://users.cs.northwestern.edu/~robby/courses/322-2013-spring/mytkowicz-wrong-data.pdf)** por Todd Mytkowicz et al. Este artículo clásico de ASPLOS muestra cómo el sesgo de medición y la disposición de memoria distorsionan benchmarks sin calibrar.
- **[Gallery of Processor Cache Effects (2010)](https://igoro.com/archive/gallery-of-processor-cache-effects/)** por Igor Ostrovsky. Estos experimentos clásicos demuestran líneas de caché, asociatividad, prebúsqueda por hardware y false sharing.
- **[Systems Benchmarking Crimes](https://gernot-heiser.org/benchmarking-crimes.html)** por Gernot Heiser. Esta guía concisa enumera errores comunes de benchmarking, líneas base injustas y estadísticas inválidas.
- **[Flame Graphs](https://www.brendangregg.com/flamegraphs.html)** y **[Linux perf Examples](https://www.brendangregg.com/perf.html)** por Brendan Gregg. Estas referencias prácticas explican los comandos de `perf`, el muestreo de pilas y la lectura de flamegraphs.
- **[Performance Hints](https://abseil.io/fast/hints.html)** por Jeffrey Dean y Sanjay Ghemawat. Esta guía moderna de Abseil cubre estimaciones de latencia, reducción de trabajo, disposición de memoria y perfilado disciplinado.
- **[The Return of the Frame Pointers (2024)](https://www.brendangregg.com/blog/2024-03-17/the-return-of-the-frame-pointers.html)** por Brendan Gregg. Este artículo reciente explica por qué las distribuciones Linux restauran `-fno-omit-frame-pointer` para un perfilado de pilas fiable.
- **[Profile-guided Optimization](https://doc.rust-lang.org/rustc/profile-guided-optimization.html)** en *The rustc Book*. La guía oficial del compilador explica `-Cprofile-generate`, `llvm-profdata merge` y `-Cprofile-use`.

Explora resultados en vivo en [rapira.rs/benchmarks](https://rapira.rs/benchmarks/), inspecciona [`rapira-rs/benchmarks`](https://github.com/rapira-rs/benchmarks), lee la documentación de [compilar desde el código](/es/docs/intro/build-from-source/) y del [modelo de procesos](/es/docs/process-model/), o revisa la [PR #415](https://github.com/rapira-rs/rapira/pull/415).

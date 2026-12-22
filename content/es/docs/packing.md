---
title: Empaquetar una aplicación
description: Empaqueta una aplicación PHP en un ejecutable independiente de Rapira y ejecútala desde el VFS /app en memoria o desde un directorio de extracción.
---

`rapira pack` incrusta un directorio de aplicación PHP y su `rapira.toml` en una copia del ejecutable `rapira`. Ejecuta el ejecutable empaquetado sin argumentos para servir la aplicación desde un sistema de archivos virtual (VFS) `/app` en memoria sin extraer archivos al disco.

Pasa `--extract-dir` o define `RAPIRA_EXTRACT_DIR` cuando un entorno ejecute PHP 8.4 o necesite archivos en disco. Rapira extrae entonces el paquete una vez y se ejecuta desde disco.

## Crear un ejecutable empaquetado

Empaqueta un directorio de aplicación que contenga `rapira.toml` y tus archivos PHP:

```bash
rapira pack . -o dist/my-app
```

Ejecuta el ejecutable empaquetado sin argumentos:

```bash
./dist/my-app
```

| Opción | Por defecto | Significado |
| --- | --- | --- |
| `APP_DIR` | obligatorio | Directorio que contiene la aplicación PHP y `rapira.toml`. |
| `-o, --output <PATH>` | obligatorio | Ruta del ejecutable de salida. Rapira escribe el binario atómicamente (con modo `0755` en Linux y macOS). |
| `--base <BINARY>` | `rapira` en ejecución | Ejecutable `rapira` limpio donde incrustar el paquete. |
| `--config <REL>` | `rapira.toml` | Ruta a `rapira.toml` relativa a `APP_DIR`. |
| `--php-ini <REL>` | sin definir | Ruta opcional a `php.ini` relativa a `APP_DIR`. |
| `--level <1..=22>` | `3` | Nivel de compresión Zstd para la carga útil incrustada. |

Rapira valida `rapira.toml` antes de escribir y requiere `[http]` o `[grpc]`. Tanto `--config` como `--php-ini` rechazan barras iniciales o finales, barras invertidas, `//` y segmentos `.` o `..` (pasa `rapira.toml`, no `./rapira.toml`). Si pasas `--php-ini`, el archivo debe existir como archivo regular dentro de `APP_DIR`.

Si `--output` queda dentro de `APP_DIR`, Rapira lo omite automáticamente para no empaquetarse a sí mismo. Ejecutar `./my-app serve /path/to/rapira.toml` ignora el paquete incrustado y sirve ese archivo externo. Rapira rechaza volver a empaquetar un ejecutable ya empaquetado. Pasa `--base` con un binario `rapira` limpio cuando ejecutes `pack` desde un binario empaquetado.

> [!NOTE]
> `rapira pack` incrusta tu aplicación en el binario base y no incluye bibliotecas compartidas. Pasa un [binario estático de release para Linux](/es/docs/intro/installation/#static-linux) a `--base` para obtener un único archivo autocontenido con PHP incrustado. Si el binario base se enlaza dinámicamente a `libphp.so`, mantén el `libphp.so` correspondiente en el host. Como alternativa, ejecútalo en una imagen `ghcr.io/rapira-rs/rapira` con la misma versión menor de PHP y biblioteca C.
>
> En Windows, mantén `php8ts.dll` y sus DLL de ejecución junto al ejecutable empaquetado o en `PATH`. Mantén `ext\` junto al ejecutable empaquetado. De lo contrario, define un `extension_dir` absoluto en el archivo `php.ini` que incrusta `--php-ini` o selecciona `PHPRC`. PHP no busca extensiones en `PATH`. Instala el [Microsoft Visual C++ Redistributable](https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist) correspondiente en el host de destino.

## Destinos compatibles y límites del paquete

`rapira pack` admite ejecutables **ELF de 64 bits** (Linux), **Mach-O little-endian de 64 bits** (macOS) y **PE de 64 bits (`PE64`)** (Windows x64 y ARM64).

En macOS, Rapira coloca el paquete dentro de `__LINKEDIT` antes de `LC_CODE_SIGNATURE` y escribe una firma ad-hoc SHA-256 para que el binario se ejecute sin un paso adicional de firma. Mantiene `LC_SYMTAB` alineado con el límite de la firma para que `codesign --force` conserve el paquete.

En Windows, Rapira añade el paquete como un tráiler superpuesto `PE64` y elimina cualquier tabla de firma Authenticode existente antes de incrustarlo. Puedes firmar el ejecutable empaquetado con Authenticode después de empaquetar porque Rapira localiza el tráiler antes de `IMAGE_DIRECTORY_ENTRY_SECURITY`.

Límites y comprobaciones del paquete:

- **Tamaño máximo del manifiesto:** 64 MiB.
- **Carga útil máxima sin comprimir:** 1 GiB.
- **Integridad:** Rapira verifica la longitud sin comprimir y el resumen SHA-256 al decodificar.
- **Rutas y metadatos:** Todas las rutas de archivo y destinos de enlaces simbólicos deben ser UTF-8 válido. Rapira conserva las horas de modificación y los bits de permisos (`0777`).
- **Enlaces simbólicos:** Rapira admite enlaces simbólicos relativos que permanezcan dentro de `APP_DIR` (profundidad máxima 40). Los enlaces absolutos y los enlaces que escapan de `APP_DIR` fallan durante `pack` y la decodificación.
- **Archivos especiales:** Rapira rechaza FIFOs, sockets y nodos de dispositivo.

## VFS `/app` en memoria {#vfs}

Ejecutar un ejecutable empaquetado sin `--extract-dir` ni `RAPIRA_EXTRACT_DIR` monta el paquete en memoria en `/app` y carga `/app/<config>`. Tanto `/app/...` como `file:///app/...` se resuelven dentro del VFS.

> [!NOTE]
> El VFS en memoria requiere **PHP 8.5 o posterior**. En PHP 8.4, ejecutar un ejecutable empaquetado sin `--extract-dir` ni `RAPIRA_EXTRACT_DIR` termina con código `1`.

Las rutas fuera de `/app` y los esquemas distintos de `file` (`php://`, `phar://`, `http://`) pasan a PHP y al sistema de archivos del host sin cambios.

### Sistema de archivos de solo lectura

El VFS `/app` es estrictamente de solo lectura. `stat` elimina los bits de escritura (`mode & 0555`), y `is_writable()`, `is_writeable()` y `SplFileInfo::isWritable()` devuelven `false` dentro de `/app`.

Estas operaciones fallan con `EROFS` (`Read-only file system`) al apuntar a `/app`:

- Abrir archivos con modos de escritura (`w`, `a`, `x`, `c`, `+`) o llamar a `file_put_contents()`.
- `unlink()`, `mkdir()`, `rmdir()` y `rename()` con origen o destino dentro de `/app`.
- `touch()`, `chmod()`, `chown()`, `lchown()`, `chgrp()` y `lchgrp()`.
- `symlink()` con ruta de enlace dentro de `/app` (los enlaces simbólicos en el host que apuntan a `/app/...` funcionan).
- `link()` con destino o enlace dentro de `/app`.

Escribe archivos en tiempo de ejecución como registros, sesiones, cachés y subidas en un directorio del host con permiso de escritura (`/tmp`) o almacenamiento externo.

### Directorio de trabajo, `include_path` y `open_basedir`

Cada worker empieza en el directorio del VFS de su script de entrada `/app`. `getcwd()` devuelve la ruta virtual `/app`, y `chdir()` cambia libremente entre `/app` y directorios del host.

Las rutas relativas en `include`, `require`, `include_once`, `require_once` y `fopen()` con `use_include_path` se resuelven respecto al directorio de trabajo del VFS sin filtrar `.` al directorio de trabajo del host. Las rutas explícitas del host en `include_path` siguen resolviéndose en el host.

`open_basedir` de PHP se aplica a aperturas de archivos en el VFS, `stat`, `copy()`, `linkinfo()`, lecturas de directorio, `glob()`, `glob://`, `GlobIterator`, `realpath()`, `readlink()`, `chdir()`, `SplFileInfo` y `SplFileObject`.

Asigna `true` a `$useIncludePath` para buscar en `include_path` con `SplFileObject` o `SplFileInfo::openFile()`. Las rutas absolutas y las que empiezan por `./` o `../` omiten esta búsqueda. `getPathname()` conserva el nombre indicado.

Si la ruta indicada corresponde a un directorio, PHP lanza `LogicException` antes de la búsqueda. Si solo la búsqueda en `include_path` encuentra el directorio, PHP puede abrirlo en modo de lectura. En ese caso, `fread()` devuelve `false` e informa de un error de lectura de directorio.

### APIs de PHP compatibles y subprocesos

Los hooks del VFS cubren streams de archivos normales (`fopen`, `file_get_contents`, `parse_ini_file`, `fseek`, `feof`, `flock` compartido con `LOCK_SH`/`LOCK_UN`), funciones `stat`, `copy`, `linkinfo`, `realpath`, `readlink`, `SplFileInfo` y `SplFileObject`. La iteración de directorios cubre `opendir`, `scandir`, `DirectoryIterator`, `FilesystemIterator` y `RecursiveDirectoryIterator`. La coincidencia de patrones admite `glob()`, `glob://` y `GlobIterator` (`GLOB_MARK`, `GLOB_NOSORT`, `GLOB_NOCHECK`, `GLOB_NOESCAPE`, `GLOB_BRACE`, `GLOB_ONLYDIR`). El bloqueo exclusivo `flock(..., LOCK_EX)` falla con `EROFS`.

Con `GLOB_BRACE`, `glob()` procesa las alternativas en orden y conserva las coincidencias duplicadas. De forma predeterminada, ordena las coincidencias de cada alternativa por separado. `GLOB_NOCHECK` conserva cada patrón sin coincidencias en su posición original. A continuación, PHP aplica `open_basedir` y `GLOB_ONLYDIR` a todos los resultados, incluidos esos patrones.

El VFS `/app` existe solo dentro de Rapira y PHP. Los subprocesos iniciados con `proc_open()`, `exec()` o extensiones nativas ven solo el sistema de archivos del host y heredan el directorio de trabajo del proceso del host.

## Configuración, archivos estáticos y `sendFile()`

Las rutas relativas en un `rapira.toml` incrustado se resuelven respecto al directorio de `/app/<config>`. Estas claves leen directamente desde `/app`:

- `http.pool.entrypoint` y `grpc.pool.entrypoint`
- `http.static.root`
- `http.sendfile.root`
- `grpc.descriptor_set` (rutas de archivo)
- `grpc.auth.tokens_file`

Estas claves usan siempre rutas del host con permiso de escritura:

- `http.uploads.dir` (toma por defecto el directorio temporal del host)
- `server.pidfile`
- Sockets de escucha `unix:` en `[http]`, `[grpc]` y `[observability]`

Cuando `http.static.root` apunta bajo `/app`, el [middleware de archivos estáticos](/es/docs/static-files) sirve bytes inmutables del VFS directamente desde memoria. Evita llamadas al sistema de disco y omite los límites de caché en disco (TTL de 1 segundo, 256 KiB por archivo, 16 MiB en total).

En modo Dispatcher, [`Exchange::sendFile()`](/es/docs/dispatcher#send-a-file) resuelve las raíces `/app` y rutas relativas respecto al directorio de trabajo del VFS y transmite bytes desde memoria. Las raíces del VFS y del host permanecen aisladas: las raíces `/app` rechazan rutas del host y las raíces del host rechazan rutas de `/app`.

## `php.ini` y OPcache {#php-ini-opcache}

Cuando `PHPRC` está sin definir o vacío, un ejecutable empaquetado ignora los archivos `php.ini` del host y `PHP_INI_SCAN_DIR`:

- Con `--php-ini <REL>`, Rapira carga ese archivo incrustado (en memoria en modo VFS, o desde disco en modo `--extract-dir`).
- Sin `--php-ini`, PHP usa valores predeterminados integrados más `display_errors=0` y `log_errors=1` de Rapira.

Cuando defines un `PHPRC` no vacío, `PHPRC` y `PHP_INI_SCAN_DIR` del host anulan el `php.ini` incrustado.

En modo VFS, Rapira configura OPcache automáticamente antes de la inicialización:

- Define `opcache.validate_timestamps = 0`, `opcache.validate_permission = 0`, `opcache.file_update_protection = 0` y `opcache.revalidate_path = 1`.
- Instala todos los hooks del VFS antes de ejecutar `opcache.preload`, por lo que los scripts preload dentro de `/app` funcionan.
- Mezcla el SHA-256 del manifiesto en `zend_system_id` para que las entradas de `opcache.file_cache` nunca colisionen entre versiones del paquete.

> [!NOTE]
> OPcache con múltiples workers requiere PHP 8.4.29, 8.5.14, 8.6.1 o posterior (PHP 8.5 y PHP 8.6 activan OPcache por defecto). Las versiones de parche anteriores (como PHP 8.6.0) fallan al arrancar salvo que el total de workers sea `1` o definas `opcache.enable = 0` mediante `--php-ini` o `PHPRC`.

Como el VFS `/app` es inmutable, una recarga (`SIGUSR2` o `SIGHUP`) reinicia OPcache y recicla las aplicaciones usando el mismo paquete. Sustituye y reinicia el ejecutable para desplegar código nuevo.

## Extraer a disco con `--extract-dir` {#extract-dir}

Pasa `--extract-dir <DIR>` o define `RAPIRA_EXTRACT_DIR` para ejecutar desde disco en lugar de VFS:

```bash
./my-app --extract-dir /var/cache/my-app
```

```bash
RAPIRA_EXTRACT_DIR=/var/cache/my-app ./my-app
```

`--extract-dir` anula `RAPIRA_EXTRACT_DIR`, y Rapira ignora un `RAPIRA_EXTRACT_DIR` vacío.

Rapira extrae atómicamente en `<DIR>/<first-16-hex-of-manifest-sha256>/`. Reutiliza ese directorio si el archivo de configuración del paquete (`rapira.toml` o la ruta `--config`) ya está presente. Las versiones nuevas del paquete se extraen en un directorio de hash nuevo.

`--extract-dir` funciona en PHP 8.4, PHP 8.5 y PHP 8.6, y se aplica solo al ejecutar un ejecutable empaquetado sin subcomando. Pasar `--extract-dir` antes de `serve`, `pack` o `php`, o en un binario sin empaquetar, sale con código `1`. En `rapira php`, `--extract-dir` después de `php` no es una opción de Rapira; Rapira lo trata como `<SCRIPT>` o un argumento del script.

## Ejecutar un binario empaquetado en un contenedor

Empaqueta la aplicación en una etapa de compilación. Después copia solo el binario empaquetado en una [imagen Distroless](/es/docs/intro/installation#distroless) sin directorio `/app`:

```dockerfile
FROM ghcr.io/rapira-rs/rapira:php8.6 AS builder
WORKDIR /src
COPY . /src
# Instala aquí las dependencias de Composer y precalienta las cachés del framework.
RUN rapira pack /src -o /usr/local/bin/my-app

FROM ghcr.io/rapira-rs/rapira:php8.6-distroless
COPY --from=builder /usr/local/bin/my-app /usr/local/bin/my-app
ENTRYPOINT ["/usr/local/bin/my-app"]
CMD []
```

Ejecuta el contenedor con `--init`, un sistema de archivos raíz de solo lectura y un montaje `/tmp` con permisos de escritura:

```bash
docker run --init --read-only --tmpfs /tmp:rw,mode=1777 -p 8000:8000 my-app
```

Para [Laravel](/es/docs/frameworks/laravel) y [Symfony](/es/docs/frameworks/symfony), precalienta las cachés de configuración, rutas y plantillas antes de `rapira pack`. Envía registros a `stderr` y sitúa cachés de runtime, sesiones y colas en `/tmp` o almacenes externos.

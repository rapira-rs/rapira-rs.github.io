---
title: Instalación
description: Instala Rapira en Linux, macOS, Windows o Docker. Comprueba las sumas de verificación y configura php.ini.
---

Cada paquete o archivo de Rapira incluye el ejecutable `rapira` y un runtime de PHP thread-safe (ZTS) integrado. Atender HTTP y gRPC no requiere un binario `php` independiente en el host. Los paquetes, los archivos comprimidos y las imágenes Distroless omiten `php-fpm`, y ejecutan scripts PHP mediante `rapira php` en Rapira v0.12.0 y versiones posteriores. Consulta [Ejecutar comandos CLI de PHP](/es/docs/cli/#php-cli).

<section class="faq-section">
<details class="faq-item">
<summary>¿Qué es <code>libphp</code> y por qué Rapira incluye PHP?</summary>
<div class="faq-answer">

PHP compila varias Server Application Programming Interfaces (SAPI). `cli` genera `php`, `fpm` genera `php-fpm` y `embed` genera una biblioteca compartida (`libphp.so`, `libphp.dylib` o `php8ts.dll`). Rapira usa la SAPI embed para que el servidor controle directamente el ciclo de vida de las peticiones sin FastCGI ni sockets.

La mayoría de los sistemas operativos no distribuyen una compilación embed thread-safe (ZTS) de PHP. El PHP de Homebrew omite la SAPI embed, y los paquetes de las distribuciones como `libphpX.Y-embed`, `php-embedded` y `php-embed` suelen ser non-thread-safe (NTS). Cada release de Rapira compila PHP ZTS a partir del archivo de código fuente oficial de PHP y lo incluye junto al binario.

</div>
</details>
</section>

## Elegir la versión de PHP {#choosing-a-php-version}

El nombre de cada archivo de versión contiene `php8.4`, `php8.5` o `php8.6`. Selecciona `php8.6` salvo que tu aplicación necesite PHP 8.4 o PHP 8.5 (por ejemplo, `igbinary`).

Ejecutar múltiples workers con OPcache activado requiere la [corrección de bloqueo de hilos de PHP](https://github.com/php/php-src/commit/36c6d1f500f7ec477f6eae0b0f5c46b041d82347) de PHP 8.4.29, 8.5.14 o 8.6.1 y posterior. En versiones de parche anteriores (como PHP 8.6.0), las compilaciones para Linux y macOS terminan con el código `1` cuando OPcache se ejecuta con más de un worker. Como PHP 8.5 y PHP 8.6 activan OPcache por defecto, aplica una de estas opciones en versiones de parche sin corregir:

- Actualiza a PHP 8.4.29, 8.5.14, 8.6.1 o posterior.
- Establece el total de workers entre todos los pools en `1`.
- Define `opcache.enable = 0` en `php.ini`.

Rapira no usa ni modifica ninguna instalación existente de PHP en el sistema, `php-fpm` ni PHP de Homebrew. Ejecuta `bin/console` y `artisan` con `rapira php`, o usa un binario `php` del host o la imagen Docker estándar para Composer. Consulta [Ejecutar comandos CLI de PHP](/es/docs/cli/#php-cli).

<section class="faq-section">
<details class="faq-item">
<summary>¿Por qué cada versión menor de PHP tiene su propia compilación de Rapira?</summary>
<div class="faq-answer">

La interfaz binaria (ABI) de PHP cambia entre versiones menores. Cada binario `rapira` se enlaza con una versión menor de PHP y no puede intercambiar runtimes entre distintas versiones menores.

</div>
</details>
<details class="faq-item">
<summary>¿Cómo cambio de versión menor de PHP?</summary>
<div class="faq-answer">

Con los paquetes `.deb` o `.rpm`, instala el paquete de la versión de PHP de destino. El gestor de paquetes sustituye automáticamente el paquete anterior de Rapira. Todas las versiones comparten las mismas rutas y declaran `provides`, `conflicts` y `replaces` (u `obsoletes` en RPM). Con Homebrew, `rapira` y `rapira-php85` entran en conflicto por el binario `rapira`. Desvincula la fórmula activa antes de instalar o vincular la otra fórmula. Las instalaciones desde archivo comprimido residen en directorios separados y pueden coexistir en el mismo host.

</div>
</details>
</section>

## Artefactos de la versión

Usa la [página de descargas](/es/download/) para elegir tu sistema operativo, arquitectura, versión de PHP y formato de paquete, y para copiar la suma de verificación SHA-256.

- **Linux:** `.deb`, `.rpm`, [Homebrew](#homebrew) (`x86_64` y `arm64`, PHP 8.5 y PHP 8.6), `.tar.gz` dinámico y [binarios estáticos para Linux](#static-linux) (`-static.tar.gz`, solo PHP 8.5 y PHP 8.6).
- **macOS:** [Homebrew](#homebrew) (PHP 8.5 y PHP 8.6) y archivos `.tar.gz` para Apple Silicon (`aarch64`) en macOS 26 o posterior.
- **Windows:** instalador de PowerShell y archivos `.zip` para `x86_64` (Windows 10, Windows 11, Windows Server) y `arm64` (Windows 11).

Los paquetes, archivos comprimidos, binarios estáticos e imágenes Docker glibc (`trixie` y `distroless`) de Linux `x86_64` y `arm64` usan Profile-Guided Optimization (PGO) en Rapira v0.12.0 y versiones posteriores. CI recopila cada perfil nativo sobre cargas reales de HTTP, gRPC y base de datos. Las compilaciones de Alpine (`musl`), macOS y Windows no usan PGO.

Comprueba cada archivo descargado con su archivo `SHA256SUMS.txt` antes de instalar. Consulta [Comprobar las sumas de verificación](#verifying-checksums).

## Debian y Ubuntu

Descarga el paquete `.deb` e instálalo con `apt`:

```bash
curl -LO https://github.com/rapira-rs/rapira/releases/download/v0.11.0/rapira-php8.6_0.11.0-1_amd64.deb
sudo apt install ./rapira-php8.6_0.11.0-1_amd64.deb
rapira --version
```

El paquete instala `/usr/bin/rapira`, `/usr/lib/rapira/libphp.so` (más las bibliotecas necesarias y `opcache.so` en PHP 8.4) y la documentación en `/usr/share/doc/rapira/`. No instala unidad de systemd, `rapira.toml` ni `php.ini`. Consulta [En producción](/es/docs/deployment) para configurar systemd.

Los paquetes de PHP 8.4 y PHP 8.5 requieren glibc 2.34 y OpenSSL 3.0 o posterior (Debian 12, Ubuntu 22.04, Ubuntu 24.04). Los paquetes de PHP 8.6 requieren glibc 2.34 y OpenSSL 3.3 o posterior (Debian 13, Ubuntu 26.04). En Debian 12 o Ubuntu 24.04, instala paquetes de PHP 8.4 o PHP 8.5, o usa un [binario estático para Linux](#static-linux).

## RHEL, Rocky y Fedora

Descarga el paquete `.rpm` e instálalo con `dnf`:

```bash
curl -LO https://github.com/rapira-rs/rapira/releases/download/v0.11.0/rapira-php8.6-0.11.0-1.x86_64.rpm
sudo dnf install ./rapira-php8.6-0.11.0-1.x86_64.rpm
rapira --version
```

Los RPM de PHP 8.4 y PHP 8.5 requieren glibc 2.34 y OpenSSL 3.0 o posterior (RHEL 9, Rocky 9, AlmaLinux 9, Fedora). Los RPM de PHP 8.6 requieren OpenSSL 3.3 y RHEL 9.7 o posterior.

## Homebrew {#homebrew}

Instala Rapira desde [rapira-rs/homebrew-tap](https://github.com/rapira-rs/homebrew-tap) en macOS con Apple Silicon (macOS 26 o posterior) y Linux (`x86_64` y `arm64`):

{{< code-group >}}
{{< code-tab label="PHP 8.6" >}}
```bash
brew install rapira-rs/tap/rapira
rapira --version
```
{{< /code-tab >}}
{{< code-tab label="PHP 8.5" >}}
```bash
brew install rapira-rs/tap/rapira-php85
rapira --version
```
{{< /code-tab >}}
{{< /code-group >}}

La fórmula `rapira` instala PHP 8.6 ZTS integrado, y `rapira-php85` instala PHP 8.5 ZTS integrado. Ambas fórmulas usan los archivos oficiales de lanzamiento: paquetes dinámicos en macOS y [binarios estáticos para Linux](#static-linux) en Linux. Ninguna fórmula depende de la fórmula `php` de Homebrew. Para PHP 8.4, usa un paquete `.deb`, un paquete `.rpm` o un archivo comprimido.

Cada fórmula instala sus archivos en el directorio `libexec` de Homebrew y enlaza solo `rapira` en `bin`. Desvincula la fórmula activa antes de instalar o vincular la otra versión de PHP:

```bash
brew unlink rapira
brew install rapira-rs/tap/rapira-php85
# O vincúlala si rapira-php85 ya está instalada:
brew link rapira-php85
```

## Archivos comprimidos en Linux, macOS y Windows

Cada archivo comprimido se extrae en un directorio autocontenido:

- **Linux y macOS (`.tar.gz`):** `bin/rapira`, `lib/rapira/` (`libphp.so` o `libphp.dylib`, bibliotecas de runtime y `opcache.so` en PHP 8.4), `share/php/PHP_VERSION.txt`, `share/rapira/pgo.json` (en archivos comprimidos de Linux optimizados con PGO), `README.md` y `LICENSE`.
- **Windows (`.zip`):** `rapira.exe`, `php8ts.dll`, DLL de runtime, `ext\`, `php.ini`, `PHP_VERSION.txt`, `README.md` y `LICENSE`.

Instala Rapira para tu plataforma:

{{< code-group >}}
{{< code-tab label="Linux" >}}
```bash
curl -LO https://github.com/rapira-rs/rapira/releases/download/v0.11.0/rapira-v0.11.0-php8.6-linux-x86_64.tar.gz
tar xzf rapira-v0.11.0-php8.6-linux-x86_64.tar.gz
sudo mv rapira-v0.11.0-php8.6-linux-x86_64 /opt/rapira
sudo ln -s /opt/rapira/bin/rapira /usr/local/bin/rapira
rapira --version
```
{{< /code-tab >}}
{{< code-tab label="macOS" >}}
```bash
curl -LO https://github.com/rapira-rs/rapira/releases/download/v0.11.0/rapira-v0.11.0-php8.6-macos-aarch64.tar.gz
tar xzf rapira-v0.11.0-php8.6-macos-aarch64.tar.gz
sudo mv rapira-v0.11.0-php8.6-macos-aarch64 /opt/rapira
sudo ln -s /opt/rapira/bin/rapira /usr/local/bin/rapira
rapira --version
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
irm https://rapira.rs/install.ps1 | iex
rapira --version
```
{{< /code-tab >}}
{{< /code-group >}}

### Binarios estáticos para Linux {#static-linux}

Las versiones etiquetadas incluyen archivos estáticos para Linux de PHP 8.5 y PHP 8.6 en `x86_64` y `aarch64` (`-static.tar.gz`). Cada archivo enlaza `libphp.a` y sus bibliotecas de extensiones en un único ejecutable `rapira`, sin directorio `lib/rapira/`. Los archivos estáticos en Rapira v0.12.0 y versiones posteriores usan perfiles PGO nativos de Linux y registran la procedencia en `share/rapira/pgo.json`. Las compilaciones nightly no incluyen archivos estáticos.

Instala el binario estático en `PATH`:

```bash
curl -LO https://github.com/rapira-rs/rapira/releases/download/v0.11.0/rapira-v0.11.0-php8.6-linux-x86_64-static.tar.gz
tar xzf rapira-v0.11.0-php8.6-linux-x86_64-static.tar.gz
sudo install -m 0755 rapira-v0.11.0-php8.6-linux-x86_64-static/bin/rapira /usr/local/bin/rapira
rapira --version
```

El binario estático requiere glibc 2.34 o posterior y no exige coincidencia con la versión de OpenSSL del host. Exporta los símbolos de PHP para que las extensiones externas cargadas con `dlopen()` sigan pudiendo cargarse. Consulta [Binarios independientes estáticos y dinámicos](/es/docs/php-extensions/#standalone). Si no defines `SSL_CERT_FILE` ni `SSL_CERT_DIR`, Rapira busca al arrancar en las rutas estándar de paquetes de CA del sistema. Combina un binario estático con [`rapira pack`](/es/docs/packing) para crear un único ejecutable autocontenido para tu aplicación PHP.

### Instalación sin privilegios de root o administrador

Conserva el directorio extraído completo en tu perfil de usuario y añade el binario al `PATH` del usuario:

{{< code-group >}}
{{< code-tab label="Linux" >}}
```bash
mkdir -p "$HOME/.local/opt" "$HOME/.local/bin"
mv rapira-v0.11.0-php8.6-linux-x86_64 "$HOME/.local/opt/rapira"
ln -s "$HOME/.local/opt/rapira/bin/rapira" "$HOME/.local/bin/rapira"
"$HOME/.local/bin/rapira" --version
```
{{< /code-tab >}}
{{< code-tab label="macOS" >}}
```bash
mkdir -p "$HOME/.local/opt" "$HOME/.local/bin"
mv rapira-v0.11.0-php8.6-macos-aarch64 "$HOME/.local/opt/rapira"
ln -s "$HOME/.local/opt/rapira/bin/rapira" "$HOME/.local/bin/rapira"
"$HOME/.local/bin/rapira" --version
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
# Se instala en %LOCALAPPDATA%\Programs\Rapira y actualiza el PATH del usuario sin privilegios de administrador.
irm https://rapira.rs/install.ps1 | iex
rapira --version
```
{{< /code-tab >}}
{{< /code-group >}}

Añade `$HOME/.local/bin` a `PATH` en Linux o macOS si tu shell no lo incluye.

> [!WARNING]
> Las compilaciones dinámicas localizan sus bibliotecas de PHP incluidas de forma relativa al ejecutable. Mantén intacto el directorio extraído. En Linux y macOS, crea un enlace simbólico a `bin/rapira` en lugar de copiar `bin/rapira` a `/usr/local/bin/`.

<section class="faq-section">
<details class="faq-item">
<summary>¿Por qué funciona un enlace simbólico cuando copiar <code>bin/rapira</code> falla?</summary>
<div class="faq-answer">

Los binarios dinámicos incrustan un rpath relativo (`$ORIGIN/../lib/rapira` en Linux, `@loader_path/../lib/rapira` en macOS). El cargador resuelve el enlace simbólico antes de resolver el rpath, por lo que el binario encuentra el directorio adyacente `lib/rapira`. Un binario copiado en `/usr/local/bin` no tiene un directorio `lib/rapira` junto a él y falla al cargar `libphp`.

</div>
</details>
<details class="faq-item">
<summary>¿Qué bibliotecas del host requieren los archivos comprimidos dinámicos?</summary>
<div class="faq-answer">

- **Linux:** `lib/rapira/` incluye `libphp.so`, ICU, libxml2, SQLite y libpq. El host debe proporcionar OpenSSL 3.0 (OpenSSL 3.3 o posterior para PHP 8.6), libcurl, zlib y libstdc++. Los paquetes `.deb` y `.rpm` declaran estas dependencias automáticamente.
- **macOS:** `lib/rapira/` incluye `libphp.dylib` y todas las bibliotecas que no forman parte del sistema.
- **Windows:** Instala el [Microsoft Visual C++ Redistributable](https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist) correspondiente a tu arquitectura (`x64` o `ARM64`).

</div>
</details>
</section>

## Detalles de Windows {#windows}

El instalador de PowerShell funciona en Windows PowerShell 5.1 y PowerShell 7:

```powershell
irm https://rapira.rs/install.ps1 | iex
```

El instalador detecta tu arquitectura (`x86_64` o `arm64`), descarga la última versión estable y verifica la suma de verificación SHA-256. Extrae el paquete en `%LOCALAPPDATA%\Programs\Rapira`, configura `extension_dir` en `php.ini` y añade esa carpeta al `PATH` del usuario. Falla si el directorio de destino ya existe.

Ejecuta Rapira desde cualquier directorio tras la instalación:

```powershell
rapira serve C:\app\rapira.toml
```

Para elegir una versión concreta de PHP (`8.4`, `8.5` o `8.6`) u otro directorio de instalación, descarga `install.ps1` y pasa `-PhpVersion` o `-InstallDirectory`. Si extraes manualmente un archivo `.zip` de Windows desde la [página de descargas](/es/download/), mantén `rapira.exe`, `php8ts.dll`, las DLL de runtime, `ext\` y `php.ini` en la misma carpeta. Ejecuta `.\rapira.exe` desde esa carpeta o define `extension_dir` en `php.ini` con la ruta absoluta a `ext`.

## Comprobar las sumas de verificación {#verifying-checksums}

Comprueba el archivo descargado con el archivo de sumas de verificación de la versión antes de instalar:

{{< code-group >}}
{{< code-tab label="Linux" >}}
```bash
curl -LO https://github.com/rapira-rs/rapira/releases/download/v0.11.0/rapira-v0.11.0-SHA256SUMS.txt
sha256sum -c --ignore-missing rapira-v0.11.0-SHA256SUMS.txt
```
{{< /code-tab >}}
{{< code-tab label="macOS" >}}
```bash
curl -LO https://github.com/rapira-rs/rapira/releases/download/v0.11.0/rapira-v0.11.0-SHA256SUMS.txt
grep rapira-v0.11.0-php8.6-macos-aarch64.tar.gz rapira-v0.11.0-SHA256SUMS.txt | shasum -a 256 -c
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
$file = "rapira-v0.11.0-php8.6-windows-x86_64.zip"
$expected = "<sha256-from-download-page>"
if ((Get-FileHash $file -Algorithm SHA256).Hash -ne $expected) { throw "Checksum mismatch" }
```
{{< /code-tab >}}
{{< /code-group >}}

## Docker {#docker}

El repositorio `ghcr.io/rapira-rs/rapira` publica imágenes multiarquitectura (`linux/amd64` y `linux/arm64`) para PHP 8.4, 8.5 y 8.6. Las variantes disponibles son Debian Trixie (`trixie`, predeterminada), Alpine (`alpine`, `musl`) y Distroless Debian 13 (`distroless`, `nonroot`). Las imágenes estándar `trixie` y `alpine` se basan en las [imágenes oficiales de PHP](https://hub.docker.com/_/php): `php:8.4-zts-trixie`, `php:8.5-zts-trixie` y `php:8.6-cli-trixie` para Debian, y `php:8.4-zts-alpine`, `php:8.5-zts-alpine` y `php:8.6-cli-alpine` para Alpine. Las imágenes CLI oficiales de PHP 8.6 incluyen ZTS y la biblioteca embed. Añade tu aplicación directamente sobre la imagen:

> [!NOTE]
> **¿Actualizas desde v0.9?** La imagen ahora es una imagen completa de PHP ZTS sobre Debian Trixie en lugar de una carga útil `scratch` para `COPY --from`. Consulta [Cambios incompatibles y cómo actualizar](/es/docs/releases/#v0-10-0-breaking-changes).

```dockerfile
FROM ghcr.io/rapira-rs/rapira:php8.6
COPY . /app
```

El contenedor inicia `rapira serve /app/rapira.toml`. Ejecuta los contenedores con `docker run --init` para que un proceso init recoja los procesos hijos finalizados. Coloca `rapira.toml` en `/app`:

```toml
[http]
listen = ":8000"

[http.pool]
entrypoint = "/app/public/index.php"
mode = "classic"
```

Cada imagen contiene `/usr/local/bin/rapira`, `/usr/local/lib/libphp.so`, las extensiones incluidas y `/usr/local/etc/php/conf.d`. La constante `PHP_VERSION` guarda la versión exacta de parche de PHP y las imágenes estándar `trixie` y `alpine` también definen la variable de entorno `PHP_VERSION`. En PHP 8.4, OPcache se distribuye como `opcache.so` con un archivo INI que lo activa. PHP 8.5 y 8.6 integran OPcache en `libphp.so`.

Todas las imágenes (`trixie`, `alpine` y Distroless) admiten `rapira php` para scripts, `bin/console` y `artisan`. Las imágenes estándar `trixie` y `alpine` conservan `/usr/local/bin/php` para Composer pero omiten Composer. Consulta [Ejecutar comandos PHP CLI](/es/docs/cli/#php-cli).

Todas las imágenes incluyen `bcmath`, `intl`, `mbstring`, `pdo_pgsql`, `pgsql` y `sodium`. Las imágenes de PHP 8.6 compilan `mbstring` con `--disable-mbregex` (sin Oniguruma). Las imágenes de PHP 8.4 y PHP 8.5 también incluyen `igbinary`. Rapira no incluye la extensión `redis`.

Las imágenes estándar `trixie` y `alpine` conservan los scripts auxiliares oficiales de PHP: `docker-php-ext-install`, `docker-php-ext-enable`, `docker-php-ext-configure`, `docker-php-source` y `docker-php-entrypoint`. Instala solo extensiones compatibles con ZTS:

```dockerfile
FROM ghcr.io/rapira-rs/rapira:php8.6
RUN docker-php-ext-install pdo_mysql
COPY . /app
```

Las imágenes de PHP 8.6 omiten `pecl` y `pear`, igual que las imágenes oficiales de PHP 8.6. Usa [PIE](https://github.com/php/pie) en PHP 8.6, o `pecl` en PHP 8.4 y 8.5, para extensiones de terceros (por ejemplo, `mongodb` y `amqp`). Consulta [Imagen Docker estándar](/es/docs/php-extensions/#standard-docker).

Las imágenes Docker glibc (`trixie` y `distroless`) tanto para `amd64` como para `arm64` usan perfiles PGO nativos de Linux en Rapira v0.12.0 y versiones posteriores, y en las compilaciones nightly. Las imágenes de Alpine (`musl`) no usan PGO. Las imágenes nightly con glibc recurren a una compilación sin PGO si se publica una nueva cadena de herramientas de Rust antes de que exista un perfil compatible. Docker monta el perfil solo durante la compilación, por lo que los archivos del perfil no entran en las capas de la imagen.

Todas las etiquetas publicadas son índices de imágenes OCI multiarquitectura (`linux/amd64` y `linux/arm64`). La variante predeterminada es `trixie` y la versión de PHP predeterminada para las etiquetas abreviadas es `8.6`:

| Etiqueta | Destino |
| --- | --- |
| `X.Y.Z-php<minor>-trixie`, `X.Y.Z-php<minor>-alpine`, `X.Y.Z-php<minor>-distroless` | Un release para una versión menor de PHP (`8.4`, `8.5`, `8.6`) y una variante específicas. Para la versión más reciente, una actualización de la imagen base mueve estas etiquetas a una imagen recompilada. |
| `X.Y-php<minor>-trixie`, `X.Y-php<minor>-alpine`, `X.Y-php<minor>-distroless` | Versión estable más reciente para esa versión `X.Y`, versión menor de PHP y variante. |
| `php<minor>-trixie`, `php<minor>-alpine`, `php<minor>-distroless` | Versión estable más reciente para esa versión menor de PHP y variante. |
| `X.Y.Z-php<minor>`, `X.Y-php<minor>`, `php<minor>` | Alias de la variante predeterminada (`trixie`) para cada versión menor de PHP. |
| `X.Y.Z`, `X.Y`, `latest` | Etiquetas abreviadas de la versión de PHP (`8.6`) y variante (`trixie`) predeterminadas en v0.12.0 y versiones posteriores. |
| `X.Y.Z-trixie`, `X.Y.Z-alpine`, `X.Y.Z-distroless`, `X.Y-trixie`, `X.Y-alpine`, `X.Y-distroless`, `trixie`, `alpine`, `distroless` | Etiquetas abreviadas de variante para la versión de PHP predeterminada (`8.6`) en v0.12.0 y versiones posteriores. |
| `nightly-php<minor>-trixie`, `nightly-php<minor>-alpine`, `nightly-php<minor>-distroless`, `nightly-php<minor>` | Compilación nightly más reciente para cada versión menor de PHP y variante (`nightly-php<minor>` es un alias de `trixie`). |
| `nightly`, `nightly-trixie`, `nightly-alpine`, `nightly-distroless` | Compilación nightly más reciente para la versión menor de PHP predeterminada (`8.6`); `nightly` es un alias de `trixie`. |

En Rapira v0.12.0 y versiones posteriores, CI sube las imágenes por arquitectura mediante digest y no publica etiquetas `-amd64` ni `-arm64`. Fija una etiqueta explícita con la versión menor de PHP en producción (por ejemplo, `0.12-php8.6-alpine` o `php8.6-distroless`). Esto evita que una actualización futura de la versión predeterminada de PHP cambie tu ABI de PHP.

### Imágenes base y actualizaciones automáticas {#base-images}

Las imágenes de Debian Trixie usan las [imágenes oficiales de PHP](https://hub.docker.com/_/php) (`php:8.4-zts-trixie`, `php:8.5-zts-trixie` y `php:8.6-cli-trixie`). Las imágenes de Alpine usan `php:8.4-zts-alpine`, `php:8.5-zts-alpine` y `php:8.6-cli-alpine`. Las imágenes Distroless usan `gcr.io/distroless/cc-debian13:nonroot`. Un flujo de trabajo de GitHub Actions supervisa esos digests de origen. Cuando se actualiza una imagen base, CI reconstruye la versión más reciente de Rapira sobre ese digest y actualiza sus etiquetas. Las imágenes reciben parches de PHP y correcciones del sistema operativo base sin necesidad de un nuevo release de Rapira.

### Imágenes Alpine {#alpine}

Las etiquetas `-alpine` usan Alpine Linux (`musl`) con las imágenes oficiales de PHP Alpine. Cada imagen incluye `/usr/local/bin/rapira`, `/usr/local/bin/php`, las mismas extensiones de PHP incluidas, los scripts auxiliares `docker-php-ext-*` y `apk` en lugar de `apt-get`. Las imágenes de Alpine son más pequeñas que las imágenes de Debian Trixie y no usan PGO.

```dockerfile
FROM ghcr.io/rapira-rs/rapira:php8.6-alpine
COPY . /app
```

### Imágenes Distroless {#distroless}

Las etiquetas `-distroless` usan `gcr.io/distroless/cc-debian13:nonroot` como etapa final. Cada imagen contiene `/usr/local/bin/rapira`, `/usr/local/lib/libphp.so`, las mismas extensiones de PHP que la imagen estándar, `/usr/local/etc/php/conf.d`, certificados de CA (`/etc/ssl/certs/ca-certificates.crt`) y datos de zona horaria. El contenedor se ejecuta con UID `65532` (`nonroot`) con `WORKDIR /app` e inicia `rapira serve /app/rapira.toml`.

Las imágenes Distroless omiten `/bin/sh`, `apt`, el CLI de `php` y `docker-php-ext-install`. Compila dependencias, paquetes de Composer y cachés del framework en una etapa de compilación Debian `trixie` (por ejemplo, `php8.6` o `php8.6-trixie`, no `-alpine`). Después copia la aplicación en la imagen Distroless:

```dockerfile
FROM ghcr.io/rapira-rs/rapira:php8.6 AS builder
WORKDIR /app
COPY . /app
# Ejecuta Composer y el precalentamiento de caché del framework aquí.

FROM ghcr.io/rapira-rs/rapira:php8.6-distroless
COPY --from=builder /app /app
```

Para añadir extensiones de PHP (por ejemplo, `mongodb` o `amqp`) a un contenedor Distroless, compílalas en la etapa de compilación Debian `trixie`. Copia los archivos `.so`, `.ini` y cualquier biblioteca compartida de runtime adicional en Distroless. Consulta [Imagen Docker Distroless](/es/docs/php-extensions/#distroless-docker) y [Ejecutar comandos CLI de PHP](/es/docs/cli/#php-cli).

Ejecuta el contenedor con un sistema de archivos raíz de solo lectura y un montaje `/tmp` con permisos de escritura:

```bash
docker run --init --read-only --tmpfs /tmp:rw,mode=1777 -p 8000:8000 my-app
```

Monta rutas con permisos de escritura para archivos de runtime como registros, sesiones o cachés, o envíalos a `stderr` y almacenamiento externo. Si ejecutas sin `--read-only`, asigna al UID `65532` la propiedad de los directorios con escritura mediante `COPY --from=builder --chown=65532:65532`.

El modo Dispatcher almacena temporalmente las subidas multiparte en `/tmp` por defecto, por lo que `/tmp` debe tener permisos de escritura salvo que `http.uploads.dir` apunte a otro lugar. Como Distroless omite `/bin/sh`, las funciones de PHP `exec()`, `shell_exec()`, `system()`, `passthru()`, `popen()` y la forma de cadena de `proc_open()` fallan con `ENOENT`. Usa la forma de array de `proc_open()` para ejecutar un binario directamente.

En PHP 8.5 y PHP 8.6, puedes ejecutar `rapira pack` en la etapa de compilación. Después copia solo el binario empaquetado en la imagen Distroless sin directorio `/app`. Consulta [Empaquetar una aplicación](/es/docs/packing).

### Verificar la procedencia de la imagen {#verify-image-provenance}

En Rapira v0.12.0 y versiones posteriores, CI adjunta una atestación firmada de procedencia de compilación SLSA v1.0 a cada índice OCI en GHCR. Las compilaciones nightly también incluyen esta atestación. Verifica una imagen antes del despliegue con [GitHub CLI](https://cli.github.com/):

```bash
gh attestation verify oci://ghcr.io/rapira-rs/rapira:latest -R rapira-rs/rapira
```

Sustituye `latest` por una etiqueta de release de Rapira v0.12.0 o posterior (por ejemplo, `0.12.0`, `php8.6-distroless` o `php8.6-alpine`), o por una etiqueta `nightly` (`nightly-alpine`).

<section class="faq-section">
<details class="faq-item">
<summary>¿A qué apunta una etiqueta nightly?</summary>
<div class="faq-answer">

Cada ejecución correcta de CI en `main` publica las etiquetas inmutables `X.Y.Z-nightly.<short-sha>-php<minor>-trixie`, `X.Y.Z-nightly.<short-sha>-php<minor>-alpine`, `X.Y.Z-nightly.<short-sha>-php<minor>-distroless` y `X.Y.Z-nightly.<short-sha>-php<minor>`, donde `<short-sha>` es el SHA corto de siete caracteres del commit. Los alias móviles (por ejemplo, `nightly`, `nightly-alpine`, `nightly-distroless` y `nightly-php8.6`) apuntan a esa compilación. El registro conserva las diez compilaciones nightly más recientes.

</div>
</details>
</section>

## El runtime de PHP incluido {#the-bundled-php-runtime}

Los paquetes y archivos de versión compilan PHP con `--disable-all` y este conjunto de extensiones:

- **Base del runtime:** `session`, `filter`, `mbstring` (sin `mbregex` en Linux y macOS), `iconv`, `ctype`, `tokenizer`, `fileinfo`, `phar` y `posix` (Linux y macOS).
- **OPcache y PCRE:** JIT activado en Linux y macOS. En PHP 8.4, OPcache se incluye como `opcache.so` separado (o `php_opcache.dll` en Windows). Consulta [php.ini](#php-ini).
- **Red y compresión:** `openssl`, `curl`, `zlib`, `sockets`, `ftp`.
- **XML:** `libxml`, `dom`, `xml`, `simplexml`, `xmlreader`, `xmlwriter`.
- **Bases de datos:** `PDO`, `pdo_sqlite`, `pdo_pgsql`, `sqlite3`, `pgsql`.
- **Matemáticas e internacionalización:** `bcmath`, `intl`.
- **Serialización:** `igbinary` en PHP 8.4 y PHP 8.5. Rapira no incluye `redis`.
- **Criptografía:** `sodium`.
- **Memoria compartida e IPC (Linux y macOS):** `shmop`, `sysvmsg`, `sysvsem`, `sysvshm`.
- **Fechas, metadatos y traducciones:** `calendar`, `exif`, `gettext`.
- **Interfaz de funciones externas:** `ffi`.
- **Componentes principales de PHP:** `Core`, `standard`, `SPL`, `date`, `json`, `hash`, `random`, `Reflection`.

Las versiones para Linux y macOS y las imágenes Docker de PHP 8.6 compilan `mbstring` con `--disable-mbregex`. Omiten Oniguruma y las funciones `mb_ereg*()` y `mb_split()`. Usa en su lugar las funciones PCRE con el modificador `/u`; `/u` requiere entrada UTF-8 válida, así que convierte primero las cadenas que no estén en UTF-8.

Para añadir extensiones fuera de este conjunto, como `pdo_mysql`, `mongodb` o `amqp`, instala o carga extensiones ZTS sin recompilar Rapira. Consulta [Extensiones de PHP](/es/docs/php-extensions/). Compila desde el código fuente solo si quieres enlazar extensiones adicionales de forma estática en `libphp`. Consulta [Compilar desde el código](/es/docs/intro/build-from-source).

Consulta la versión exacta de parche de PHP en `PHP_VERSION.txt`, mediante `PHP_VERSION` o `phpinfo()`, o a través de la etiqueta `php_version` de `rapira_build_info` al activar `[observability.metrics]`. `rapira --version` muestra solo la versión de Rapira.

<section class="faq-section">
<details class="faq-item">
<summary>¿Por qué <code>PHP_SAPI</code> devuelve <code>fastcgi</code> en PHP 8.4?</summary>
<div class="faq-answer">

PHP 8.4 limita el arranque de OPcache a una lista fija de nombres de SAPI, por lo que Rapira se registra como `fastcgi` en PHP 8.4. PHP 8.5 y PHP 8.6 eliminaron esa restricción, así que `PHP_SAPI` y `php_sapi_name()` devuelven `rapira`. `phpinfo()` muestra *Server API* como `Rapira` en todas las versiones. Acepta ambos valores si tu código comprueba `PHP_SAPI`.

</div>
</details>
</section>

## php.ini {#php-ini}

Los paquetes y archivos para Linux y macOS no incluyen `php.ini`; PHP usa los valores predeterminados integrados salvo `display_errors=0` y `log_errors=1` (consulta [Registros](/es/docs/logging)). Los archivos de Windows incluyen un `php.ini` que activa las extensiones DLL incluidas. Cualquier ajuste en `php.ini` sobrescribe los valores predeterminados de Rapira. Apunta `PHPRC` a un archivo o directorio:

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
PHPRC=/etc/rapira/php.ini rapira serve /etc/rapira/rapira.toml
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
$env:PHPRC = "C:\app\php.ini"
rapira serve C:\app\rapira.toml
```
{{< /code-tab >}}
{{< /code-group >}}

Define `PHP_INI_SCAN_DIR` para cargar archivos `.ini` adicionales desde un directorio. Consulta [Binarios independientes estáticos y dinámicos](/es/docs/php-extensions/#standalone) para cargar extensiones ZTS `.so` externas mediante `php.ini`.

En Linux y macOS con PHP 8.4, OPcache es un archivo `opcache.so` separado que PHP no carga automáticamente. Añade su ruta absoluta a `php.ini`:

```ini
; paquete deb o RPM
zend_extension=/usr/lib/rapira/opcache.so
; tarball en /opt/rapira
;zend_extension=/opt/rapira/lib/rapira/opcache.so
```

PHP 8.5 y PHP 8.6 incluyen OPcache dentro de `libphp`, así que omite esta línea.

Un ejecutable empaquetado ignora los archivos `php.ini` del host y `PHP_INI_SCAN_DIR` salvo que definas un valor no vacío para `PHPRC`. Pasa `--php-ini` a `rapira pack` para incrustar un `php.ini` de la aplicación. Consulta [Empaquetar una aplicación](/es/docs/packing#php-ini-opcache).

<section class="faq-section">
<details class="faq-item">
<summary>¿Dónde busca PHP <code>php.ini</code> por defecto?</summary>
<div class="faq-answer">

PHP comprueba primero `PHPRC` y luego su ruta predeterminada compilada. En los [binarios estáticos para Linux](#static-linux), esa ruta predeterminada es `/etc/rapira/php` y `/etc/rapira/php/conf.d`. En Windows, PHP comprueba el directorio que contiene `rapira.exe`. En compilaciones dinámicas de Linux y macOS, la ruta de compilación no suele existir en el host de destino. Rapira no lee `php.ini` del directorio de trabajo actual.

</div>
</details>
<details class="faq-item">
<summary>¿Por qué llamar al archivo <code>php.ini</code> en lugar de <code>php-rapira.ini</code>?</summary>
<div class="faq-answer">

PHP comprueba `php-<sapi-name>.ini` y después `php.ini`. Como el nombre de la SAPI es `fastcgi` en PHP 8.4 y `rapira` en PHP 8.5 y PHP 8.6, un archivo `php.ini` simple funciona en todas las versiones de PHP.

</div>
</details>
</section>

## Soporte de plataformas y actualizaciones

Usa Linux para despliegues en producción. Usa las compilaciones de macOS y Windows para desarrollo local.

- **Paquetes de Linux:** Todavía no existe un repositorio de `apt` o `yum`. Descarga e instala el nuevo archivo `.deb` o `.rpm` para actualizar en el sitio.
- **Homebrew:** Actualiza en el sitio con `brew update` y `brew upgrade rapira` (o `rapira-php85`).
- **Archivos comprimidos:** Extrae la nueva versión junto al directorio anterior y cambia el enlace simbólico. Conserva el directorio anterior para revertir cambios.
- **Compilaciones nightly:** Las ejecuciones correctas de CI en `main` suben archivos de Linux optimizados con PGO y sumas de verificación al prelanzamiento `nightly` (sin `.deb`, `.rpm` ni archivos estáticos para Linux). Las compilaciones nightly recurren a una compilación sin PGO si se publica una nueva cadena de herramientas de Rust antes de que CI publique un perfil compatible. Usa la [página de descargas](/es/download/) para ver los enlaces de archivos nightly y [Docker](#docker) para las etiquetas nightly de contenedor.
- **macOS:** Admite **Apple Silicon** (`aarch64`) en **macOS 26 o posterior**. No hay compilación para Intel. El binario usa una firma ad hoc sin notarización, por lo que macOS puede pedir confirmación en la primera ejecución.
- **Windows:** Admite `x86_64` en Windows 10, Windows 11 y Windows Server, y `arm64` en Windows 11. Requiere el [Microsoft Visual C++ Redistributable](https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist).

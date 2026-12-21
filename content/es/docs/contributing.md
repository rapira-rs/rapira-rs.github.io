---
title: "Contribuir a la documentación"
description: "Cómo editar, traducir y compilar el sitio de documentación de Rapira."
---

El sitio de documentación de Rapira usa Hugo y Pagefind para generar HTML estático con CSS plano y JavaScript mínimo.

## Estructura del repositorio

Los archivos de contenido viven bajo `content/` con un directorio por idioma (`en`, `ru`, `es`, `zh` y `pl`):

```text
content/en/docs/     # Documentación en inglés (canónica)
content/en/blog/     # Entradas del blog en inglés
content/ru/          # Traducción al ruso
content/es/          # Traducción al español
content/zh/          # Traducción al chino
content/pl/          # Traducción al polaco
data/nav.toml        # Orden compartido de la barra lateral para todos los idiomas
i18n/                # Etiquetas traducidas de navegación e interfaz
static/blog/         # Imágenes de portada y figuras del blog
```

El inglés es la fuente canónica. Aplica las actualizaciones de contenido al inglés y a las cuatro traducciones. Mantén sin traducir identificadores, opciones de CLI, claves de configuración y código funcional.

## Estilo de escritura

Escribe la documentación en inglés siguiendo ASD-STE100 Simplified Technical English. Usa voz activa y frases cortas. No dividas manualmente las líneas dentro de un párrafo. Separa los párrafos con una línea en blanco.

## Funciones de Markdown

### Avisos

Usa la sintaxis de alertas de GitHub (`[!TIP]`, `[!NOTE]`, `[!WARNING]` o `[!CAUTION]`). Añade una primera línea en negrita cuando un aviso necesite un título:

> [!TIP]
> **Título específico**
>
> Incluye consejos prácticos dentro de un bloque tip.

> [!NOTE]
> Usa un bloque note para contexto adicional.

> [!WARNING]
> Advierte al lector sobre cambios incompatibles o riesgos operativos.

> [!CAUTION]
> Usa un bloque caution para acciones destructivas o riesgos de seguridad.

### Iconos e insignias de encabezados

Añade atributos de encabezado de Goldmark para destacar secciones importantes. Usa `icon` para un icono SVG en línea (`warning`, `package`, `layers`, `stream`, `bolt` o `download`). Usa `badge` para un banner de sección y etiqueta (`breaking`, `major` o una etiqueta personalizada):

```markdown
### Cambios incompatibles {#example-breaking icon="warning" badge="breaking"}

### Nuevo comando de empaquetado {#example-major icon="package" badge="major"}

#### Comprueba esta opción {icon="warning"}
```

#### Ejemplo de aviso {icon="warning"}

#### Ejemplo de función principal {icon="package" badge="major"}

### Bloques de código y pestañas

Usa bloques de código delimitados con una etiqueta de lenguaje. Hugo resalta el código al compilar con clases CSS de Chroma para que cada tema aplique estilos al código automáticamente:

```rust
fn main() {
    println!("Hello from Rapira");
}
```

Usa los shortcodes `code-group` y `code-tab` para comandos específicos de plataforma o alternativos:

{{< code-group >}}
{{< code-tab label="Linux" >}}
```bash
curl -LO https://github.com/rapira-rs/rapira/releases/download/v0.12.0/rapira-v0.12.0-php8.6-linux-x86_64.tar.gz
```
{{< /code-tab >}}
{{< code-tab label="macOS" >}}
```bash
curl -LO https://github.com/rapira-rs/rapira/releases/download/v0.12.0/rapira-v0.12.0-php8.6-macos-aarch64.tar.gz
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
irm https://rapira.rs/install.ps1 | iex
```
{{< /code-tab >}}
{{< /code-group >}}

### Diagramas

Usa shortcodes SVG en línea con variables CSS del tema. Los diagramas se adaptan a todos los temas del sitio sin bibliotecas de renderizado en el cliente:

{{< build-diagram write="Markdown" build="Hugo + Pagefind" site="Sitio estático" rss="Feed RSS" >}}

### Elementos FAQ desplegables

Usa `<details class="faq-item">` dentro de `<section class="faq-section">` para preguntas opcionales al final de una sección:

<section class="faq-section">
<details class="faq-item">
<summary>¿Requiere el sitio Node.js para compilarse?</summary>
<div class="faq-answer">

No. Hugo Extended, Pagefind y Python 3 compilan el sitio.

</div>
</details>
</section>

### Tablas

Usa tablas estándar de GitHub Flavored Markdown:

| Función | Herramienta |
| --- | --- |
| Generación de sitio estático | Hugo Extended |
| Búsqueda multilingüe | Pagefind Extended |
| Resaltado de sintaxis | Clases CSS de Chroma |

## Añadir una página

1. Crea el archivo Markdown bajo `content/en/docs/` y en cada directorio de traducción.
2. Añade la entrada de página en `data/nav.toml`. Añade su etiqueta traducida de la barra lateral en cada archivo `i18n/<lang>.toml`.
3. Enlaza las páginas internas con rutas limpias como `/es/docs/configuration/`. La compilación falla con enlaces internos rotos.

## Añadir una entrada al blog

Crea la entrada en inglés como `content/en/blog/<slug>.md`. Añade las traducciones correspondientes bajo `content/ru/blog/`, `content/es/blog/`, `content/zh/blog/` y `content/pl/blog/`. Guarda las imágenes en `static/blog/<slug>/`; Hugo redimensiona las miniaturas de la lista del blog automáticamente al compilar:

```yaml
---
title: "Título de la entrada"
date: 2026-01-01
description: "Resumen breve para la lista del blog y RSS."
author: Rapira Team
image: /blog/<slug>/preview.jpg
---
```

Define `imageDark` cuando una imagen de portada tenga una variante separada para tema oscuro.

## Compilación local

Instala Hugo Extended (`v0.171.0` o superior), `pagefind_extended` y `lychee`:

```bash
python3 scripts/fetch-releases.py                   # Descargar releases y estrellas en data/releases.json.
hugo server                                         # Iniciar el servidor de desarrollo local con recarga en vivo.
hugo --gc --minify                                  # Compilar el sitio estático en public/.
pagefind_extended --site public                     # Generar índices de búsqueda multilingüe en public/pagefind/.
lychee --offline --include-fragments --index-files index.html --root-dir "$PWD/public" public  # Verificar enlaces locales y anclas sin conexión.
```

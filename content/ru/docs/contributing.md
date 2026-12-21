---
title: "Помощь с документацией"
description: "Как редактировать, переводить и собирать сайт документации Rapira."
---

Сайт документации Rapira использует Hugo и Pagefind для генерации статического HTML с обычным CSS и минимальным JavaScript.

## Структура репозитория

Файлы контента находятся в `content/` с одним каталогом на локаль (`en`, `ru`, `es`, `zh` и `pl`):

```text
content/en/docs/     # Английская документация (каноническая)
content/en/blog/     # Английские статьи блога
content/ru/          # Русский перевод
content/es/          # Испанский перевод
content/zh/          # Китайский перевод
content/pl/          # Польский перевод
data/nav.toml        # Общий порядок бокового меню для всех локалей
i18n/                # Переведённые метки навигации и интерфейса
static/blog/         # Обложки и рисунки для блога
```

Каноническим источником является английская версия. Вносите обновления контента в английскую версию и во все четыре перевода. Оставляйте идентификаторы, флаги CLI, ключи конфигурации и рабочий код без перевода.

## Стиль текста

Пишите английскую документацию на упрощённом техническом английском ASD-STE100. Используйте активный залог и короткие предложения. Не делайте жёстких переносов строк внутри абзаца. Разделяйте абзацы одной пустой строкой.

## Возможности Markdown

### Блоки внимания

Используйте синтаксис предупреждений GitHub (`[!TIP]`, `[!NOTE]`, `[!WARNING]` или `[!CAUTION]`). Добавляйте жирную первую строку, если блоку нужен заголовок:

> [!TIP]
> **Конкретный заголовок**
>
> Помещайте практические советы в блок подсказки.

> [!NOTE]
> Используйте блок заметки для фонового контекста.

> [!WARNING]
> Предупреждайте читателя о ломающем поведении или эксплуатационных рисках.

> [!CAUTION]
> Используйте блок осторожности для разрушительных действий или рисков безопасности.

### Иконки и метки заголовков

Добавляйте атрибуты заголовков Goldmark для выделения важных разделов. Используйте `icon` для встроенной SVG-иконки (`warning`, `package`, `layers`, `stream`, `bolt` или `download`). Используйте `badge` для баннера раздела и метки (`breaking`, `major` или произвольная надпись):

```markdown
### Ломающие изменения {#example-breaking icon="warning" badge="breaking"}

### Новая команда упаковки {#example-major icon="package" badge="major"}

#### Проверьте этот параметр {icon="warning"}
```

#### Пример предупреждения {icon="warning"}

#### Пример крупной функции {icon="package" badge="major"}

### Блоки кода и вкладки

Используйте огороженные блоки кода с указанием языка. Hugo подсвечивает код при сборке классами Chroma CSS, поэтому каждая тема автоматически стилизует код:

```rust
fn main() {
    println!("Hello from Rapira");
}
```

Используйте шорткоды `code-group` и `code-tab` для платформозависимых или альтернативных команд:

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

### Диаграммы

Используйте встроенные SVG-шорткоды с CSS-переменными темы. Диаграммы адаптируются ко всем темам сайта без клиентских библиотек рендеринга:

{{< build-diagram write="Markdown" build="Hugo + Pagefind" site="Статический сайт" rss="RSS-лента" >}}

### Сворачиваемые вопросы (FAQ)

Используйте `<details class="faq-item">` внутри `<section class="faq-section">` для необязательных вопросов в конце раздела:

<section class="faq-section">
<details class="faq-item">
<summary>Требуется ли Node.js для сборки сайта?</summary>
<div class="faq-answer">

Нет. Сайт собирают Hugo Extended, Pagefind и Python 3.

</div>
</details>
</section>

### Таблицы

Используйте стандартные таблицы GitHub Flavored Markdown:

| Возможность | Инструмент |
| --- | --- |
| Генерация статического сайта | Hugo Extended |
| Многоязычный поиск | Pagefind Extended |
| Подсветка синтаксиса | CSS-классы Chroma |

## Добавление страницы

1. Создайте файл Markdown в `content/en/docs/` и в каждом каталоге перевода.
2. Добавьте запись страницы в `data/nav.toml`. Добавьте её переведённую метку бокового меню в каждый файл `i18n/<lang>.toml`.
3. Ссылайтесь на внутренние страницы чистыми путями вроде `/ru/docs/configuration/`. Сборка падает при битых внутренних ссылках.

## Добавление статьи в блог

Создайте английскую статью как `content/en/blog/<slug>.md`. Добавьте соответствующие переводы в `content/ru/blog/`, `content/es/blog/`, `content/zh/blog/` и `content/pl/blog/`. Храните изображения в `static/blog/<slug>/`; Hugo автоматически изменяет размер миниатюр списка блога при сборке:

```yaml
---
title: "Заголовок статьи"
date: 2026-01-01
description: "Краткое описание для списка блога и RSS."
author: Rapira Team
image: /blog/<slug>/preview.jpg
---
```

Указывайте `imageDark`, когда у обложки есть отдельный вариант для тёмной темы.

## Локальная сборка

Установите Hugo Extended (`v0.171.0` или новее), `pagefind_extended` и `lychee`:

```bash
python3 scripts/fetch-releases.py                   # Загрузить релизы GitHub и число звёзд в data/releases.json.
hugo server                                         # Запустить локальный сервер разработки с живой перезагрузкой.
hugo --gc --minify                                  # Собрать статический сайт в public/.
pagefind_extended --site public                     # Построить многоязычные поисковые индексы в public/pagefind/.
lychee --offline --include-fragments --index-files index.html --root-dir "$PWD/public" public  # Проверить локальные ссылки и якоря в автономном режиме.
```

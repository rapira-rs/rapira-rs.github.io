---
title: "Współtworzenie dokumentacji"
description: "Jak edytować, tłumaczyć i budować stronę dokumentacji Rapiry."
---

Strona dokumentacji Rapiry wykorzystuje Hugo oraz Pagefind do generowania statycznego HTML ze zwykłym CSS i minimalną ilością JavaScriptu.

## Struktura repozytorium

Pliki treści znajdują się w `content/`, po jednym katalogu na wersję językową (`en`, `ru`, `es`, `zh` i `pl`):

```text
content/en/docs/     # Dokumentacja angielska (kanoniczna)
content/en/blog/     # Wpisy bloga po angielsku
content/ru/          # Tłumaczenie rosyjskie
content/es/          # Tłumaczenie hiszpańskie
content/zh/          # Tłumaczenie chińskie
content/pl/          # Tłumaczenie polskie
data/nav.toml        # Wspólna kolejność paska bocznego dla wszystkich języków
i18n/                # Przetłumaczone etykiety nawigacji i interfejsu
static/blog/         # Obrazy okładek i ilustracje bloga
```

Wersja angielska jest źródłem kanonicznym. Wprowadzaj aktualizacje treści w wersji angielskiej i we wszystkich czterech tłumaczeniach. Zachowuj identyfikatory, flagi CLI, klucze konfiguracji i kod funkcjonalny bez tłumaczenia.

## Styl pisania

Pisz angielską dokumentację w ASD-STE100 Simplified Technical English. Używaj strony czynnej i krótkich zdań. Nie łam twardo tekstu wewnątrz akapitu. Oddzielaj akapity jedną pustą linią.

## Funkcje Markdown

### Bloki wyróżnione

Używaj składni alertów GitHuba (`[!TIP]`, `[!NOTE]`, `[!WARNING]` lub `[!CAUTION]`). Dodaj pogrubioną pierwszą linię, gdy blok potrzebuje tytułu:

> [!TIP]
> **Konkretny tytuł**
>
> Umieszczaj praktyczne wskazówki wewnątrz bloku tip.

> [!NOTE]
> Używaj bloku note dla dodatkowego kontekstu.

> [!WARNING]
> Ostrzegaj czytelnika przed zmianami niezgodnymi wstecz lub ryzykiem operacyjnym.

> [!CAUTION]
> Używaj bloku caution przy akcjach niszczących lub zagrożeniach bezpieczeństwa.

### Ikony i odznaki nagłówków

Dodawaj atrybuty nagłówków Goldmark, aby wyróżniać ważne sekcje. Użyj `icon` dla wbudowanej ikony SVG (`warning`, `package`, `layers`, `stream`, `bolt` lub `download`). Użyj `badge` dla banera sekcji i plakietki (`breaking`, `major` lub własna etykieta):

```markdown
### Zmiany niezgodne wstecz {#example-breaking icon="warning" badge="breaking"}

### Nowe polecenie pakowania {#example-major icon="package" badge="major"}

#### Sprawdź to ustawienie {icon="warning"}
```

#### Przykładowy element ostrzeżenia {icon="warning"}

#### Przykładowa główna funkcja {icon="package" badge="major"}

### Bloki kodu i zakładki

Używaj bloków kodu z nazwą języka. Hugo podświetla kod w czasie budowania klasami CSS Chroma, więc każdy motyw automatycznie styluje kod:

```rust
fn main() {
    println!("Hello from Rapira");
}
```

Używaj shortcode'ów `code-group` i `code-tab` dla poleceń zależnych od platformy lub alternatywnych:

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

### Diagramy

Używaj wbudowanych shortcode'ów SVG ze zmiennymi CSS motywu. Diagramy dopasowują się do wszystkich motywów strony bez bibliotek renderujących po stronie klienta:

{{< build-diagram write="Markdown" build="Hugo + Pagefind" site="Statyczna strona" rss="Kanał RSS" >}}

### Rozwijane pytania (FAQ)

Używaj `<details class="faq-item">` wewnątrz `<section class="faq-section">` dla opcjonalnych pytań na końcu sekcji:

<section class="faq-section">
<details class="faq-item">
<summary>Czy strona wymaga Node.js do budowania?</summary>
<div class="faq-answer">

Nie. Stronę budują Hugo Extended, Pagefind oraz Python 3.

</div>
</details>
</section>

### Tabele

Używaj standardowych tabel GitHub Flavored Markdown:

| Funkcja | Narzędzie |
| --- | --- |
| Generowanie strony statycznej | Hugo Extended |
| Wyszukiwanie wielojęzyczne | Pagefind Extended |
| Podświetlanie składni | Klasy CSS Chroma |

## Dodawanie strony

1. Utwórz plik Markdown w `content/en/docs/` oraz w katalogu każdego tłumaczenia.
2. Dodaj wpis strony do `data/nav.toml`. Dodaj jej przetłumaczoną etykietę paska bocznego do każdego pliku `i18n/<lang>.toml`.
3. Linkuj wewnętrzne strony czystymi ścieżkami, takimi jak `/pl/docs/configuration/`. Budowanie kończy się błędem przy uszkodzonych linkach wewnętrznych.

## Dodawanie wpisu na blog

Utwórz wpis angielski jako `content/en/blog/<slug>.md`. Dodaj pasujące tłumaczenia w `content/ru/blog/`, `content/es/blog/`, `content/zh/blog/` oraz `content/pl/blog/`. Przechowuj obrazy w `static/blog/<slug>/`; Hugo automatycznie skaluje miniatury listy bloga podczas budowania:

```yaml
---
title: "Tytuł wpisu"
date: 2026-01-01
description: "Krótkie podsumowanie dla listy bloga i RSS."
author: Rapira Team
image: /blog/<slug>/preview.jpg
---
```

Ustaw `imageDark`, gdy obraz okładki ma osobny wariant dla ciemnego motywu.

## Budowanie lokalne

Zainstaluj Hugo Extended (`v0.171.0` lub nowszy), `pagefind_extended` i `lychee`:

```bash
python3 scripts/fetch-releases.py                   # Pobierz wydania GitHuba i liczbę gwiazdek do data/releases.json.
hugo server                                         # Uruchom lokalny serwer deweloperski z przeładowaniem na żywo.
hugo --gc --minify                                  # Zbuduj statyczną stronę do public/.
pagefind_extended --site public                     # Zbuduj wielojęzyczne indeksy wyszukiwania w public/pagefind/.
lychee --offline --include-fragments --index-files index.html --root-dir "$PWD/public" public  # Zweryfikuj lokalne linki i kotwice offline.
```

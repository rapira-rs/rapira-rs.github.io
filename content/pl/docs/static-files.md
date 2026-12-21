---
title: Pliki statyczne
description: "Serwowanie plików, zanim żądanie dotrze do PHP, w tym klucze [http.static], reguły middleware i współdzielona pamięć podręczna plików w pamięci."
---

Middleware plików statycznych serwuje pasujące pliki `GET` i `HEAD` bezpośrednio z katalogu przed uruchomieniem PHP. Każde inne żądanie przechodzi do PHP bez zmian.

## Włączanie middleware

Dodaj `"static"` do `http.middleware` i zdefiniuj `[http.static]`:

```toml
[http]
middleware = ["static"]

[http.static]
root = "public"     # Wymagany. Ścieżki względne używają katalogu tego pliku.
forbid = [".php"]   # Opcjonalny. Zastępuje domyślną listę.
```

`middleware` działa od warstwy zewnętrznej do wewnętrznej (`"static"` i `"compress"` są wbudowane). `root` nie ma wartości domyślnej i rozwiązuje ścieżki względne względem katalogu `rapira.toml`. `forbid` ma domyślną wartość `[".php"]`, a jawna lista zastępuje domyślną (na przykład `forbid = [".php", ".env"]`).

> [!CAUTION]
> Ustawienie `forbid = []` pozwala serwować każdy plik w `root`, w tym pliki źródłowe PHP. Nigdy nie ustawiaj `forbid = []` dla publicznego katalogu głównego WWW.

Każdy wpis `forbid` musi zaczynać się od `.`, mieć co najmniej dwa znaki i nie zawierać `/` ani białych znaków. Nieprawidłowe wpisy powodują błąd startu. Zobacz [Konfiguracja](/pl/docs/configuration).

## Walidacja przy starcie

Przy starcie Rapira sprawdza, czy `root` istnieje, jest katalogiem i przyznaje uprawnienie przeszukiwania kontu serwera (lub istnieje wewnątrz `/app` w trybie VFS). Wpis `"static"` w `http.middleware` wymaga `[http.static]`, a `[http.static]` wymaga `"static"` w `http.middleware`. Rapira odrzuca duplikaty i nieznane nazwy middleware.

## Reguły serwowania

Middleware analizuje wyłącznie żądania `GET` i `HEAD`, a wszystkie inne metody przekazuje do PHP. Obowiązują te reguły ścieżek:

- Każdy segment zaczynający się od `.` trafia do PHP, więc `/.env`, `/.git/config` i `/../outside.txt` nigdy nie są serwowane jako pliki statyczne.
- `forbid` sprawdza zdekodowaną procentowo ścieżkę bez rozróżniania wielkości liter ASCII (`/index.php`, `/index%2Ephp` i `/Upper.PHP` wszystkie trafiają do PHP). Na Windowsie middleware dodatkowo usuwa końcowe kropki i spacje podczas sprawdzania `forbid` oraz odrzuca segmenty `\`, `:` i `~<cyfra>`.
- Ścieżki, których kodowanie procentowe nie jest poprawnym UTF-8 (takie jak `/%FF.css`), trafiają do PHP.
- Adresy URL katalogów trafiają do PHP, ponieważ PHP zarządza routingiem; middleware nigdy nie serwuje `index.html`.
- Brakujące pliki, błędy uprawnień i nieprawidłowe nazwy plików (zbyt długie lub zawierające NUL) trafiają do PHP.
- Dowiązania symboliczne, których kanoniczny cel wykracza poza `root`, przechodzi przez segment zaczynający się od kropki albo pasuje do przyrostka z `forbid`, trafiają do PHP. Dotyczy to dysku hosta i VFS `/app`.
- Każdy inny błąd odczytu zwraca `500` bez wywoływania PHP i loguje wpis na celu `http`.

Żądania przepuszczone dalej docierają do PHP bez zmian. Zobacz [Żądania i odpowiedzi HTTP](/pl/docs/http).

## Nagłówki odpowiedzi

Odpowiedź pliku statycznego ustawia te nagłówki (odpowiedź `500` z middleware je pomija):

- **`Content-Type`:** wyprowadzany z rozszerzenia pliku, domyślnie `application/octet-stream`.
- **`ETag` i `Last-Modified`:** pomijane przy braku czasu modyfikacji lub spoza lat 1970 do 9999. Pliki z dysku w pamięci podręcznej używają silnego `ETag` SHA-256 ze swoich bajtów, a pliki VFS `/app` używają skrótu paczki i i-węzła. Strumienie z dysku spoza pamięci podręcznej pomijają `ETag`, a kompresja osłabia silne wartości `ETag`.
- **Żądania warunkowe:** Rapira sprawdza `If-Match` lub `If-Unmodified-Since` przed `If-None-Match` lub `If-Modified-Since`. Niespełniony `If-Match` lub `If-Unmodified-Since` zwraca `412 Precondition Failed`. Pasujący `If-None-Match`, lub `If-Modified-Since`, gdy brak `If-None-Match`, zwraca `304 Not Modified` z `ETag`, `Last-Modified` i bez treści. Rapira ignoruje powtórzone nagłówki `If-Modified-Since` lub `If-Unmodified-Since`.
- **Zakresy bajtów:** Rapira ustawia `Accept-Ranges: bytes` w nieskompresowanych odpowiedziach `200` i `206`. Dla `GET` jeden prawidłowy zakres daje odpowiedź `206 Partial Content` z `Content-Range`. Wielkość liter w jednostce `bytes` nie ma znaczenia. Pozycje mogą mieć zera na początku. Rapira ignoruje puste elementy listy i ogranicza zbyt długi zakres od końca do rozmiaru pliku. Nieprawidłowe zakresy bajtów, `bytes=-0` i zakresy dla pustych plików dają odpowiedź `416 Range Not Satisfiable` bez wywołania PHP.
- **Pełne odpowiedzi:** Rapira ignoruje `Range` dla `HEAD`. Ignoruje też nieznane jednostki i żądania wielu zakresów.

Rapira sprawdza `If-Match` i `If-Range` względem wybranej pełnej odpowiedzi. Niepasujący lub powtórzony nagłówek `If-Range` zwraca pełną odpowiedź `200`. Skompresowana odpowiedź nie ma silnego znacznika `ETag`. Jeśli Rapira wybierze kompresję, silny znacznik nieskompresowanego pliku w `If-Match` daje odpowiedź `412`. Ten sam znacznik w `If-Range` daje pełną skompresowaną odpowiedź (`200`). Aby wznowić pobieranie z tym znacznikiem, wyślij `Accept-Encoding: identity`.

W odpowiedzi `206` dla pliku statycznego Rapira zawsze wysyła nieskompresowane bajty. Jeśli pełna odpowiedź może się różnić w zależności od kodowania, odpowiedź `206` zawiera też `Vary: Accept-Encoding`.

Middleware nie ustawia `Cache-Control`; w razie potrzeby skonfiguruj go na swoim reverse proxy.

## Pamięć podręczna plików

Wszystkie shardy I/O HTTP współdzielą jedną stałą pamięć podręczną plików w pamięci:

- Czas ważności wpisu (TTL): `1` sekunda.
- Maksymalny rozmiar pliku w pamięci podręcznej: `256` KiB (większe pliki są strumieniowane z dysku przy każdym żądaniu).
- Całkowita pojemność pamięci podręcznej: `16` MiB.

Po jednej sekundzie kolejne żądanie wykonuje `stat`, aby sprawdzić numer urządzenia, i-węzeł, czas modyfikacji, czas zmiany statusu (`ctime`) i długość. Jeśli wszystkie wartości się zgadzają, Rapira zachowuje buforowane bajty; w przeciwnym razie ładuje plik ponownie. Usunięte pliki przechodzą do PHP w ciągu jednej sekundy. Gdy pamięć podręczna jest pełna, najpierw usuwa wygasłe wpisy, a jeśli nadal jest pełna, pomija buforowanie nowych plików. Restart Rapiry czyści pamięć podręczną; przeładowanie ją zachowuje.

Przechowuj `root` na lokalnym dysku, ponieważ `stat` i `open` wykonują się w wątku sharda I/O obsługującego połączenie, a wolny nośnik opóźnia inne połączenia w tym shardzie.

Gdy `http.static.root` wskazuje katalog pod `/app` w trybie VFS, middleware serwuje niezmienne bajty VFS bezpośrednio z pamięci. Omija dyskową pamięć podręczną plików, więc jednosekundowy TTL, limit 256 KiB, limit 16 MiB oraz zasada dysku lokalnego nie obowiązują. Zobacz [VFS `/app` w pamięci](/pl/docs/packing#vfs).

<section class="faq-section">
<details class="faq-item">
<summary>Dlaczego pamięć podręczna nie wykryła mojego zmienionego pliku?</summary>
<div class="faq-answer">

Rapira może serwować plik z pamięci podręcznej przez maksymalnie jedną sekundę po zmianie. Po wygaśnięciu pamięć podręczna porównuje numer urządzenia, numer i-węzła, czas modyfikacji, czas zmiany statusu (`ctime`) i długość pliku. Najpierw zapisz dane do pliku tymczasowego. Następnie zmień jego nazwę na plik docelowy, aby zastąpić go atomowo. Rapira wykrywa nowy i-węzeł i aktualizuje `ETag` SHA-256, nawet jeśli czas modyfikacji i długość pozostają identyczne.

</div>
</details>
</section>

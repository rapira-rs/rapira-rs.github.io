---
title: Magazyn klucz-wartość
description: "Konfiguracja i użycie natywnej wtyczki klucz-wartość Rapiry ze sterownikami memory i Redis, asynchronicznymi operacjami Rapira\\Future oraz ustawieniami TOML [kv.<name>]."
---

Rapira zawiera natywną wtyczkę klucz-wartość do współdzielonego buforowania, przechowywania sesji oraz koordynacji między wątkami workerów PHP. Skonfiguruj każdy magazyn w sekcji `[kv.<name>]` pliku `rapira.toml` i korzystaj z niego w PHP przez `\Rapira\Kv\get_client()`.

W pliku binarnym serwera wbudowane są dwa sterowniki: `memory` do przechowywania w pamięci całego procesu oraz `redis` dla backendów Redis i Valkey. Każda operacja zwraca obiekt `Rapira\Future`. Rozpoczęcie operacji sieciowej wraca natychmiast, dzięki czemu PHP może nakładać na siebie komunikację sieciową w środowisku I/O hosta. Wywołanie `await()` blokuje wątek workera PHP do momentu nadejścia wyniku.

> [!NOTE]
> Natywny magazyn klucz-wartość i `Rapira\Future` są dostępne w wersji Rapira `v0.12.0` i nowszych.

## Włączanie magazynu klucz-wartość {#enabling}

Dodaj jedną lub więcej tabel `[kv.<name>]` obok `[http]` lub `[grpc]` w pliku `rapira.toml`:

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "index.php"
mode = "classic"

[kv.cache]
driver = "memory"
memory_limit_mb = 64

[kv.sessions]
driver = "redis"
url = "redis://127.0.0.1:6379/0"
prefix = "sess:"
```

Plik konfiguracyjny zawierający samo `[kv]` powoduje błąd startu; skonfiguruj `[http]` lub `[grpc]` w tym samym pliku. Pusta tabela `[kv]` również powoduje błąd startu. Każda tabela magazynu wymaga klucza `driver` (`"memory"` lub `"redis"`), a Rapira odrzuca nieznane sterowniki oraz nieznane klucze sterowników przy starcie.

Rapira zachowuje kolejność tabel `[kv.<name>]` z pliku `rapira.toml`. Wywołanie `$client->getStorageNames()` zwraca skonfigurowane nazwy dokładnie w tej kolejności. Pełny schemat kluczy TOML opisuje [Sekcja `[kv]`](/pl/docs/configuration/#kv).

> [!WARNING]
> Na Linuksie i macOS sygnały przeładowania (`SIGUSR2`, `SIGHUP`) poddają recyklingowi aplikacje PHP bez przeładowania ustawień `[kv]`. Zrestartuj Rapirę po zmianie `[kv.<name>]` w pliku `rapira.toml`.

## Sterowniki {#drivers}

### Sterownik memory {#driver-memory}

Sterownik `memory` zapewnia magazyn klucz-wartość w pamięci procesu, współdzielony między wszystkimi wątkami workerów PHP i pulami. Dane utrzymują się między żądaniami, recyklingiem aplikacji (`max_requests`) oraz przeładowaniami na Linuksie i macOS (`SIGUSR2`, `SIGHUP`), a zerują się po restarcie serwera.

```toml
[kv.cache]
driver = "memory"
memory_limit_mb = 64
key_limit_bytes = 4096
sweep_interval_sec = 60
```

Wszystkie klucze, typy i wartości domyślne dla `memory` opisuje [Sekcja `[kv]` (`memory`)](/pl/docs/configuration/#kv-memory).

Sterownik dzieli `memory_limit_mb` między niezależne shardy pamięci podręcznej, a każdy shard egzekwuje własny limit wagi. Każdy wpis waży `128` bajtów plus długość klucza i długość wartości. Pod presją pamięci pełny shard może usuwać wpisy przed upływem ich TTL, nawet gdy inne shardy mają wolne miejsce.

Gdy `value_limit_mb` nie jest ustawione, Rapira odejmuje `key_limit_bytes` oraz `128` bajtów narzutu od pojemności przyjmowania każdego shardu. Rapira zakłada co najmniej 1 MiB przed tym odliczeniem, jeśli `memory_limit_mb` na to pozwala. Ustaw `value_limit_mb` jawnie, gdy aplikacja wymaga gwarantowanego minimalnego rozmiaru wartości. Start kończy się błędem, jeśli `value_limit_mb` przekracza rozmiar, jaki pojedynczy shard może przyjąć w ramach `memory_limit_mb`.

Odczyty w `get()`, `getMany()`, `has()` oraz `setTtl()` leniwie odrzucają wygasłe klucze. Gdy `sweep_interval_sec` jest dodatnie, zadanie w tle okresowo skanuje magazyn, aby odzyskać nieodczytane wygasłe wpisy.

Operacje w pamięci wykonują się synchronicznie w pamięci procesu, ignorują limity czasu operacji (`withTimeout()`) i zwracają już zakończone obiekty `Rapira\Future`. Skonfigurowanie samych magazynów `memory` nie uruchamia wielowątkowego środowiska I/O.

### Sterownik Redis {#driver-redis}

Sterownik `redis` łączy się z bazą Redis lub Valkey przez TCP, TLS albo gniazda domeny Unix. Obsługuje serwery standalone, Redis Cluster oraz Redis Sentinel z użyciem wielowątkowego środowiska I/O hosta.

Skonfiguruj dokładnie jeden klucz topologii: `url`, `cluster` lub `sentinel`. Rapira nawiązuje połączenie od razu podczas uruchamiania i kończy start błędem, jeśli backend jest nieosiągalny w czasie `connect_timeout_ms`. Wszystkie klucze, typy i wartości domyślne dla `redis` opisuje [Sekcja `[kv]` (`redis`)](/pl/docs/configuration/#kv-redis).

#### Standalone

```toml
[kv.sessions]
driver = "redis"
url = "redis://127.0.0.1:6379/0"
prefix = "sess:"
timeout_ms = 5000
connect_timeout_ms = 2000
resp3 = false
```

Obsługiwane schematy URL to `redis://` (zwykły TCP), `rediss://` (TLS z wbudowanymi głównymi certyfikatami WebPKI) oraz `redis+unix://` na Linuksie i macOS (na przykład `redis+unix:///run/redis.sock`). Windows odrzuca adresy URL `redis+unix://` przy uruchomieniu. Opcjonalne klucze `username`, `password`, `db` i `resp3` nadpisują pola odczytane z `url`. Pominięcie `resp3` zachowuje parametr zapytania `?protocol=resp3` z `url`, natomiast jawne `resp3 = false` wymusza RESP2.

#### Cluster

```toml
[kv.catalog]
driver = "redis"
cluster = ["redis://127.0.0.1:7001", "redis://127.0.0.1:7002"]
prefix = "cat:"
```

Tryb Cluster odrzuca `db` i `service_name`. Zapisy wsadowe (`setMany()`), usuwanie wsadowe (`deleteMany()`) oraz `clear()` grupują klucze według slotu skrótu CRC16, dzięki czemu każda partia trafia do jednego węzła głównego (primary). Klucze współdzielące znacznik skrótu `{tag}` trafiają do tego samego slotu. Ustawienie `resp3 = true` włącza RESP3, a `resp3 = false` wymusza RESP2 na wszystkich węzłach początkowych; pominięcie `resp3` dziedziczy protokół z początkowych adresów URL i odrzuca mieszane protokoły. Tryb Cluster odrzuca też gniazda Unix, mieszane tryby TLS, mieszane lub asymetryczne dane logowania w URL, gdy `username` lub `password` nie są ustawione, oraz różne bazy danych między węzłami początkowymi. Odzyskiwanie połączenia Cluster w tle ma 1-sekundowy okres wyciszenia.

#### Sentinel

```toml
[kv.sessions]
driver = "redis"
sentinel = ["redis://127.0.0.1:26379", "redis://127.0.0.1:26380"]
service_name = "mymaster"
db = 0
```

Tryb Sentinel wymaga niepustego `service_name`. Każdy adres URL w `sentinel` musi używać tego samego trybu TLS (wszystkie `redis://`, wszystkie `rediss://` albo wszystkie `rediss://.../#insecure`). Połączenia z węzłem primary dziedziczą ten schemat TLS automatycznie.

Nienaprawialne błędy połączenia, `READONLY`, `MASTERDOWN` oraz przekroczenia limitu czasu operacji wyzwalają jedno odświeżenie węzła primary w tle (z czasem odnowienia 500 ms) poza limitem czasu operacji wywołującego. Udane odczyty mogą być kontynuowane na zdegradowanym węźle primary, dopóki zapis lub błąd nie wyzwoli odświeżenia. Rapira zwraca do PHP pierwotny wyjątek `StorageException` bez automatycznego ponawiania nieudanej operacji.

#### Precyzja TTL, `clear()` i główne certyfikaty TLS

Czasy TTL w Redis używają precyzji milisekundowej (`PX` i `PEXPIRE`). Dodatnie wartości TTL w mikrosekundach są zaokrąglane w górę do pełnych milisekund z minimum `1` milisekundy (od `1` do `1000` mikrosekund daje `1` milisekundę).

`clear()` działa wyłącznie na skonfigurowanym zakresie magazynu:

- **Standalone lub Sentinel bez `prefix`:** Uruchamia `FLUSHDB ASYNC` na skonfigurowanej bazie danych.
- **Standalone lub Sentinel z `prefix`:** Skanuje pasujące klucze przez `SCAN` (`COUNT 500`) przy użyciu wzorca glob z zabezpieczonymi znakami specjalnymi i usuwa je przez `UNLINK`.
- **Cluster:** Weryfikuje pełne pokrycie wszystkich 16 384 slotów węzłów primary przez `CLUSTER SLOTS`, skanuje każdy węzeł primary i usuwa pasujące klucze przez `UNLINK` w podziale na sloty skrótu.

> [!NOTE]
> Połączenia TLS (`rediss://`) ufają wbudowanym głównym certyfikatom WebPKI Mozilli i ignorują magazyn certyfikatów systemu operacyjnego. Używaj certyfikatów podpisanych przez publiczny urząd certyfikacji WebPKI albo zakończ prywatny TLS w lokalnym proxy.

## API PHP {#php-api}

API PHP dla KV działa w trybach [Classic](/pl/docs/classic/), [Worker](/pl/docs/worker/) i [Dispatcher](/pl/docs/dispatcher/) pod `rapira serve`.

Wywołaj `\Rapira\Kv\get_client()`, aby uzyskać uchwyt `Rapira\Kv\KvClient`. Jeśli `[kv]` nie jest skonfigurowane w `rapira.toml`, `\Rapira\Kv\get_client()` rzuca `Rapira\Exception\NoClientError`.

| Metoda | Sygnatura | Zachowanie |
| --- | --- | --- |
| `Rapira\Kv\get_client` | `get_client(): KvClient` | Zwraca uchwyt klienta KV albo rzuca `Rapira\Exception\NoClientError`. |
| `KvClient::getStorage` | `getStorage(string $name): KvStorage` | Zwraca uchwyt nazwanego magazynu albo rzuca `Rapira\Kv\Exception\NoStorageError`. |
| `KvClient::getStorageNames` | `getStorageNames(): array` | Zwraca `list<non-empty-string>` w kolejności z `rapira.toml`. |
| `KvStorage::name` | `name(): string` | Zwraca skonfigurowaną nazwę tego magazynu. |
| `KvStorage::withTimeout` | `withTimeout(?int $timeout): static` | Zwraca nowy uchwyt magazynu ograniczony czasem `$timeout` mikrosekund (`null` przywraca skonfigurowany limit); oryginalny uchwyt pozostaje bez zmian; rzuca `\ValueError`, gdy `$timeout < 1`. |
| `KvStorage::get` | `get(string $key): Future` | Rozstrzyga się do `string`, gdy klucz istnieje, albo `null`, gdy nie istnieje lub wygasł. |
| `KvStorage::getMany` | `getMany(array $keys): Future` | Rozstrzyga się do `array<array-key, string>` z istniejącymi kluczami w żądanej kolejności. |
| `KvStorage::has` | `has(string $key): Future` | Rozstrzyga się do `bool` (`true`, gdy klucz istnieje i nie wygasł). |
| `KvStorage::set` | `set(string $key, string $value, ?int $ttl = null): Future` | Zapisuje `$value` z opcjonalnym `$ttl` w mikrosekundach (`>= 1`); rozstrzyga się do `null`. |
| `KvStorage::setMany` | `setMany(array $values, ?int $ttl = null): Future` | Zapisuje wszystkie pary klucz-wartość z opcjonalnym `$ttl` w mikrosekundach; nieatomowe; rozstrzyga się do `null`. |
| `KvStorage::delete` | `delete(string $key): Future` | Usuwa `$key` (brakujące klucze kończą się sukcesem); rozstrzyga się do `null`. |
| `KvStorage::deleteMany` | `deleteMany(array $keys): Future` | Usuwa wszystkie klucze z `$keys` (nieatomowe; brakujące klucze kończą się sukcesem); rozstrzyga się do `null`. |
| `KvStorage::setTtl` | `setTtl(string $key, ?int $ttl): Future` | Ustawia `$ttl` w mikrosekundach (`>= 1`) albo usuwa wygasanie (`null`); rozstrzyga się do `bool` (`false`, gdy nie istnieje lub wygasł). |
| `KvStorage::clear` | `clear(): Future` | Usuwa wszystkie wpisy w skonfigurowanym zakresie tego magazynu; rozstrzyga się do `null`. |

Reguły dotyczące kluczy i wartości obowiązujące we wszystkich sterownikach:

- **Ciągi binarne:** Klucze i wartości są dowolnymi ciągami bajtów. Pusty ciąg (`""`) jest prawidłową zapisaną wartością odróżnianą od `null`.
- **Walidacja synchroniczna:** Puste klucze, klucze dłuższe niż `key_limit_bytes`, wartości większe niż `value_limit_mb` oraz `$ttl < 1` rzucają `\ValueError` natychmiast przed rozpoczęciem operacji. Elementy niebędące ciągami znaków w `getMany()`, `deleteMany()` lub `setMany()` rzucają `\TypeError` natychmiast.
- **Numeryczne klucze tablic PHP:** PHP konwertuje kanoniczne dziesiętne klucze całkowite w postaci tekstowej (takie jak `"42"`) na klucze tablicowe `int` w wynikach `getMany()`. Przekazanie kluczy `int` PHP do `setMany()` konwertuje je na ciągi dziesiętne.
- **Błędy backendu:** Nieosiągalne serwery, błędy protokołu i przekroczenia `timeout_ms` sterownika odrzucają zwrócony obiekt `Future` wyjątkiem `Rapira\Kv\Exception\StorageException` podczas wywołania `await()`.
- **Limity czasu na uchwyt:** `$storage->withTimeout($timeout)` zwraca nowy uchwyt z limitem czasu operacji `$timeout` mikrosekund (`null` przywraca `timeout_ms`), nie zmieniając oryginalnego uchwytu. Limit czasu biegnie od wywołania metody magazynu (nie od `await()`) i obejmuje połączenie, ponowne połączenie oraz odpowiedź. Operacje po przekroczeniu czasu kończą się wyjątkiem `StorageException` (nie `TimeoutException`). Sterownik `memory` działa synchronicznie w locie i ignoruje ten limit czasu.
- **Nieudane zapisy:** Jeśli `set()`, `setMany()`, `delete()`, `deleteMany()`, `setTtl()` lub `clear()` rzuci `StorageException` (w tym po przekroczeniu czasu lub utracie połączenia po wysłaniu), wynik zapisu jest nieznany. Backend mógł zastosować zapis w całości lub w części; wywołujący, który musi mieć pewność, musi odczytać wartość ponownie.

### Podstawowe użycie (tryb Classic)

Ten skrypt wejściowy działa w trybie `mode = "classic"` z powyższej konfiguracji:

```php
<?php

declare(strict_types=1);

$client = \Rapira\Kv\get_client();
$cache = $client->getStorage('cache');

// Zapisz wartość na 60 sekund (TTL używa mikrosekund).
$cache->set('user:42', '{"role":"admin"}', 60_000_000)->await();

$raw = $cache->get('user:42')->await();
if ($raw !== null) {
    $cache->setTtl('user:42', 120_000_000)->await();
}

$entries = $cache->getMany(['user:42', 'user:99'])->await();
$cache->delete('user:42')->await();
```

### Nakładanie operacji asynchronicznych (tryb Classic)

W przypadku sterowników sieciowych takich jak `redis` najpierw rozpocznij wszystkie operacje. Następnie wywołaj `await()` na każdym obiekcie `Future`. Środowisko I/O hosta wykonuje oczekujące operacje współbieżnie:

```php
<?php

declare(strict_types=1);

$sessions = \Rapira\Kv\get_client()->getStorage('sessions');

$profileFuture = $sessions->get('profile:42');
$prefsFuture = $sessions->get('prefs:42');
$flagsFuture = $sessions->get('flags:42');

$profile = $profileFuture->await();
$prefs = $prefsFuture->await();
$flags = $flagsFuture->await();
```

### Autouzupełnianie w IDE i analiza statyczna

Dodaj [`rapira.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira.stub.php), [`rapira_kv.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/plugins/kv/rapira_kv.stub.php) i [`rapira_exception.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira_exception.stub.php) do swojego projektu, aby uzyskać podpowiadanie w IDE. Pełne definicje typów generycznych PHPDoc zawiera repozytorium [`rapira-rs/contract`](https://github.com/rapira-rs/contract).

## Praca z `Rapira\Future` {#futures}

Wtyczki klienckie zwracają obiekty `Rapira\Future` reprezentujące operacje po stronie hosta:

| Metoda | Sygnatura | Zachowanie |
| --- | --- | --- |
| `isComplete` | `isComplete(): bool` | Zwraca `true`, gdy wynik lub błąd jest gotowy; nigdy nie blokuje. |
| `await` | `await(int $timeout = -1): mixed` | Czeka na wynik, rzuca wyjątek operacji w razie błędu albo rzuca `Rapira\Exception\TimeoutException` po upływie `$timeout`. |

Najważniejsza semantyka `Future`:

- **Blokowanie workera:** Rozpoczęcie operacji nigdy nie blokuje PHP. Wywołanie `await()` z `-1` lub dodatnim limitem czasu blokuje wątek workera PHP do zakończenia operacji albo upływu limitu czasu. W trybie Dispatcher to oczekiwanie wstrzymuje pozostałe Fibery w tym workerze. Używaj `isComplete()` lub `await(0)` do nieblokującego sprawdzania wewnątrz harmonogramu Fiberów.
- **Argument limitu czasu:** `$timeout` podaje się w mikrosekundach. `-1` (domyślnie) czeka bez limitu czasu wywołującego, `0` sprawdza bez blokowania, a wartości dodatnie czekają maksymalnie przez ten czas. Przekazanie `$timeout < -1` rzuca `\ValueError`.
- **Ponowna próba po limicie czasu:** Gdy upłynie `$timeout`, `await()` rzuca `Rapira\Exception\TimeoutException`, podczas gdy sama operacja działa dalej. Możesz później wywołać `await()` ponownie na tym samym obiekcie `Future`.
- **Idempotentne `await()`:** Ponowne wywołanie `await()` na zakończonym obiekcie `Future` zwraca tę samą wartość albo rzuca ponownie tę samą instancję obiektu wyjątku (`===`).
- **Operacje bez `await()`:** Wywołanie metody magazynu uruchamia operację natychmiast i wykonuje ją do końca nawet wtedy, gdy porzucisz obiekt `Future` bez wywołania `await()`. Operacje bez `await()` mogą trwać dłużej niż bieżące żądanie, nie mają gwarantowanej kolejności zakończenia względem siebie i logują błędy w celu `rapira` na poziomie `error` z polem `plugin = "kv"`.
- **Timery wykonania PHP i watchdog:** `await()` wstrzymuje linuksowe timery wykonania PHP per wątek (`max_execution_time`) i respektuje pozostały budżet czasu rzeczywistego. Na Windowsie `max_execution_time` pozostaje aktywny podczas `await()`, a `await()` sprawdza go co 10 ms. Na wszystkich platformach `await()` wybudza się natychmiast, gdy zadziała [`request_terminate_timeout_secs`](/pl/docs/process-model/#pool-management).

## Logi i zamykanie {#logging-and-shutdown}

- **Cele logowania:** Komunikaty uruchamiania magazynów (`info`), błędy odświeżania węzła primary w Sentinel (`warn`) oraz ostrzeżenia zamykania sterowników (`warn`) emitowane są pod celem `kv`. Błędy operacji `Future` bez `await()` emitowane są pod celem `rapira` na poziomie `error` z polem `plugin = "kv"`. Zobacz [Logi](/pl/docs/logging/#per-target-overrides).
- **Kontrolowane zamykanie:** Po zatrzymaniu workerów PHP Rapira wygasza trwające operacje `Future` i zamyka sterowniki KV w pozostałym budżecie czasu [`[server].stop_timeout_secs`](/pl/docs/configuration/#server). Jeśli termin upłynie przy niezakończonych operacjach `Future`, Rapira loguje ostrzeżenie w celu `rapira` i kończy działanie. Drugi sygnał `SIGTERM` lub `SIGINT` (lub `Ctrl-C` / `Ctrl-Break` na Windowsie) wymusza natychmiastowe wyjście z kodem `130`.

<section class="faq-section">
<details class="faq-item">
<summary>Czy sterownik memory zachowuje dane podczas przeładowań SIGUSR2?</summary>
<div class="faq-answer">

Tak. Magazyny KV w pamięci działają w procesie hosta poza stertami workerów PHP. Recykling aplikacji (`max_requests`) i przeładowania (`SIGUSR2`, `SIGHUP`) zachowują wpisy w pamięci. Restart procesu `rapira` je usuwa.

</div>
</details>
<details class="faq-item">
<summary>Dlaczego czasy TTL w KV są w mikrosekundach zamiast sekund?</summary>
<div class="faq-answer">

Wszystkie interfejsy limitów czasu i TTL w PHP Rapiry (`Dispatcher::receive()`, `Future::await()` oraz czasy TTL w KV) używają całkowitych mikrosekund dla spójności. Sterownik `memory` śledzi terminy z dokładnością nanosekundową, a sterownik `redis` zaokrągla dodatnie czasy TTL w mikrosekundach w górę do co najmniej `1` milisekundy.

</div>
</details>
<details class="faq-item">
<summary>Dlaczego \Rapira\Kv\get_client() rzuca NoClientError?</summary>
<div class="faq-answer">

`\Rapira\Kv\get_client()` rzuca `Rapira\Exception\NoClientError`, gdy plik `rapira.toml` nie zawiera żadnej tabeli `[kv.<name>]`. Dodaj co najmniej jedną tabelę `[kv.<name>]` do `rapira.toml`. Zrestartuj Rapirę, aby wczytać nową konfigurację.

</div>
</details>
</section>

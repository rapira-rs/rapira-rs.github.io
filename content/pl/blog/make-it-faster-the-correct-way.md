---
title: "'Zrób to szybciej' we właściwy sposób"
date: 2026-12-08
description: "Jak znajdujemy i naprawiamy rzeczywiste wąskie gardła wydajności w Rapirze, używając przypinania do rdzeni CPU, kompilacji release ze wskaźnikami ramki, narzędzia perf, wykresów flamegraph, wielomaszynowego środowiska testowego oraz PGO."
author: Rapira Team
image: /blog/make-it-faster-the-correct-way/preview.jpg
imageDark: /blog/make-it-faster-the-correct-way/preview-dark.jpg
---

Poproszenie inżyniera lub agenta AI o "zrobienie tego szybciej" zwykle generuje tylko szum. Bez pomiarów zgadujesz, gdzie ucieka czas CPU. Dodajesz spekulacyjne bufory cache, przepisujesz alokacje w rzadko wykonywanym kodzie i robisz pojedynczy test na nieprzypiętym do rdzeni laptopie.

Prawdziwa optymalizacja podąża za ścisłą pętlą. Najpierw izolujesz sprzęt i odtwarzasz obciążenie. Następnie profilujesz zoptymalizowany plik binarny z symbolami i odczytujesz liczniki oraz wykresy flamegraph. Na końcu naprawiasz tylko to, co wykazał profil, i weryfikujesz zmianę względem zmierzonego szumu.

Przyjrzyjmy się rzeczywistej regresji z naszego panelu benchmarków. W [PR #355](https://github.com/rapira-rs/rapira/pull/355) dodaliśmy kontrolę dowiązań symbolicznych (symlink containment) do [serwowania plików statycznych](/pl/docs/static-files/). Wszystkie testy jednostkowe i end-to-end przeszły pomyślnie. Po scaleniu [rapira.rs/benchmarks](https://rapira.rs/benchmarks/) oznaczył czerwony spadek na `hello-rapira-dispatcher-static`. Przepustowość spadła o `36.15%`, z `359,801` do `229,716 req/s`, a opóźnienie `p99` wzrosło o `31.17%`, z `2.75 ms` do `3.61 ms`. Tymczasem `hello-rapira-dispatcher` bez middleware statycznego przesunął się o `+0.81%`, co pozostało poniżej naszego progu szumu `2.5%`.

{{< static-regression-chart title="Przepustowość hello-rapira-dispatcher-static vs 2aa0751" y_axis="Zmiana przepustowości (%)" noise_label="Pasmo szumu A/A (+-2.5%)" reg_title="PR #355 (-36.15%)" reg_sub="canonicalize() na każdy miss" fix_title="PR #415 (+22.44%)" fix_sub="metadata() + cache dla root" >}}

Panel od razu wyizolował zmianę do jednego middleware przy brakach w cache. Oba warianty `hello` odpytują `GET /?name=you` i uruchamiają ten sam skrypt PHP. Różniły się wyłącznie obecnością middleware `[http.static]`. Oto dokładny proces inżynierski, który zamienił tę regresję `-36.15%` w zysk `+22.44%` powyżej poziomu bazowego.

## Przypinaj procesy do rozłącznych rdzeni CPU

Nieprzypięte do rdzeni benchmarki na jednym hoście często dają niemożliwe wyniki. Gdy serwer i generator obciążenia współdzielą rdzenie, wątki rywalizują o czas CPU i migrują między kompleksami pamięci podręcznej L3 (CCD). Każda migracja między CCD unieważnia lokalne linie cache i powoduje ogromną wariancję planisty.

Trafiliśmy na podręcznikowy przykład podczas testowania spanów hosta OpenTelemetry na maszynie wirtualnej KVM z 32 vCPU działającej na procesorze AMD Ryzen 9 9950X3D. Przetestowaliśmy 4-workerowy tryb HTTP dispatcher (`wrk -t4 -c64`, 5 s rozgrzewki, 10 s pomiaru) w trzech trybach: wyłączone śledzenie, `always_off` oraz `always_on`. Bez przypięcia do rdzeni rejestrowanie i eksportowanie `56.5 MB` spanów wyglądało o `12%` do `14%` szybciej niż całkowite wyłączenie śledzenia. Nawet odwrócenie kolejności przebiegów z `always_on` z powrotem do wyłączonego śledzenia utrzymało ten odwrócony porządek.

| Tryb | Bez przypięcia w przód (`a -> b -> c`) | Bez przypięcia odwrotnie (`c -> b -> a`) | Z przypięciem (`0-7` vs `19,20,25-30`) | Różnica z przypięciem | `p99` z przypięciem |
| --- | ---: | ---: | ---: | ---: | --- |
| OTel wyłączony (`a`) | 382,276 req/s | 390,340 req/s | 575,417 req/s | 0.00% | 484 / 460 us |
| `always_off` (`b`) | 406,691 req/s | 412,344 req/s | 560,268 req/s | -2.63% | 699 / 671 us |
| `always_on` (`c`) | 437,198 req/s | 431,951 req/s | 516,811 req/s | -10.18% | 1.01 / 1.11 ms |

Gość KVM ukrywał dwukompleksową topologię pamięci L3 (dual-CCD) fizycznego procesora Ryzen 9 9950X3D. Migracje między vCPU obniżyły przepustowość bazową o około `32%` i zamaskowały koszt śledzenia na żądanie. Przypięcie procesu `rapira` i lokalnego kolektora OTLP do vCPU `0-7`, a `wrk` do rozłącznych bezczynnych vCPU `19,20,25-30` rozwiązało oba problemy. Przepustowość bazowa wzrosła do `575,417 req/s`, a prawdziwa kolejność kosztów powróciła przy rozrzucie między rundami poniżej `1%`.

Stosuj cztery zasady, gdy uruchamiasz benchmarki lokalnie na jednym hoście:

- **Najpierw sprawdź obciążenie hosta:** przejrzyj `/proc/stat` lub `mpstat -P ALL`, aby wykluczyć zaszumione rdzenie używane przez inne procesy.
- **Rozdziel rdzenie serwera i klienta:** użyj `taskset -c`, aby umieścić serwer i klienta na rozłącznych rdzeniach.
- **Zweryfikuj zapas mocy klienta:** upewnij się, że generator obciążenia nie jest nasycony. Narzędzia takie jak `ghz` i `k6` zużywają w przybliżeniu 4x więcej czasu CPU niż Rapira na jedno wywołanie gRPC.
- **Naprzemienna kolejność i testy A/A:** wykonuj pary przebiegów `A -> B -> B -> A` w tej samej konfiguracji. Najpierw zmierz `A` względem `A`, aby poznać poziom szumu.

Po włączeniu przypinania do rdzeni odtworzyliśmy regresję PR #355 lokalnie (`workers = 2`, PHP `8.6.1-dev` ZTS). Przypięliśmy `rapira` do rdzeni `0-7` i uruchomiliśmy `wrk -t8 -c256 -d10s --latency` na rdzeniach `8-15`:

```bash
taskset -c 0-7 ./rapira serve static.toml &
taskset -c 8-15 wrk -t8 -c256 -d10s --latency 'http://127.0.0.1:8080/?name=you'
```

Dla `GET /?name=you` przepustowość spadła z `578,608 req/s` (`#354`) do `316,165 req/s` (`#355`, `-45.4%`). Dla `GET /nonexistent?name=you` przepustowość spadła z `456,339 req/s` do `297,125 req/s` (`-34.9%`). Trafienia w plik z pamięci podręcznej pod `/expect.txt` pozostały szybkie (`799,307` vs `810,359 req/s`), a wyłączenie `[http.static]` nie wykazało żadnej zmiany (`734,686` vs `734,296 req/s`).

## Kompiluj plik binarny release z symbolami i wskaźnikami ramki

Nigdy nie optymalizuj na podstawie niezoptymalizowanej kompilacji debugowej `-O0`. Kompilacje debugowe pomijają rozwijanie funkcji (inlining), pozostawiają maszyny stanów iteratorów rozwinięte i dodają sprawdzanie przepełnienia liczb całkowitych. Gorące punkty w pliku debugowym często znikają w trybie release, podczas gdy prawdziwe wąskie gardła pozostają ukryte.

Zamiast tego zbuduj swój dokładny profil release z włączonymi informacjami debugowymi DWARF oraz wskaźnikami ramki. Dla Rapiry (`lto = "thin"`, `codegen-units = 1` w `Cargo.toml`) uruchom:

```bash
CARGO_PROFILE_RELEASE_DEBUG=true \
RUSTFLAGS="--cfg tokio_unstable -C force-frame-pointers=yes" \
cargo build --release --bin rapira
```

> [!NOTE]
> **Dlaczego `--cfg tokio_unstable` znajduje się w `RUSTFLAGS`**
>
> `--cfg tokio_unstable` nie jest flagą profilującą ani testową. To standardowa flaga budowania Rapiry w kompilacjach lokalnych, CI oraz wydaniach binarnych. Rapira włącza funkcję `io-uring` biblioteki Tokio w `Cargo.toml`, dzięki czemu odczyty plików `tokio::fs` mogą korzystać z `io_uring` na Linuksie, gdy jądro na to pozwala. Tokio wymaga `--cfg tokio_unstable` dla `io-uring`, więc zachowaj ją przy ustawianiu własnych flag `RUSTFLAGS`. Jedynie `CARGO_PROFILE_RELEASE_DEBUG=true` i `-C force-frame-pointers=yes` pełnią tu rolę flag profilujących. Zobacz [Budowanie ze źródeł](/pl/docs/intro/build-from-source/), aby poznać standardowe flagi budowania.

Ta sama zasada dotyczy każdej natywnej biblioteki współdzielonej (`.so`), którą Twój proces linkuje lub ładuje w czasie działania. Jeśli dowolna biblioteka `.so` nie ma symboli debugowych ani wskaźników ramki, stosy wywołań zatrzymują się na nieznanych ramkach w momencie wejścia wykonania do tej biblioteki. Natywne zależności `.so` wymagają flag `-O2 -g -fno-omit-frame-pointer` lub pasujących symboli `debuginfod` w dystrybucjach zachowujących wskaźniki ramki. Na architekturze `x86_64` potwierdzisz obecność wskaźników ramki w dowolnym pliku `.so`, sprawdzając w zdezasemblowanym prologu funkcji obecność instrukcji `push %rbp; mov %rsp,%rbp`.

W Rapirze konkretnym przypadkiem tej zasady jest `libphp.so`, dlatego sprawdzamy funkcję `execute_ex`, aby zachować pełne stosy workerów PHP. Gdy profilujesz za pomocą `rapira-rs/benchmarks`, przekaż `FRAME_POINTERS=1`, aby dodać `-C force-frame-pointers=yes` do kompilacji serwera.

Wskaźniki ramki rozwiązują dwie częste pułapki profilowania, które zaobserwowaliśmy w plikach binarnych Rusta z thin LTO:

- **Unikaj `--call-graph=dwarf` przy thin LTO:** przy `lto = "thin"` i `codegen-units = 1` odwijanie stosu DWARF zatrzymywało się na pierwszej ramce Rusta. Odwijanie za pomocą wskaźników ramki (`--call-graph=fp`) rozwiązało czysto `99.9%` stosów.
- **Używaj `--no-inline` z `perf script`:** syntetyczne rozwijanie wywołań inline w plikach binarnych LTO wstawia mylące łańcuchy `drop` i zliczania referencji.

Użyj kompilacji ze wskaźnikami ramki do wyszukiwania gorących punktów. Końcowe różnice przepustowości potwierdzaj na zwykłej kompilacji release.

## Analizuj liczniki sprzętowe i profile CPU za pomocą perf

Zacznij od `perf stat`, zanim otworzysz drzewo wywołań. Liczniki sprzętowe pokazują, czy spowolnienie wynika z dodatkowych instrukcji, chybień pamięci podręcznej, błędnych przewidywań skoków czy przełączeń kontekstu planisty.

> [!WARNING]
> **Goście KVM: uważaj na pułapki hypervisora przy `perf -p` dla pojedynczego PID**
>
> Wewnątrz gościa KVM polecenie `perf stat -p <pid>` wywołuje pułapki hypervisora `amd_pmu_v2_enable_all` (`native_write_msr`) przy każdym przełączeniu `futex` i `epoll`. W naszych testach OpenTelemetry monitorowanie per-PID obniżyło przepustowość o około `64%` (płaskie `~206k req/s` we wszystkich trybach). Gdy serwer pozostaje przypięty do rdzeni `0-7`, monitoruj te rdzenie flagą `-C 0-7` zamiast `-p <pid>`. Monitorowanie całych rdzeni CPU wyeliminowało pułapki, przywróciło przepustowość `551.6k req/s`, utrzymało liczniki na poziomie `100.0%` i nie zgubiło żadnej próbki.

Uruchom `perf stat` oraz `perf record` na przypiętych rdzeniach serwera podczas ustabilizowanego obciążenia:

```bash
# 1. Zmierz liczniki sprzętowe na przypiętych rdzeniach serwera 0-7
perf stat -C 0-7 -e cycles,instructions,cache-references,cache-misses,branches,branch-misses,context-switches -- sleep 8

# 2. Próbkuj stosy wywołań CPU ze wskaźnikami ramki
perf record -C 0-7 -F 499 --call-graph=fp -o pr355.perf.data -- sleep 8

# 3. Wypisz najcięższe drzewa wywołań (inclusive) i porównaj dwa profile
perf report -i pr355.perf.data --stdio --no-inline --percent-limit 1
perf diff pre-static.perf.data pr355.perf.data
```

Oto co narzędzie `perf stat` wypisało dla `GET /?name=you` oraz `GET /nonexistent?name=you` przed commitem `eed58801` i po nim:

| Kompilacja | Endpoint | Req/s | Cykle/żądanie | Instrukcje/żądanie | IPC | Skoki/żądanie | Chybienia cache % |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `pre-static` (`13855cc0`) | `/?name=you` | 426,085 | 63,152 | 44,270 | 0.70 | 8,715 | 6.45% |
| `eed58801` | `/?name=you` | 260,093 | 124,394 (+97%) | 121,934 (+175%) | 0.98 | 24,758 (+184%) | 2.84% |
| `pre-static` (`13855cc0`) | `/nonexistent?name=you` | 338,918 | 80,564 | 58,828 | 0.73 | 11,711 | 6.43% |
| `eed58801` | `/nonexistent?name=you` | 244,530 | 126,670 (+57%) | 123,331 (+110%) | 0.97 | 24,850 (+112%) | 2.81% |

Zwróć uwagę na pułapkę w licznikach. Liczba instrukcji na cykl (IPC) wzrosła z `0.70` do `0.98`, a odsetek chybień pamięci podręcznej spadł o połowę. Stało się tak, ponieważ CPU wykonywał zwartą, przyjazną dla cache pętlę wywołań systemowych trzy razy dłużej na każde żądanie. Zawsze dziel liczbę cykli i instrukcji przez liczbę ukończonych żądań, zamiast ufać surowemu IPC lub współczynnikom chybień.

Następnie `perf report --stdio` pokazał, dlaczego liczba cykli na żądanie się podwoiła. Czas wewnątrz `StaticFiles::on_request` skoczył z `13.32%` do `44.86%` wszystkich próbek (`32,603` próbki w `eed58801`). Niemal cały ten wzrost skupił się w jednym łańcuchu wywołań: `CachingBackend::resolve_allowed` (`38.13%`), `std::sys::fs::unix::canonicalize` (`36.19%`), `libc::__readlink` (`34.19%`) oraz funkcja jądra `__x64_sys_readlink` (`24.17%`).

Uruchomienie `strace` na pojedynczym żądaniu wyjaśniło dokładną liczbę wywołań systemowych. Na Linuksie funkcja `realpath()` z glibc wykonuje jedno wywołanie systemowe `readlink()` dla każdego segmentu ścieżki od `/` w dół aż do liścia. Przed commitem `eed58801` żądanie `GET /?name=you` wykonywało jedno wywołanie `statx` na statycznym katalogu głównym. Commit `eed58801` wywoływał `std::fs::canonicalize()` zarówno na ścieżce docelowej, jak i na `self.root`, zanim sprawdził, czy ścieżka istnieje lub czy jest katalogiem. Zmieniło to jedno wywołanie `statx` w `18` wywołań `readlink` plus `1` wywołanie `statx` lokalnie (`10` wywołań `readlink` na krótszej ścieżce w CI). Dla `/nonexistent?name=you` komponent `ServeDir` z `tower-http` pochłania błąd `NotFound` w trakcie `is_dir()` i mimo to wywołuje `open()`, generując `20` wywołań `readlink` na każdy miss.

## Analizuj wykresy flamegraph

Tabele tekstowe z `perf report` pokazują głównych wywołujących, natomiast wykresy flamegraph odsłaniają cały budżet czasu CPU na jednym ekranie. Przekonwertuj wyjście `perf script --no-inline` na wykres SVG narzędziami `FlameGraph` Brendana Gregga albo wczytaj zwinięte stosy do `go tool pprof`:

```bash
# Wykres flamegraph dla pojedynczego przechwycenia
perf script -i pr355.perf.data --no-inline | stackcollapse-perf.pl | flamegraph.pl --minwidth 0.5 > pr355.svg

# Różnicowy flamegraph (czerwony = regresja, niebieski = poprawa)
difffolded.pl pre-static.folded pr355.folded | flamegraph.pl > diff.svg
```

{{< flamegraph-diagram title="Flamegraph PR #355: GET /?name=you (32,603 próbek, rdzenie 0-7)" y_axis="Głębokość stosu" x_axis="Udział w łącznej liczbie próbek CPU (nie czas rzeczywisty)" all_label="wszystko (32,603 próbek, rdzenie 0-7)" io_label="rapira-io-* (shardy HTTP I/O, ~78%)" php_label="rapira-http-* (~22%)" tcp_label="hyper / tokio / TCP jądra (~33%)" plateau_title="Szerokie plateau = hotspot liścia" plateau_sub="18 wywołań readlink() na miss" side_title="Wtórne koszty przy miss" side_sub="statx (2.5%) + RwLock::write (1.2%)" >}}

Czytaj wykres flamegraph według czterech zasad:

- **Szerokość oznacza udział CPU, nie czas:** oś X sortuje ramki równorzędne alfabetycznie i skaluje ich szerokość według liczby próbek. Szerszy prostokąt zużywa więcej CPU.
- **Wysokość oznacza głębokość stosu:** dolne prostokąty to korzenie wątków (takie jak `rapira-io-*` i `rapira-http-*` w Rapirze), a stosy wznoszące się ku górze prowadzą do aktywnego kodu w liściach.
- **Szukaj szerokich górnych plateau:** szeroki górny pasek taki jak `__x64_sys_readlink` bezpośrednio spala czas CPU. Prześledź stos w dół, aby zobaczyć, dlaczego funkcja nadrzędna go wywołuje.
- **Rozdzielaj grupy wątków i porównuj różnice:** analizuj wątki I/O osobno od wątków workerów (w Rapirze shardy `rapira-io-*` względem workerów PHP `rapira-http-*`). Różnicowe wykresy flamegraph wyróżniają regresje na czerwono, a przyspieszenia na niebiesko.

Analiza całej szerokości `StaticFiles::on_request` ujawniła również trzy wtórne koszty obsługi miss, których zgadywanie nigdy nie wykrywa:

- **Bezwarunkowe blokady zapisu:** `CachingBackend` pobierał `RwLock<Store>::write()` przy każdym miss w cache, nawet dla nieistniejących kluczy, co kosztowało `1.16%` do `1.64%` czasu CPU.
- **Alokacja na stercie przed sprawdzeniem miss:** `CachingBackend::open()` alokował `Box::pin(self.clone().fill(path))` i klonował trzy uchwyty `Arc` przed sprawdzeniem dysku.
- **Zbędne sprawdzanie katalogów:** `StaticFiles::eligible()` przekazywało `/` oraz adresy URL zakończone ukośnikiem do `ServeDir`, mimo że `append_index_html_on_directories(false)` nigdy nie serwuje indeksów katalogów.

## Naprawiaj tylko to, co wykazał profil

W [PR #415](https://github.com/rapira-rs/rapira/pull/415) skupiliśmy się wyłącznie na czterech wąskich gardłach wskazanych przez profil, zachowując ścisłą kontrolę dowiązań symbolicznych:

- **Sprawdzaj metadane przed `canonicalize()`:** wywołuj `std::fs::metadata()` przed `resolve_allowed()`, dzięki czemu brakujące ścieżki i katalogi pomijają `canonicalize()`. Zwykłe pliki nadal przechodzą kontrolę dowiązań symbolicznych.
- **Pomijaj blokady zapisu i `Box::pin` przy miss:** brakujące wpisy wracają pod blokadą odczytu przez `CachingOpenFuture::Ready`. Obsługa miss nigdy nie zajmuje `RwLock::write()` ani nie alokuje future w `Box`.
- **Szybko odrzucaj adresy URL zakończone ukośnikiem:** `StaticFiles::eligible()` odrzuca ścieżki kończące się znakiem `/` przed dotknięciem `ServeDir`.
- **Buforuj kanoniczny katalog główny według tożsamości i-węzła:** `Store` buforuje `canon_root` według pary `(dev, ino)` z 1-sekundowym czasem życia TTL, odświeżając natychmiast przy podmianie dowiązania symbolicznego.

Zarówno lokalne przebiegi z przypięciem do rdzeni (2 workery), jak i pełne środowisko benchmarkowe CI potwierdziły skuteczność poprawki:

| Środowisko i przypadek | Przed poprawką (`PR #355`) | Po poprawce (`PR #415`) | Względem bazy sprzed #355 |
| --- | ---: | ---: | ---: |
| Lokalnie z przypięciem `GET /?name=you` | 316,165 req/s | 720,869 req/s | +24.6% (vs 578,608) |
| Lokalnie z przypięciem `GET /nonexistent?name=you` | 297,125 req/s | 558,834 req/s | +22.5% (vs 456,339) |
| CI `hello-rapira-dispatcher-static` cap | 229,716 req/s | 451,472 req/s | +22.44% (vs 2aa0751) |
| CI `hello-rapira-dispatcher-static` p99 | 3,611 us | 2,795 us | -1.81% (vs 2aa0751) |

To zamieniło czerwoną regresję `-36.15%` na [rapira.rs/benchmarks](https://rapira.rs/benchmarks/) w zieloną poprawę `+22.44%`, a `web-rapira-dispatcher` wrócił w granice szumu (`-0.66%`).

## Dlaczego używamy dwóch serwerów generatorów obciążenia i jednego serwera Rapira

Testy z użyciem `taskset` na jednym hoście szybko izolują regresje podczas prac programistycznych. Współdzielony stos loopback na localhost różni się jednak od rzeczywistego ruchu TCP między wieloma hostami. W repozytorium [`rapira-rs/benchmarks`](https://github.com/rapira-rs/benchmarks) automatyzujemy nocne przebiegi A/B na dedykowanym sprzęcie Google Compute Engine.

{{< bench-rig-diagram title="Środowisko GCE COLLOCATED (europe-west4, gVNIC, bez SMT)" loader1_title="loader-1" loader2_title="loader-2" loader_spec="c3d-highcpu-8 (4 cores)" loader_tools="wrk2 / h2load" traffic_label="HTTP / gRPC" server_title="serwer" server_spec="c3d-highcpu-16 (8 cores)" ab_label="base vs new (3 rundy)" pgo_label="PGO (-Cprofile-generate)" db_title="db (opcjonalna)" db_spec="c3d-highcpu-8 (4 cores)" rate_stage="rate (~50% CPU) -> p99, RSS, PSS" cap_stage="cap (nasycenie) -> successful_rps" >}}

Standardowe środowisko uruchamia trzy kolokowane maszyny wirtualne w regionie `europe-west4` (oraz opcjonalną czwartą maszynę `c3d-highcpu-8` z PostgreSQL 18.6 dla testów bazodanowych):

- **Jeden serwer Rapira (`c3d-highcpu-16`):** 8 fizycznych rdzeni AMD EPYC Genoa z wyłączonym SMT (`threads_per_core = 1`).
- **Dwa osobne serwery generatorów obciążenia (`2x c3d-highcpu-8`):** po 4 fizyczne rdzenie każdy (z wyłączonym SMT), uruchamiające `wrk2` dla HTTP/1.1 oraz `h2load` dla gRPC.
- **Przypięte środowisko:** wszystkie maszyny wirtualne używają `gVNIC`, jednego ustalonego obrazu Fedora Cloud 44, synchronizacji czasu `chrony` oraz automatycznego usuwania GCE `max_run_duration` (około `$2.13` za 85-minutowy przebieg CI).

Dlaczego dzielimy ruch między dwie dedykowane maszyny generatorów zamiast używać jednego generatora albo uruchamiać wszystkiego na jednej maszynie? Po pierwsze, jeden generator nasycał się przy `~92%` CPU na szybkich obciążeniach `hello`. Wcześniejsze przebiegi z jednym generatorem opóźniały interwały kalibracji `wrk2` na przeciążonym wątku. Wywoływało to widmowe skoki `p99` o `+11%` do `+13%` przy niezmienionym kodzie Rapiry. Dodanie drugiej maszyny generatora zmniejsza obciążenie CPU każdego z nich o połowę, dzięki czemu generatory obciążenia nigdy nie stają się wąskim gardłem.

Po drugie, maszyny wirtualne w chmurze z tej samej rodziny nadal różnią się nawet o `10%` między kolejnymi uruchomieniami (`10.19%` dla przepustowości `grpc-rapira`, `15.36%` dla HTTP `p99`). Nasz sterownik testów eliminuje ten dryf za pomocą czterech zabezpieczeń:

- **Parowane naprzemienne rundy:** każdy przebieg testuje warianty `base` i `new` bezpośrednio po sobie na tych samych maszynach wirtualnych w trzech naprzemiennych rundach (`base/new`, `new/base`, `base/new`).
- **Oddzielne etapy `rate` i `cap`:** etap `rate` utrzymuje stałe obciążenie w okolicach `~50%` CPU serwera, aby zmierzyć `p99`, `RSS` i `PSS`. Etap `cap` doprowadza mniejszą liczbę workerów powyżej nasycenia, aby zmierzyć `successful_rps`.
- **Kalibrowane progi szumu A/A:** testujemy plik binarny względem samego siebie, aby wyznaczyć progi szumu (`2.5%` przepustowości, `3.0%` HTTP `p99`, `2.0%` RSS, `19.5%` gRPC `p99`). Punkty zmieniają kolor na zielony lub czerwony wyłącznie wtedy, gdy wszystkie trzy rundy mają zgodny znak i przekraczają próg.
- **Ścisłe unieważnienia i ponowienia przy przekosie:** dowolny zgubiony pakiet karty sieciowej, błąd transportu, nieudana sonda lub wpis `WARN`/`ERROR` w logach serwera unieważnia komórkę pomiarową. Rozjechana kalibracja generatora `wrk2` wyzwala jedną próbę ponowienia.

Możesz uruchomić to samo środowisko lokalnie albo zsynchronizować niezatwierdzoną kopię roboczą z flagą `FRAME_POINTERS=1`, aby uruchomić `perf` na GCE:

```bash
make up RIG_NAME=dev-bench REF=main BASE=$(python3 -m rig base --suite ci) FRAME_POINTERS=1
make bench
make down
```

## Optymalizacja sterowana profilem (PGO) na rzeczywistym ruchu

Gdy wyeliminujesz zbędne wywołania systemowe i rywalizację o blokady, optymalizacja sterowana profilem (PGO) wyciska dodatkową wydajność z LLVM. PGO dostarcza do `rustc` prawdopodobieństwa rozgałęzień oraz częstotliwości wywołań, dzięki czemu LLVM optymalnie rozmieszcza gorące ścieżki i odsuwa na bok rzadko wykonywany kod.

Po zakończeniu `make bench` w środowisku GCE polecenie `make pgo` zbiera połączony profil PGO dla całego obciążenia CI (`box/pgo.sh` oraz `rig/pgo.py`). Buduje ono instrumentowany plik binarny `rapira` i uruchamia każdy wariant `rate` z obu generatorów obciążenia:

```bash
RUSTFLAGS="--cfg tokio_unstable -Cprofile-generate=/opt/bench/pgo/data -Cllvm-args=-runtime-counter-relocation -Cllvm-args=-disable-vp" \
cargo build --release --locked --bin rapira --target x86_64-unknown-linux-gnu
```

Zwróć uwagę na dwie nieoczywiste flagi w tej kompilacji. Procesy kończące działanie przez `_exit` pomijają standardowe procedury wyjścia i po cichu tracą wszystkie liczniki `.profraw`. Ustawienie `LLVM_PROFILE_FILE="/opt/bench/pgo/data/rapira-%p%c.profraw"` włącza tryb ciągły LLVM (`%c`), który mapuje liczniki przez `mmap` bezpośrednio na dysk. Na Linuksie tryb ciągły wymaga `-Cllvm-args=-runtime-counter-relocation` oraz `-Cllvm-args=-disable-vp` (wyłączenie profilowania wartości).

Po zakończeniu każdego celu z zerową liczbą błędów transportu skrypt `box/pgo.sh` scala pliki `.profraw` przy użyciu narzędzia `llvm-profdata` z pasującego zestawu narzędzi:

```bash
llvm-profdata merge -o merged.profdata data/*.profraw
llvm-profdata show --counts --function=check_request merged.profdata
llvm-profdata show --counts --function=status_in_trailers merged.profdata
```

Te dwa sprawdzenia `llvm-profdata show` potwierdzają niezerowe liczniki bloków w gorących funkcjach HTTP (`check_request`) i gRPC (`status_in_trailers`), dzięki czemu puste profile natychmiast kończą się błędem. CI zbiera natywne profile `x86_64` na GCE oraz natywne profile `aarch64` na linuksowych runnerach ARM64. Publikuje niezmienne archiwa `pgo-<sha7>-<digest8>-linux-<arch>.tar.gz` oraz `pgo-index.json` w [wydaniu `pgo` w repozytorium `rapira-rs/benchmarks`](https://github.com/rapira-rs/benchmarks/releases/tag/pgo). Workflowy wydań sprawdzają zgodność wersji `rustc` oraz LLVM i stosują profil do plików binarnych dla Linuksa, statycznych plików binarnych oraz obrazów Docker. Aby zastosować pasujący profil dla Linuksa lokalnie, przekaż `-Cprofile-use`, `-Cllvm-args=-disable-vp` oraz `--target`:

```bash
RUSTFLAGS="--cfg tokio_unstable -Cprofile-use=/abs/path/merged.profdata -Cllvm-args=-disable-vp" \
cargo build --release --locked --bin rapira --target x86_64-unknown-linux-gnu
```

W sparowanych przebiegach A/B na GCE w architekturze `x86_64` PGO zwiększyło przepustowość o `1.3%` do `7.2%` w 12 z 13 celów. Zmniejszyło też opóźnienie `p99` nawet o `9.4%` oraz rozmiar pliku binarnego o `4.4%` bez żadnych regresji. Zobacz [Budowanie z PGO (Linux)](/pl/docs/intro/build-from-source/#pgo), aby zastosować opublikowany profil lub zebrać własny dla swojego obciążenia.

## Lista kontrolna przed powiedzeniem "zrób to szybciej"

1. **Zdefiniuj cel:** wybierz jeden endpoint, jedną metrykę (`p99`, `successful_rps` lub RSS) oraz mierzalny cel.
2. **Przypnij rdzenie i sprawdź klienta:** przypnij rozłączne rdzenie poleceniem `taskset -c`. Wyklucz zajęte rdzenie hosta i sprawdź zapas mocy klienta.
3. **Zbuduj release z symbolami:** zachowaj optymalizacje release, informacje debugowe i wskaźniki ramki zarówno w swoim pliku binarnym, jak i linkowanych bibliotekach `.so`.
4. **Profiluj liczniki i stosy:** podziel sumy z `perf stat` przez ukończone żądania (`-C` na przypiętych rdzeniach KVM). Następnie przeanalizuj `perf record` oraz wykresy flamegraph.
5. **Naprawiaj wyłącznie potwierdzone gorące punkty:** usuwaj wywołania systemowe, blokady i alokacje widoczne jako szerokie plateau. Zweryfikuj zyski na nieinstrumentowanej kompilacji release.
6. **Waliduj na rzeczywistym ruchu:** potwierdź zyski w naprzemiennych rundach A/B powyżej progu szumu A/A. Na końcu zastosuj PGO do dostrojenia układu kodu przez kompilator.

## Dalsza lektura

### Książki

- **[Systems Performance: Enterprise and the Cloud (2nd Edition, 2020)](https://www.brendangregg.com/systems-performance-2nd-edition-book.html)** autorstwa Brendana Gregga. Ten klasyczny podręcznik omawia metodologię analizy wydajności Linuksa, obserwowalność sprzętową, narzędzie `perf` oraz profilowanie BPF.
- **[Understanding Software Dynamics (2021)](https://www.informit.com/store/understanding-software-dynamics-9780137589838)** autorstwa Richarda L. Sitesa. Ta nowoczesna książka bada potoki procesorów, pamięci podręczne, rywalizację o blokady i pomiary opóźnień ogonowych (tail latency).
- **[Performance Analysis and Tuning on Modern CPUs (2nd Edition, 2024)](https://github.com/dendibakh/perf-book)** autorstwa Denisa Bakhvalova. Ta otwarta książka obejmuje liczniki PMU, analizę mikroarchitektury od góry do dołu (top-down), przewidywanie rozgałęzień oraz PGO na architekturach x86 i ARM.
- **[Algorithms for Modern Hardware](https://en.algorithmica.org/hpc/)** autorstwa Sergeya Slotina. Ta nowoczesna książka online łączy potokowanie CPU, hierarchie pamięci podręcznej, kod bez rozgałęzień oraz SIMD z pomiarami sprzętowymi.
- **[The Rust Performance Book](https://nnethercote.github.io/perf-book/)** autorstwa Nicholasa Nethercote'a. Ten aktywnie rozwijany podręcznik omawia profilowanie, benchmarki, alokacje, profile budowania, LTO oraz PGO w języku Rust.
- **[Is Parallel Programming Hard, And, If So, What Can You Do About It?](https://www.kernel.org/pub/linux/kernel/people/paulmck/perfbook/perfbook.html)** autorstwa Paula E. McKenneya. Ta klasyczna otwarta książka wyjaśnia skalowanie wielordzeniowe, spójność pamięci podręcznej, rywalizację o blokady oraz synchronizację bez blokad (lock-free).

### Artykuły i publikacje

- **[What Every Programmer Should Know About Memory (2007)](https://www.akkadia.org/drepper/cpumemory.pdf)** autorstwa Ulricha Dreppera. Ten klasyczny artykuł wyjaśnia pamięci podręczne CPU, pamięć wirtualną, bufory TLB, topologię NUMA oraz fałszywe współdzielenie (false sharing).
- **[Producing Wrong Data Without Doing Anything Obviously Wrong! (2009)](https://users.cs.northwestern.edu/~robby/courses/322-2013-spring/mytkowicz-wrong-data.pdf)** autorstwa Todda Mytkowicza i in. Ta klasyczna publikacja z konferencji ASPLOS pokazuje, jak błędy pomiarowe i układ pamięci wypaczają nieskalibrowane benchmarki.
- **[Gallery of Processor Cache Effects (2010)](https://igoro.com/archive/gallery-of-processor-cache-effects/)** autorstwa Igora Ostrovsky'ego. Te klasyczne eksperymenty demonstrują linie cache, asocjatywność, sprzętowe ładowanie z wyprzedzeniem (prefetching) oraz fałszywe współdzielenie.
- **[Systems Benchmarking Crimes](https://gernot-heiser.org/benchmarking-crimes.html)** autorstwa Gernota Heisera. Ten zwięzły przewodnik wymienia typowe błędy w benchmarkach, nieuczciwe punkty odniesienia oraz niepoprawne statystyki.
- **[Flame Graphs](https://www.brendangregg.com/flamegraphs.html)** oraz **[Linux perf Examples](https://www.brendangregg.com/perf.html)** autorstwa Brendana Gregga. Te praktyczne materiały wyjaśniają polecenia `perf`, próbkowanie stosu oraz czytanie wykresów flamegraph.
- **[Performance Hints](https://abseil.io/fast/hints.html)** autorstwa Jeffreya Deana i Sanjaya Ghemawata. Ten nowoczesny przewodnik Abseil omawia szacowanie opóźnień, redukcję pracy, układ pamięci oraz zdyscyplinowane profilowanie.
- **[The Return of the Frame Pointers (2024)](https://www.brendangregg.com/blog/2024-03-17/the-return-of-the-frame-pointers.html)** autorstwa Brendana Gregga. Ten niedawny artykuł wyjaśnia, dlaczego dystrybucje Linuksa przywracają flagę `-fno-omit-frame-pointer` w celu niezawodnego profilowania stosów.
- **[Profile-guided Optimization](https://doc.rust-lang.org/rustc/profile-guided-optimization.html)** w *The rustc Book*. Oficjalny przewodnik po kompilatorze wyjaśnia flagi `-Cprofile-generate`, `llvm-profdata merge` oraz `-Cprofile-use`.

Przeglądaj wyniki na żywo na stronie [rapira.rs/benchmarks](https://rapira.rs/benchmarks/), przejrzyj repozytorium [`rapira-rs/benchmarks`](https://github.com/rapira-rs/benchmarks), przeczytaj dokumentację [budowania ze źródeł](/pl/docs/intro/build-from-source/) oraz [modelu procesów](/pl/docs/process-model/) albo zapoznaj się z [PR #415](https://github.com/rapira-rs/rapira/pull/415).

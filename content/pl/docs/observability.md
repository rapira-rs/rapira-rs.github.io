---
title: Metryki i kontrole stanu
description: "Nasłuch [observability]: punkty końcowe /livez, /readyz i /metrics, sondy Kubernetes, pobieranie metryk przez Prometheus i opis metryk."
---

Sekcja `[observability]` uruchamia dedykowany wątek bez PHP (`rapira-obs`) serwujący sondy stanu i metryki Prometheus na podstawie liczników pul wewnątrz procesu. Zobacz [Model procesów](/pl/docs/process-model). Na Windowsie `[observability]` obsługuje wyłącznie adresy TCP (gniazda `unix:` nie są obsługiwane).

## Włączanie punktów końcowych

Dodaj `[observability]` i co najmniej jedną podtabelę (`metrics` lub `probes`) obok `[http]` lub `[grpc]`:

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "index.php"

[observability]
listen = "127.0.0.1:9180"

[observability.metrics]   # GET /metrics

[observability.probes]    # GET /livez i GET /readyz
```

Żadna podtabela nie przyjmuje kluczy. Użyj adresu `listen` innego niż w `[http]` i `[grpc]`. Zobacz [Sekcja `[observability]`](/pl/docs/configuration#observability).

Uruchom serwer. Następnie odpytaj każdy punkt końcowy:

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
curl -i http://127.0.0.1:9180/livez
curl -i http://127.0.0.1:9180/readyz
curl http://127.0.0.1:9180/metrics
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
curl.exe -i http://127.0.0.1:9180/livez
curl.exe -i http://127.0.0.1:9180/readyz
curl.exe http://127.0.0.1:9180/metrics
```
{{< /code-tab >}}
{{< /code-group >}}

Zdarzenia nasłuchu logują się pod celem `observability`. Zobacz [Logi](/pl/docs/logging).

## Punkty końcowe

Nasłuch serwuje czysty HTTP/1.1 wyłącznie dla poniższych punktów końcowych:

| Żądanie | Włączone przez | Status | Treść |
| --- | --- | --- | --- |
| `GET /livez` | `[observability.probes]` | Zawsze `200` | `ok` |
| `GET /readyz` | `[observability.probes]` | `200` lub `503` | `ok`, albo po jednym wierszu `pool <name>: no ready worker` na każdą niegotową pulę |
| `GET /metrics` | `[observability.metrics]` | `200` | Format tekstowy Prometheus |

Wszystkie inne metody, nieznane ścieżki oraz ścieżki wyłączonych podtabel zwracają `404` z pustą treścią. Odpowiedzi sond używają `text/plain; charset=utf-8` z końcowymi znakami nowej linii; `/metrics` używa `text/plain; version=0.0.4; charset=utf-8`.

## Żywotność i gotowość

`/livez` zwraca `200` zawsze, gdy serwer odpowiada, i zatrzymuje się podczas zamykania.

`/readyz` sprawdza każdą włączoną pulę PHP (`http`, potem `grpc`). Pula jest gotowa, gdy co najmniej jeden worker ma stan `idle` lub `active`; workery `starting` i `draining` nie liczą się. `/readyz` zwraca `503`, gdy:

- Workery wciąż się uruchamiają (w trybach Worker i Dispatcher skrypt wejściowy nie zakończył jeszcze rozruchu).
- Rozruchy skryptu wejściowego kończą się błędem bez żadnego gotowego workera (workery ponawiają próby z opóźnieniem i stają się gotowe po udanym rozruchu).
- Każdy worker w puli wygasza pracę.

Podczas przeładowania `/readyz` zwraca `503`, gdy każdy worker w puli poddaje się recyklingowi i uruchamia nową aplikację (włącznie z pulami jednoworkerowymi). Zwraca `200`, gdy co najmniej jeden worker jest gotowy. Jeśli nowa aplikacja nie zdoła się uruchomić, `/readyz` pozostaje `503` do czasu udanego rozruchu. Zobacz [Sygnały](/pl/docs/process-model#signals).

Na początku zamykania nasłuch observability przestaje przyjmować nowe połączenia (istniejące połączenia keep-alive otrzymują `503` podczas wygaszania). Jeśli worker osiągnie `max_boot_failures`, zanim jego pula obsłuży jakąkolwiek jednostkę, Rapira kończy pracę z kodem `70`. Zobacz [Kody wyjścia](/pl/docs/cli#exit-codes).

### Sondy Kubernetes

Ponieważ kubelet odpytuje adres IP poda, binduj `:9180` zamiast adresu pętli zwrotnej i nie wystawiaj tego portu na obiekcie Service:

```toml
[observability]
listen = ":9180"

[observability.probes]
```

```yaml
containers:
  - name: app
    image: registry.example.com/app:latest
    livenessProbe:
      httpGet:
        path: /livez
        port: 9180
      periodSeconds: 10
    readinessProbe:
      httpGet:
        path: /readyz
        port: 9180
      periodSeconds: 5
```

## Metryki Prometheus

Zbieraj `/metrics` z serwera Prometheus na tym samym hoście (lub zastąp `127.0.0.1` osiągalnym adresem prywatnym):

```yaml
scrape_configs:
  - job_name: rapira
    static_configs:
      - targets: ["127.0.0.1:9180"]
```

Etykieta `pool` ma wartość `http` lub `grpc`. Jedna jednostka pracy to jedna wymiana HTTP lub jedno wywołanie gRPC:

| Metryka | Typ | Etykiety | Znaczenie |
| --- | --- | --- | --- |
| `rapira_workers` | gauge | `pool`, `state` | Liczba workerów w każdym stanie (`starting`, `idle`, `active`, `draining`). |
| `rapira_workers_configured` | gauge | `pool` | Skonfigurowana liczba `workers` dla puli. |
| `rapira_requests_total` | counter | `pool` | Jednostki obsłużone przez workera lub odrzucone przez host. |
| `rapira_requests_failed_total` | counter | `pool` | Jednostki, których host nie zdołał ukończyć (utracone wywołania lub odrzucenia z przepełnienia kolejki). |
| `rapira_requests_failed_on_full_queue_total` | counter | `pool` | Jednostki odrzucone po tym, jak kolejka puli pozostała pełna przez 30 sekund. |
| `rapira_requests_queued` | gauge | `pool` | Jednostki czekające w kolejce puli. |
| `rapira_script_restarts_total` | counter | `pool` | Recyklingi aplikacji w wątkach workerów (`max_requests`, przeładowania lub błędy krytyczne). |
| `rapira_build_info` | gauge | `version`, `php_version` | Wersje Rapiry i zlinkowanego PHP (wartość zawsze `1`). |
| `rapira_otel_spans_dropped_total` | counter | brak | Spany OpenTelemetry odrzucone z powodu nieprawidłowych identyfikatorów lub pełnej kolejki partii. |

`rapira_otel_spans_dropped_total` pojawia się tylko wtedy, gdy włączone jest [OpenTelemetry](/pl/docs/opentelemetry/#monitoring). Liczniki żądań śledzą wyłącznie pracę pul PHP. Pomijają ruch obsłużony przed przekazaniem do PHP, taki jak pliki statyczne, zniekształcone żądania HTTP, odrzucenia uwierzytelniania gRPC, nieprawidłowy JSON, kontrole stanu i refleksja. Zakończone `fail()` w gRPC liczy się jako obsłużone, nie jako błąd hosta, a późniejsze błędy konwersji Connect JSON nie zwiększają `rapira_requests_failed_total`. Nie używaj `rapira_requests_failed_total` do zliczania statusów gRPC innych niż OK.

Liczniki zerują się wyłącznie po restarcie serwera. Pobranie metryk czyta pamięć wewnątrz procesu bez dotykania `/proc`.

## Bezpieczeństwo

Punkty końcowe observability nie mają uwierzytelniania ani TLS, a `/metrics` ujawnia wersje Rapiry i PHP oraz liczby pul. Binduj je do interfejsu pętli zwrotnej lub adresu sieci prywatnej (`:port` wiąże wszystkie interfejsy IPv4). Na Linuksie i macOS gniazdo `unix:` używa trybu `0666`, więc ogranicz dostęp uprawnieniami katalogu nadrzędnego.

---
title: Czym jest Rapira?
description: Rapira to serwer aplikacji PHP napisany w języku Rust. Obsługuje tryby Classic, Worker i Dispatcher.
aliases: ["/pl/docs/"]
---

Opiekunowie RoadRunnera projektują i rozwijają Rapirę, serwer aplikacji PHP napisany w języku Rust. Jeden proces serwera uruchamia pule HTTP i [gRPC](/pl/docs/grpc) osadzonych wątków roboczych PHP bezpiecznych wątkowo (ZTS). Każdy protokół ma własny nasłuch, kolejkę i pulę workerów.

Obsługa HTTP i gRPC nie wymaga osobnego pliku binarnego `php` na hoście, ponieważ Rapira osadza lub dołącza `libphp`. Aby dodać rozszerzenia takie jak `mongodb` lub `amqp`, zainstaluj lub załaduj rozszerzenia ZTS w Dockerze albo przez `php.ini`. Zobacz [Rozszerzenia PHP](/pl/docs/php-extensions/). Uruchamiaj `bin/console`, `artisan` lub skrypty PHP bezpośrednio za pomocą polecenia `rapira php`, dostępnego w wersji Rapira v0.12.0 i nowszych. Uruchamiaj Composera za pomocą Dockera albo pliku binarnego `php` na hoście. Zobacz [Uruchamianie poleceń PHP CLI](/pl/docs/cli/#php-cli).

## HTTP

Rapira zawiera serwer HTTP oparty na [hyper](https://hyper.rs) z dedykowanymi jednowątkowymi shardami I/O. Przyjmuje nieszyfrowane połączenia HTTP/1.1 i HTTP/1.0 i nie kończy TLS. Umieść przed Rapirą [proxy kończące TLS](/pl/docs/deployment), aby obsługiwać HTTPS.

Rapira obsługuje trzy [tryby wykonania PHP](/pl/docs/execution-modes). Tryby Classic i Worker obsługują jedno żądanie naraz na wątek workera, natomiast tryb Dispatcher obsługuje do 128 współbieżnych żądań na wątek workera z PHP Fibers:

- **Classic:** Rapira uruchamia skrypt wejściowy w nowym żądaniu PHP za każdym razem, jak php-fpm.
- **Worker:** Rapira inicjalizuje aplikację raz i obsługuje kolejne żądania w pętli, wypełniając na nowo zmienne superglobalne PHP.
- **Dispatcher:** Rapira inicjalizuje aplikację raz i przekazuje każde żądanie jako obiekt przez wywołanie API PHP.

## gRPC

Rapira obsługuje wywołania gRPC, gRPC-Web i Connect na jednym nasłuchu. PHP odbiera i zwraca binarne komunikaty protobuf przez pulę Dispatcher. Serwer ładuje schematy usług z binarnego zestawu deskryptorów przed startem workerów.

HTTP i gRPC mogą działać razem w jednym serwerze z osobnymi skryptami wejściowymi. Konfigurację i przykłady klientów opisuje strona [gRPC](/pl/docs/grpc).

## Metryki i kontrole stanu

Opcjonalna sekcja `[observability]` uruchamia osobny wątek nasłuchu bez PHP. `[observability.metrics]` włącza metryki Prometheus pod ścieżką `/metrics`. `[observability.probes]` włącza sondy stanu `/livez` i `/readyz`. Zobacz [Metryki i kontrole stanu](/pl/docs/observability).

## OpenTelemetry

Opcjonalna sekcja `[otel]` (lub `OTEL_TRACES_EXPORTER=otlp`, `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` albo `OTEL_EXPORTER_OTLP_ENDPOINT`) eksportuje ślady rozproszone przez OTLP (`http/protobuf`, `http/json` lub `grpc`) w wersji Rapira `v0.11.0` i nowszych. Rapira tworzy spany serwera hosta dla żądań HTTP i gRPC, zastępuje przychodzące nagłówki `traceparent` i umożliwia PHP przesyłanie spanów podrzędnych przez `Rapira\OpenTelemetry\export_span()`. Zobacz [OpenTelemetry](/pl/docs/opentelemetry/).

## Magazyn klucz-wartość

Opcjonalne tabele `[kv.<name>]` konfigurują współdzielone magazyny klucz-wartość oparte na buforowaniu w pamięci w całym procesie (`memory`) albo na bazach Redis i Valkey (`redis`) w wersji Rapira `v0.12.0` i nowszych. PHP uzyskuje dostęp do skonfigurowanych magazynów w dowolnym trybie wykonania przez `\Rapira\Kv\get_client()` i odbiera wyniki przez `Rapira\Future`. Zobacz [Magazyn klucz-wartość](/pl/docs/kv/).

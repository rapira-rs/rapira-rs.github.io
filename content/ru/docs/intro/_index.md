---
title: Что такое Rapira?
description: Rapira - сервер приложений PHP, написанный на Rust. Он поддерживает режимы Classic, Worker и Dispatcher.
aliases: ["/ru/docs/"]
---

Rapira проектируют и разрабатывают мейнтейнеры RoadRunner. Это сервер приложений PHP, написанный на Rust. Один процесс сервера запускает пулы HTTP и [gRPC](/ru/docs/grpc/) со встроенными потокобезопасными (ZTS) потоками-воркерами PHP. Каждый протокол имеет собственный слушатель, очередь и пул воркеров.

Для обслуживания HTTP и gRPC не требуется отдельный бинарник `php` на хосте, поскольку Rapira встраивает или поставляет `libphp`. Чтобы добавить расширения вроде `mongodb` или `amqp`, установите или загрузите ZTS-расширения в Docker либо через `php.ini`. См. [Расширения PHP](/ru/docs/php-extensions/). Поскольку в `rapira` пока нет подкоманды PHP CLI, запускайте `bin/console`, `artisan` или Composer с помощью Docker или бинарника `php` на хосте. См. [Запуск команд PHP CLI](/ru/docs/cli/#php-cli).

## HTTP

Rapira включает HTTP-сервер на базе [hyper](https://hyper.rs), использующий выделенные однопоточные шарды ввода-вывода. Он принимает незашифрованные соединения HTTP/1.1 и HTTP/1.0 и не завершает TLS. Поставьте перед Rapira [прокси завершения TLS](/ru/docs/deployment/) для обработки HTTPS.

Rapira поддерживает три [режима выполнения PHP](/ru/docs/execution-modes/). Режимы Classic и Worker обрабатывают один запрос за раз на поток-воркер, а режим Dispatcher обрабатывает до 128 параллельных запросов на поток-воркер с PHP Fibers:

- **Classic:** Rapira каждый раз запускает входной скрипт в новом запросе PHP, как php-fpm.
- **Worker:** Rapira инициализирует приложение один раз и обрабатывает запросы в цикле, заново заполняя суперглобальные переменные PHP.
- **Dispatcher:** Rapira инициализирует приложение один раз и передаёт каждый запрос в виде объекта через вызов PHP API.

## gRPC

Rapira обслуживает вызовы gRPC, gRPC-Web и Connect на одном слушателе. PHP получает и возвращает бинарные сообщения protobuf через пул Dispatcher. Сервер загружает схемы сервисов из бинарного набора дескрипторов до запуска воркеров.

HTTP и gRPC могут работать вместе в одном сервере с разными входными скриптами. Настройка и примеры клиентов приведены на странице [gRPC](/ru/docs/grpc/).

## Метрики и проверки работоспособности

Необязательная секция `[observability]` запускает отдельный поток слушателя, не связанный с PHP. `[observability.metrics]` включает метрики Prometheus по пути `/metrics`. `[observability.probes]` включает пробы состояния `/livez` и `/readyz`. Подробнее см. на странице [Метрики и проверки состояния](/ru/docs/observability/).

## OpenTelemetry

Необязательная секция `[otel]` (либо `OTEL_TRACES_EXPORTER=otlp`, `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` или `OTEL_EXPORTER_OTLP_ENDPOINT`) экспортирует распределённые трейсы по OTLP (`http/protobuf`, `http/json` или `grpc`) в Rapira `v0.11.0` и новее. Rapira создаёт серверные спаны хоста для запросов HTTP и gRPC, заменяет входящие заголовки `traceparent` и позволяет PHP отправлять дочерние спаны через `Rapira\OpenTelemetry\export_span()`. Подробнее см. на странице [OpenTelemetry](/ru/docs/opentelemetry/).

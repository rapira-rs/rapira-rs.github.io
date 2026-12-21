---
title: ¿Qué es Rapira?
description: Rapira es un servidor de aplicaciones PHP escrito en Rust. Admite los modos Classic, Worker y Dispatcher.
aliases: ["/es/docs/"]
---

Los mantenedores de RoadRunner diseñan e implementan Rapira, un servidor de aplicaciones PHP escrito en Rust. Un único proceso del servidor ejecuta pools HTTP y [gRPC](/es/docs/grpc) de hilos worker de PHP thread-safe (ZTS) integrados. Cada protocolo tiene su propia escucha, su cola y su pool de workers.

Atender HTTP y gRPC no requiere un binario `php` independiente en el host porque Rapira incrusta o incluye `libphp`. Para añadir extensiones como `mongodb` o `amqp`, instala o carga extensiones ZTS en Docker o mediante `php.ini`. Consulta [Extensiones de PHP](/es/docs/php-extensions/). Ejecuta `bin/console`, `artisan` o scripts PHP directamente con `rapira php`, disponible en Rapira v0.12.0 y versiones posteriores. Ejecuta Composer con Docker o con un binario `php` del host. Consulta [Ejecutar comandos CLI de PHP](/es/docs/cli/#php-cli).

## HTTP

Rapira incluye un servidor HTTP basado en [hyper](https://hyper.rs) que usa shards de E/S dedicados de un solo hilo. Acepta conexiones HTTP/1.1 y HTTP/1.0 sin cifrar y no termina TLS. Coloca un [proxy de terminación TLS](/es/docs/deployment) delante de Rapira para gestionar HTTPS.

Rapira admite tres [modos de ejecución de PHP](/es/docs/execution-modes). Classic y Worker atienden una petición a la vez por hilo worker, mientras que Dispatcher atiende hasta 128 peticiones concurrentes por hilo worker con PHP Fibers:

- **Classic:** Rapira ejecuta el script de entrada en una petición PHP nueva cada vez, como php-fpm.
- **Worker:** Rapira inicializa la aplicación una vez y atiende peticiones en un bucle rellenando las superglobales de PHP.
- **Dispatcher:** Rapira inicializa la aplicación una vez y entrega cada petición como un objeto mediante una llamada a la API de PHP.

## gRPC

Rapira atiende llamadas gRPC, gRPC-Web y Connect en una sola escucha. PHP recibe y devuelve mensajes protobuf binarios mediante un pool Dispatcher. El servidor carga los esquemas de servicio desde un conjunto de descriptores binarios antes de iniciar los workers.

HTTP y gRPC pueden ejecutarse juntos en un mismo servidor con scripts de entrada separados. Consulta [gRPC](/es/docs/grpc) para ver la configuración y ejemplos de cliente.

## Métricas y comprobaciones de estado

Una sección opcional `[observability]` inicia una escucha en un hilo separado que no ejecuta PHP. `[observability.metrics]` activa las métricas de Prometheus en `/metrics`. `[observability.probes]` activa las sondas de estado `/livez` y `/readyz`. Consulta [Métricas y comprobaciones de estado](/es/docs/observability).

## OpenTelemetry

Una sección opcional `[otel]` (o `OTEL_TRACES_EXPORTER=otlp`, `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` u `OTEL_EXPORTER_OTLP_ENDPOINT`) exporta trazas distribuidas por OTLP (`http/protobuf`, `http/json` o `grpc`) en Rapira `v0.11.0` y versiones posteriores. Rapira crea spans de servidor del host para peticiones HTTP y gRPC, sustituye las cabeceras `traceparent` entrantes y permite a PHP enviar spans hijos mediante `Rapira\OpenTelemetry\export_span()`. Consulta [OpenTelemetry](/es/docs/opentelemetry/).

## Almacenamiento clave-valor

Las tablas opcionales `[kv.<name>]` configuran almacenamientos clave-valor compartidos respaldados por caché en memoria de todo el proceso (`memory`) o Redis y Valkey (`redis`) en Rapira `v0.12.0` y versiones posteriores. PHP accede a los almacenamientos configurados en cualquier modo de ejecución mediante `\Rapira\Kv\get_client()` y recoge los resultados con `Rapira\Future`. Consulta [Almacenamiento clave-valor](/es/docs/kv/).

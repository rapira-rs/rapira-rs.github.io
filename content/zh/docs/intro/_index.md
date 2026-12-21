---
title: 什么是 Rapira？
description: Rapira 是一个用 Rust 编写的 PHP 应用服务器。它支持 Classic、Worker 和 Dispatcher 模式。
aliases: ["/zh/docs/"]
---

RoadRunner 维护者设计并实现了用 Rust 编写的 PHP 应用服务器 Rapira。单个服务器进程运行嵌入式的线程安全（ZTS）PHP worker 线程的 HTTP 和 [gRPC](/zh/docs/grpc) 线程池。每种协议都有自己的监听器、队列和 worker 线程池。

由于 Rapira 嵌入或随附了 `libphp`，提供 HTTP 和 gRPC 服务无需在主机上单独安装 `php` 二进制文件。如需添加 `mongodb` 或 `amqp` 等扩展，可在 Docker 中安装或通过 `php.ini` 加载 ZTS 扩展。请参阅 [PHP 扩展](/zh/docs/php-extensions/)。请使用 `rapira php` 直接运行 `bin/console`、`artisan` 或 PHP 脚本（在 Rapira v0.12.0 及更高版本中可用）。请使用 Docker 或主机 `php` 二进制文件运行 Composer。请参阅[运行 PHP CLI 命令](/zh/docs/cli/#php-cli)。

## HTTP

Rapira 内置基于 [hyper](https://hyper.rs) 的 HTTP 服务器，使用专用的单线程 I/O 分片。它接受明文 HTTP/1.1 和 HTTP/1.0 连接，不终结 TLS。请在 Rapira 前部署 [TLS 终止代理](/zh/docs/deployment)以处理 HTTPS。

Rapira 支持三种 [PHP 执行模式](/zh/docs/execution-modes)。Classic 和 Worker 模式下每个 worker 线程一次处理一个请求，而 Dispatcher 模式下每个 worker 线程可通过 PHP Fibers 同时处理最多 128 个并发请求：

- **Classic：**Rapira 为每个请求在全新的 PHP 请求上下文中运行入口脚本，与 php-fpm 相同。
- **Worker：**Rapira 初始化应用一次，并在循环中处理请求，同时重新填充 PHP 超全局变量。
- **Dispatcher：**Rapira 初始化应用一次，并通过 PHP API 调用将每个请求作为对象传递。

## gRPC

Rapira 在一个监听器上处理 gRPC、gRPC-Web 和 Connect 调用。PHP 通过 Dispatcher 线程池接收并返回二进制 protobuf 消息。服务器在 worker 启动前从二进制描述符集加载服务模式定义。

HTTP 和 gRPC 可以使用不同的入口脚本在同一台服务器中同时运行。设置和客户端示例请参阅 [gRPC](/zh/docs/grpc)。

## 指标和健康检查

可选的 `[observability]` 配置节会在独立的非 PHP 线程上启动监听器。`[observability.metrics]` 在 `/metrics` 上启用 Prometheus 指标。`[observability.probes]` 启用 `/livez` 和 `/readyz` 健康探针。请参阅[指标和健康检查](/zh/docs/observability)。

## OpenTelemetry

可选的 `[otel]` 配置节（或 `OTEL_TRACES_EXPORTER=otlp`、`OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` 或 `OTEL_EXPORTER_OTLP_ENDPOINT`）在 Rapira `v0.11.0` 及更高版本中通过 OTLP（`http/protobuf`、`http/json` 或 `grpc`）导出分布式追踪。Rapira 会为 HTTP 和 gRPC 请求创建宿主服务端 span、替换传入的 `traceparent` 请求头，并允许 PHP 通过 `Rapira\OpenTelemetry\export_span()` 提交子 span。请参阅 [OpenTelemetry](/zh/docs/opentelemetry/)。

## 键值存储

可选的 `[kv.<name>]` 配置表在 Rapira `v0.12.0` 及更高版本中配置基于进程级内存缓存（`memory`）或 Redis 与 Valkey（`redis`）的共享键值存储。PHP 可在任意执行模式下通过 `\Rapira\Kv\get_client()` 访问已配置的存储，并通过 `Rapira\Future` 获取结果。请参阅[键值存储](/zh/docs/kv/)。

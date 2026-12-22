---
title: 键值存储
description: "在 Rapira 中配置并使用原生键值插件，涵盖 memory 和 Redis 驱动、Rapira\\Future 异步操作以及 [kv.<name>] TOML 设置。"
---

Rapira 内置原生键值插件，用于在 PHP worker 线程之间实现共享缓存、session 存储与协调。在 `rapira.toml` 的 `[kv.<name>]` 下配置每个存储，并通过 `\Rapira\Kv\get_client()` 从 PHP 访问。

服务器二进制文件内置了两个驱动：`memory` 用于进程级内存存储，`redis` 用于 Redis 和 Valkey 后端。每个操作都返回一个 `Rapira\Future`。发起网络操作会立即返回，以便 PHP 在宿主 I/O 运行时上重叠执行多次往返请求。调用 `await()` 会阻塞 PHP worker 线程直到结果返回。

> [!NOTE]
> 原生键值存储和 `Rapira\Future` 在 Rapira `v0.12.0` 及更高版本中可用。

## 启用键值存储 {#enabling}

在 `rapira.toml` 中与 `[http]` 或 `[grpc]` 并列添加一个或多个 `[kv.<name>]` 表：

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

仅包含 `[kv]` 的配置文件会在启动时失败；请在同一文件中配置 `[http]` 或 `[grpc]`。空的 `[kv]` 表同样会导致启动失败。每个存储表都需要一个 `driver` 键（`"memory"` 或 `"redis"`），Rapira 在启动时会拒绝未知的驱动或未知的驱动键。

Rapira 会保留 `rapira.toml` 中 `[kv.<name>]` 表的顺序。调用 `$client->getStorageNames()` 会按完全相同的顺序返回已配置的名称。完整的 TOML 键模式定义请参阅[`[kv]` 小节](/zh/docs/configuration/#kv)。

> [!WARNING]
> 在 Linux 和 macOS 上，重载信号（`SIGUSR2`、`SIGHUP`）会回收 PHP 应用而不会重新加载 `[kv]` 设置。修改 `rapira.toml` 中的 `[kv.<name>]` 后请重启 Rapira。

## 驱动 {#drivers}

### Memory 驱动 {#driver-memory}

`memory` 驱动提供在所有 PHP worker 线程和线程池之间共享的进程级内存键值存储。数据在多次请求、应用回收（`max_requests`）以及 Linux 和 macOS 重载（`SIGUSR2`、`SIGHUP`）之间保持持久，并在服务器重启时重置。

```toml
[kv.cache]
driver = "memory"
memory_limit_mb = 64
key_limit_bytes = 4096
sweep_interval_sec = 60
```

所有 `memory` 键、类型和默认值请参阅[`[kv]` 小节（`memory`）](/zh/docs/configuration/#kv-memory)。

该驱动将 `memory_limit_mb` 划分给多个独立的缓存分片，每个分片强制执行各自的权重上限。每个条目的权重为 `128` 字节加上键长度和值长度。在内存压力下，即使其他分片仍有空闲空间，已满的分片也会在 TTL 过期前淘汰条目。

未设置 `value_limit_mb` 时，Rapira 会从每个分片的准入容量中减去 `key_limit_bytes` 和 `128` 字节的开销。在 `memory_limit_mb` 允许时，Rapira 在此扣除前会以至少 1 MiB 为目标。当应用需要保证最小的值大小时，请显式设置 `value_limit_mb`。如果 `value_limit_mb` 超过了单个分片在 `memory_limit_mb` 内能够准入的上限，启动会失败。

`get()`、`getMany()`、`has()` 和 `setTtl()` 的读取操作会惰性拒绝已过期的键。当 `sweep_interval_sec` 为正数时，后台任务会定期扫描存储以回收未读取的过期条目。

Memory 操作在进程内存中同步执行，忽略操作超时（`withTimeout()`），并返回已完成的 `Rapira\Future` 对象。仅配置 `memory` 存储不会启动多线程 I/O 运行时。

### Redis 驱动 {#driver-redis}

`redis` 驱动通过 TCP、TLS 或 Unix 域套接字连接到 Redis 或 Valkey。它使用宿主多线程 I/O 运行时，支持独立服务器、Redis Cluster 和 Redis Sentinel。

请仅配置一个拓扑键：`url`、`cluster` 或 `sentinel`。Rapira 会在启动期间立即建立连接，如果后端在 `connect_timeout_ms` 内不可达，则启动失败。所有 `redis` 键、类型和默认值请参阅[`[kv]` 小节（`redis`）](/zh/docs/configuration/#kv-redis)。

#### 独立模式

```toml
[kv.sessions]
driver = "redis"
url = "redis://127.0.0.1:6379/0"
prefix = "sess:"
timeout_ms = 5000
connect_timeout_ms = 2000
resp3 = false
```

支持的 URL 协议方案包括 `redis://`（明文 TCP）、`rediss://`（使用内置 WebPKI 根证书的 TLS）以及 Linux 和 macOS 上的 `redis+unix://`（例如 `redis+unix:///run/redis.sock`）。Windows 会在启动时拒绝 `redis+unix://` URL。可选的 `username`、`password`、`db` 和 `resp3` 键会覆盖从 `url` 解析的字段。省略 `resp3` 会保留 `url` 中的 `?protocol=resp3` 查询参数，而显式设置 `resp3 = false` 会强制使用 RESP2。

#### Cluster

```toml
[kv.catalog]
driver = "redis"
cluster = ["redis://127.0.0.1:7001", "redis://127.0.0.1:7002"]
prefix = "cat:"
```

Cluster 模式拒绝 `db` 和 `service_name`。批量写入（`setMany()`）、批量删除（`deleteMany()`）和 `clear()` 会按 CRC16 哈希槽对键进行分组，使每批操作仅针对单个主节点。共享相同 `{tag}` 哈希标签的键会映射到同一个槽。设置 `resp3 = true` 会启用 RESP3，设置 `resp3 = false` 会在所有种子节点上强制使用 RESP2；省略 `resp3` 时会从种子 URL 继承协议并拒绝混合的种子协议。Cluster 模式还会拒绝 Unix 套接字、混合 TLS 模式、在未设置 `username` 或 `password` 时的混合或不对称内联凭据以及不一致的种子数据库。后台 Cluster 恢复使用 1 秒冷却期。

#### Sentinel

```toml
[kv.sessions]
driver = "redis"
sentinel = ["redis://127.0.0.1:26379", "redis://127.0.0.1:26380"]
service_name = "mymaster"
db = 0
```

Sentinel 模式需要非空的 `service_name`。`sentinel` 中的每个 URL 必须使用相同的 TLS 模式（全部为 `redis://`、全部为 `rediss://` 或全部为 `rediss://.../#insecure`）。主节点连接会自动继承该 TLS 协议方案。

不可恢复的连接错误、`READONLY`、`MASTERDOWN` 和操作超时会在调用方的操作超时之外触发一次后台主节点刷新（带 500 ms 冷却期）。成功的读取可以在降级的主节点上继续执行，直到写入或错误触发刷新。Rapira 会将原始 `StorageException` 返回给 PHP，不会自动重试失败的操作。

#### TTL 精度、`clear()` 与 TLS 根证书

Redis TTL 使用毫秒精度（`PX` 和 `PEXPIRE`）。正微秒 TTL 会向上取整为整毫秒，最小值为 `1` 毫秒（`1` 到 `1000` 微秒会变为 `1` 毫秒）。

`clear()` 仅作用于该存储已配置的作用域：

- **无 `prefix` 的独立模式或 Sentinel**：在已配置的数据库上运行 `FLUSHDB ASYNC`。
- **带 `prefix` 的独立模式或 Sentinel**：使用经转义的 glob 模式通过 `SCAN`（`COUNT 500`）扫描匹配的键，并使用 `UNLINK` 删除它们。
- **Cluster**：通过 `CLUSTER SLOTS` 校验完整的 16,384 个槽的主节点覆盖，扫描每个主节点，并按哈希槽 unlink 匹配的键。

> [!NOTE]
> TLS 连接（`rediss://`）信任 Mozilla 内置的 WebPKI 根证书，并忽略操作系统证书存储。请使用由公共 WebPKI 颁发机构签名的证书，或在本地代理中终结私有 TLS。

## PHP API {#php-api}

KV PHP API 可在 `rapira serve` 下的 [Classic](/zh/docs/classic/)、[Worker](/zh/docs/worker/) 和 [Dispatcher](/zh/docs/dispatcher/) 模式中工作。

调用 `\Rapira\Kv\get_client()` 获取 `Rapira\Kv\KvClient` 句柄。如果 `rapira.toml` 中未配置 `[kv]`，`\Rapira\Kv\get_client()` 会抛出 `Rapira\Exception\NoClientError`。

| 方法 | 签名 | 行为 |
| --- | --- | --- |
| `Rapira\Kv\get_client` | `get_client(): KvClient` | 返回 KV 客户端句柄，或抛出 `Rapira\Exception\NoClientError`。 |
| `KvClient::getStorage` | `getStorage(string $name): KvStorage` | 返回指定名称的存储句柄，或抛出 `Rapira\Kv\Exception\NoStorageError`。 |
| `KvClient::getStorageNames` | `getStorageNames(): array` | 按 `rapira.toml` 顺序返回 `list<non-empty-string>`。 |
| `KvStorage::name` | `name(): string` | 返回此存储的配置名称。 |
| `KvStorage::withTimeout` | `withTimeout(?int $timeout): static` | 返回受 `$timeout` 微秒限制的新存储句柄（`null` 恢复配置的超时时间）；原句柄保持不变；如果 `$timeout < 1` 则抛出 `\ValueError`。 |
| `KvStorage::get` | `get(string $key): Future` | 存在时解析为 `string`，不存在或已过期时解析为 `null`。 |
| `KvStorage::getMany` | `getMany(array $keys): Future` | 按请求顺序返回包含存在键的 `array<array-key, string>`。 |
| `KvStorage::has` | `has(string $key): Future` | 解析为 `bool`（存在且未过期时为 `true`）。 |
| `KvStorage::set` | `set(string $key, string $value, ?int $ttl = null): Future` | 存储 `$value` 并附带可选微秒级 `$ttl`（`>= 1`）；解析为 `null`。 |
| `KvStorage::setMany` | `setMany(array $values, ?int $ttl = null): Future` | 存储所有键值对并附带可选微秒级 `$ttl`；非原子操作；解析为 `null`。 |
| `KvStorage::delete` | `delete(string $key): Future` | 删除 `$key`（键不存在也视为成功）；解析为 `null`。 |
| `KvStorage::deleteMany` | `deleteMany(array $keys): Future` | 删除 `$keys` 中的所有键（非原子操作；键不存在也视为成功）；解析为 `null`。 |
| `KvStorage::setTtl` | `setTtl(string $key, ?int $ttl): Future` | 设置微秒级 `$ttl`（`>= 1`）或清除过期时间（`null`）；解析为 `bool`（不存在或已过期时为 `false`）。 |
| `KvStorage::clear` | `clear(): Future` | 删除此存储已配置作用域内的所有条目；解析为 `null`。 |

所有驱动统一执行以下键和值规则：

- **二进制字符串**：键和值为任意字节串。空字符串（`""`）是有效的存储值，与 `null` 不同。
- **同步校验**：空键、超过 `key_limit_bytes` 的键、超过 `value_limit_mb` 的值以及 `$ttl < 1` 会在操作启动前立即抛出 `\ValueError`。`getMany()`、`deleteMany()` 或 `setMany()` 中的非字符串条目会立即抛出 `\TypeError`。
- **数字 PHP 数组键**：PHP 会在 `getMany()` 结果中将规范的十进制整数字符串键（例如 `"42"`）转换为 `int` 数组键。向 `setMany()` 传入 PHP `int` 键会将其转换为十进制字符串。
- **后端错误**：服务器不可达、协议错误以及驱动 `timeout_ms` 到期会在运行 `await()` 时使返回的 `Future` 以 `Rapira\Kv\Exception\StorageException` 拒绝。
- **单句柄超时**：`$storage->withTimeout($timeout)` 返回一个操作超时上限为 `$timeout` 微秒的新句柄（`null` 恢复 `timeout_ms`），同时保持原句柄不变。超时从调用存储方法时开始计算（而非 `await()` 时），涵盖连接、重连和响应。超时的操作以 `StorageException`（而非 `TimeoutException`）拒绝。`memory` 驱动同步内联执行，会忽略此超时。
- **写入失败**：如果 `set()`、`setMany()`、`delete()`、`deleteMany()`、`setTtl()` 或 `clear()` 抛出 `StorageException`（包括发送后超时或连接断开），写入结果未知。后端可能已完整或部分应用该写入；必须确认结果的调用方需要重新读取。

### 基本用法（Classic 模式）

以下入口脚本配合上方配置中的 `mode = "classic"` 运行：

```php
<?php

declare(strict_types=1);

$client = \Rapira\Kv\get_client();
$cache = $client->getStorage('cache');

// 将值存储 60 秒（TTL 单位为微秒）。
$cache->set('user:42', '{"role":"admin"}', 60_000_000)->await();

$raw = $cache->get('user:42')->await();
if ($raw !== null) {
    $cache->setTtl('user:42', 120_000_000)->await();
}

$entries = $cache->getMany(['user:42', 'user:99'])->await();
$cache->delete('user:42')->await();
```

### 重叠执行异步操作（Classic 模式）

对于 `redis` 等网络驱动，请先发起所有操作，随后再对每个 `Future` 调用 `await()`。宿主 I/O 运行时会并发执行待处理的操作：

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

### IDE 自动补全与静态分析

将 [`rapira.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira.stub.php)、[`rapira_kv.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/plugins/kv/rapira_kv.stub.php) 和 [`rapira_exception.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira_exception.stub.php) 添加到项目中，以获得 IDE 补全。完整的 PHPDoc 泛型定义请参阅 [`rapira-rs/contract`](https://github.com/rapira-rs/contract)。

## 使用 `Rapira\Future` {#futures}

客户端插件返回代表宿主操作的 `Rapira\Future` 对象：

| 方法 | 签名 | 行为 |
| --- | --- | --- |
| `isComplete` | `isComplete(): bool` | 当结果或错误就绪时返回 `true`；永不阻塞。 |
| `await` | `await(int $timeout = -1): mixed` | 等待结果，失败时抛出该操作的异常，或在 `$timeout` 到期时抛出 `Rapira\Exception\TimeoutException`。 |

`Future` 的关键语义：

- **Worker 阻塞**：发起操作永远不会阻塞 PHP。使用 `-1` 或正数超时调用 `await()` 会阻塞 PHP worker 线程，直到完成或超时。在 Dispatcher 模式下，这种等待会暂停该 worker 上的其他 Fiber。在 Fiber 调度器内请使用 `isComplete()` 或 `await(0)` 进行非阻塞检查。
- **超时参数**：`$timeout` 的单位为微秒。`-1`（默认）表示无调用方超时地等待，`0` 表示非阻塞检查，正数表示最多等待对应时长。传入 `$timeout < -1` 会抛出 `\ValueError`。
- **超时后重试**：当 `$timeout` 到期时，`await()` 会抛出 `Rapira\Exception\TimeoutException`，同时底层操作仍在继续运行。你可以稍后再次对同一个 `Future` 调用 `await()`。
- **幂等的 `await()`**：对已完成的 `Future` 再次调用 `await()` 会返回相同的值，或重新抛出相同的异常对象实例（`===`）。
- **未等待的操作**：调用存储方法会立即启动操作，即使你丢弃 `Future` 而不调用 `await()`，操作也会运行至完成。未等待的操作可以比当前请求存活更久，不保证相对完成顺序，并在 `rapira` 目标上以 `error` 级别配合 `plugin = "kv"` 记录失败。
- **PHP 执行计时器与看门狗**：`await()` 会暂停 Linux 每线程 PHP 执行计时器（`max_execution_time`）并遵守剩余的墙钟时间预算。在 Windows 上，`max_execution_time` 在 `await()` 期间保持活动，`await()` 每 10 毫秒检查一次。在所有平台上，`await()` 都会在 [`request_terminate_timeout_secs`](/zh/docs/process-model/#pool-management) 触发时立即唤醒。

## 日志与停机 {#logging-and-shutdown}

- **日志目标**：存储启动消息（`info`）、Sentinel 主节点刷新失败（`warn`）以及驱动停机警告（`warn`）会发往 `kv` 目标。未等待的 `Future` 失败会在 `rapira` 目标上以 `error` 级别配合 `plugin = "kv"` 记录。请参阅[日志](/zh/docs/logging/#per-target-overrides)。
- **优雅停机**：PHP worker 停止后，Rapira 会在剩余的 [`[server].stop_timeout_secs`](/zh/docs/configuration/#server) 时间预算内排空进行中的 `Future` 操作并关闭 KV 驱动。如果截止时间到期时仍有未完成的 future，Rapira 会在 `rapira` 目标上记录一条警告并退出。第二个 `SIGTERM` 或 `SIGINT`（或 Windows 上的 `Ctrl-C` / `Ctrl-Break`）会强制以退出码 `130` 立即退出。

<section class="faq-section">
<details class="faq-item">
<summary>memory 驱动在 SIGUSR2 重载后是否保留数据？</summary>
<div class="faq-answer">

是的。内存 KV 存储位于宿主进程中、PHP worker 堆之外。应用回收（`max_requests`）和重载（`SIGUSR2`、`SIGHUP`）会保留内存条目。重启 `rapira` 进程会清除这些条目。

</div>
</details>
<details class="faq-item">
<summary>为什么 KV TTL 使用微秒而不是秒？</summary>
<div class="faq-answer">

为了保持一致，所有 Rapira PHP 超时和 TTL API（`Dispatcher::receive()`、`Future::await()` 和 KV TTL）均使用整数微秒。`memory` 驱动追踪纳秒级精度的截止时间，而 `redis` 驱动会将正微秒 TTL 向上取整至至少 `1` 毫秒。

</div>
</details>
<details class="faq-item">
<summary>为什么 \Rapira\Kv\get_client() 会抛出 NoClientError？</summary>
<div class="faq-answer">

当 `rapira.toml` 中没有 `[kv.<name>]` 表时，`\Rapira\Kv\get_client()` 会抛出 `Rapira\Exception\NoClientError`。请在 `rapira.toml` 中至少添加一个 `[kv.<name>]` 表。重启 Rapira 以加载新配置。

</div>
</details>
</section>

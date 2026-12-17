---
title: Key-value storage
description: "Configure and use Rapira's native key-value plugin with memory and Redis drivers, Rapira\\Future async operations, and [kv.<name>] TOML settings."
---

Rapira includes a native key-value plugin for shared caching, session storage, and coordination across PHP worker threads. Each storage is configured under `[kv.<name>]` in `rapira.toml` and accessed from PHP through `\Rapira\Kv\get_client()`.

Two drivers ship in the server binary: `memory` for process-wide in-memory storage and `redis` for Redis and Valkey backends. Every operation returns a `Rapira\Future` so network drivers can overlap multiple round trips on the host I/O runtime without blocking PHP.

> [!NOTE]
> Native key-value storage and `Rapira\Future` are available in Rapira `v0.12.0` and later.

## Enabling key-value storage {#enabling}

Add one or more `[kv.<name>]` tables alongside `[http]` or `[grpc]` in `rapira.toml`:

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "index.php"

[kv.cache]
driver = "memory"
memory_limit_mb = 64

[kv.sessions]
driver = "redis"
url = "redis://127.0.0.1:6379/0"
prefix = "sess:"
```

A configuration file with `[kv]` alone fails startup; configure `[http]` or `[grpc]` in the same file. An empty `[kv]` table also fails startup. Each storage table requires a `driver` key (`"memory"` or `"redis"`), and Rapira rejects unknown drivers or unknown driver keys at startup.

Rapira preserves the order of `[kv.<name>]` tables from `rapira.toml`. Calling `$client->getStorageNames()` returns the configured names in that exact order. See [The `[kv]` section](/docs/configuration/#kv) for a summary alongside other server tables.

> [!WARNING]
> Reload signals (`SIGUSR2`, `SIGHUP`) recycle PHP apps without reloading `[kv]` settings. Restart Rapira after editing `[kv.<name>]` in `rapira.toml`.

## Drivers {#drivers}

### Memory driver {#driver-memory}

The `memory` driver provides a process-wide in-memory key-value store shared across all PHP worker threads and pools. Data persists across requests, app recycles (`max_requests`), and reloads (`SIGUSR2`, `SIGHUP`), and resets when the server restarts.

```toml
[kv.cache]
driver = "memory"
memory_limit_mb = 64
max_key_bytes = 4096
sweep_interval_sec = 60
```

| Key | Type | Default | Meaning |
| --- | --- | --- | --- |
| `driver` | string | required | Must be `"memory"`. |
| `memory_limit_mb` | integer | `64` | Maximum cache weight in MiB (minimum `1`). |
| `max_key_bytes` | integer | `4096` | Maximum key length in bytes (minimum `1`). |
| `max_value_mb` | integer | per-shard cap | Maximum value size in MiB (minimum `1`). |
| `sweep_interval_sec` | integer | `60` | Background expiry scan interval in seconds (`0` through `86400`; `0` disables). |

The store evicts older entries when total entry weight reaches `memory_limit_mb`. Each entry weighs `128` bytes plus its key length and value length.

When `max_value_mb` is unset, Rapira computes the maximum value size from the per-shard capacity (at least 1 MiB when `memory_limit_mb` allows). Setting `max_value_mb` above what a single shard can admit within `memory_limit_mb` fails startup.

Expired keys are always rejected lazily on `get()`, `getMany()`, `has()`, and `setTtl()`. When `sweep_interval_sec` is positive, a background task periodically scans the store to reclaim expired entries that are no longer read.

Memory operations execute synchronously in process memory and return already-completed `Rapira\Future` objects. Configuring only `memory` storages does not start a multi-threaded I/O runtime.

### Redis driver {#driver-redis}

The `redis` driver connects to Redis or Valkey over TCP, TLS, or Unix domain sockets. It supports standalone servers, Redis Cluster, and Redis Sentinel using the host multi-threaded I/O runtime.

Configure exactly one topology key: `url`, `cluster`, or `sentinel`. Rapira connects eagerly during startup and fails startup if the backend is unreachable within `connect_timeout_ms`.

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

Supported URL schemes are `redis://` (plain TCP), `rediss://` (TLS using the system certificate store), and `redis+unix://` (Unix domain socket, for example `redis+unix:///run/redis.sock`). Optional `username`, `password`, `db`, and `resp3` keys override fields parsed from `url`.

#### Cluster

```toml
[kv.catalog]
driver = "redis"
cluster = ["redis://127.0.0.1:7001", "redis://127.0.0.1:7002"]
prefix = "cat:"
```

Cluster mode rejects `db` and `service_name`. Batch writes (`setMany()`), batch deletes (`deleteMany()`), and `clear()` group keys by Redis hash slot so multi-shard calls target each primary cleanly. Standard Redis `{tag}` hash tags work as expected.

#### Sentinel

```toml
[kv.sessions]
driver = "redis"
sentinel = ["redis://127.0.0.1:26379", "redis://127.0.0.1:26380"]
service_name = "mymaster"
db = 0
```

Sentinel mode requires a non-empty `service_name`. Every URL in `sentinel` must use the same TLS mode (`redis://`, `rediss://`, or `rediss://.../#insecure`). Primary connections inherit that TLS mode automatically.

When a primary fails over, becomes read-only, or times out, Rapira triggers one background primary refresh (with a 500 ms cooldown) without blocking caller timeouts.

#### Redis configuration keys

| Key | Type | Default | Meaning |
| --- | --- | --- | --- |
| `driver` | string | required | Must be `"redis"`. |
| `url` | string | unset | Standalone endpoint (`redis://`, `rediss://`, or `redis+unix://`). |
| `cluster` | list of strings | unset | Non-empty list of Redis Cluster seed URLs. |
| `sentinel` | list of strings | unset | Non-empty list of Redis Sentinel URLs. |
| `service_name` | string | unset | Primary service name for Sentinel mode (required with `sentinel`, rejected otherwise). |
| `username` | string | unset | Redis ACL username. |
| `password` | string | unset | Redis password (redacted from startup errors and logs). |
| `db` | integer | `0` (or URL path) | Database index (`>= 0`; rejected in Cluster mode). |
| `prefix` | string | `""` | Byte prefix prepended to every key and stripped from results. |
| `timeout_ms` | integer | `5000` | Per-operation deadline in milliseconds (`1` through `86400000`). |
| `connect_timeout_ms` | integer | `2000` | Startup and Sentinel refresh connection timeout in milliseconds (`1` through `86400000`). |
| `resp3` | boolean | `false` | Enables RESP3 protocol when `true`; `false` forces RESP2. |
| `max_key_bytes` | integer | `524288` | Maximum key length in bytes (minimum `1`; default 512 KiB). |
| `max_value_mb` | integer | `512` | Maximum value size in MiB (`1` through `512`). |

Redis TTLs use millisecond precision (`PX` and `PEXPIRE`). Positive microsecond TTLs round up to whole milliseconds with a minimum of `1` millisecond (`1` through `1000` microseconds becomes `1` millisecond).

`clear()` acts only on the storage's configured scope:

- **Standalone or Sentinel without `prefix`:** Runs `FLUSHDB ASYNC` on the configured database.
- **Standalone or Sentinel with `prefix`:** Scans matching keys with `SCAN` (`COUNT 500`) using an escaped glob pattern and removes them with `UNLINK`.
- **Cluster:** Verifies full 16,384-slot primary coverage via `CLUSTER SLOTS`, scans every primary, and unlinks matching keys per hash slot.

> [!TIP]
> Add private TLS root CAs to the operating system certificate store when connecting to `rediss://` endpoints.

## PHP API {#php-api}

The KV PHP API works in [Classic](/docs/classic/), [Worker](/docs/worker/), and [Dispatcher](/docs/dispatcher/) modes under `rapira serve`.

Call `\Rapira\Kv\get_client()` to obtain the `Rapira\Kv\KvClient` handle. If `[kv]` is not configured in `rapira.toml`, `\Rapira\Kv\get_client()` throws `Rapira\Exception\NoClientError`.

| Method | Signature | Behavior |
| --- | --- | --- |
| `Rapira\Kv\get_client` | `get_client(): KvClient` | Returns the KV client handle, or throws `Rapira\Exception\NoClientError`. |
| `KvClient::getStorage` | `getStorage(string $name): KvStorage` | Returns the named storage handle, or throws `Rapira\Kv\Exception\NoStorageError`. |
| `KvClient::getStorageNames` | `getStorageNames(): array` | Returns `list<non-empty-string>` in `rapira.toml` order. |
| `KvStorage::name` | `name(): string` | Returns this storage's configured name. |
| `KvStorage::get` | `get(string $key): Future` | Resolves to `string` when present, or `null` when absent or expired. |
| `KvStorage::getMany` | `getMany(array $keys): Future` | Resolves to `array<array-key, string>` with present keys in requested order. |
| `KvStorage::has` | `has(string $key): Future` | Resolves to `bool` (`true` when present and not expired). |
| `KvStorage::set` | `set(string $key, string $value, ?int $ttl = null): Future` | Stores `$value` with optional microsecond `$ttl` (`>= 1`); resolves to `null`. |
| `KvStorage::setMany` | `setMany(array $values, ?int $ttl = null): Future` | Stores all key-value pairs with optional microsecond `$ttl`; not atomic; resolves to `null`. |
| `KvStorage::delete` | `delete(string $key): Future` | Deletes `$key` (absent keys succeed); resolves to `null`. |
| `KvStorage::deleteMany` | `deleteMany(array $keys): Future` | Deletes all keys in `$keys` (not atomic; absent keys succeed); resolves to `null`. |
| `KvStorage::setTtl` | `setTtl(string $key, ?int $ttl): Future` | Sets microsecond `$ttl` (`>= 1`) or clears expiry (`null`); resolves to `bool` (`false` when absent or expired). |
| `KvStorage::clear` | `clear(): Future` | Deletes every entry in this storage's configured scope; resolves to `null`. |

Key and value rules enforced across all drivers:

- **Binary strings:** Keys and values are arbitrary byte strings. An empty string (`""`) is a valid stored value distinct from `null`.
- **Synchronous validation:** Empty keys, keys longer than `max_key_bytes`, values larger than `max_value_mb`, and `$ttl < 1` throw `\ValueError` immediately before starting an operation. Non-string entries in `getMany()`, `deleteMany()`, or `setMany()` throw `\TypeError` immediately.
- **Numeric PHP array keys:** PHP converts canonical decimal integer string keys (such as `"42"`) to `int` array keys in `getMany()` results. Passing PHP `int` keys to `setMany()` converts them to decimal strings.
- **Backend errors:** Unreachable servers, protocol errors, and driver `timeout_ms` expirations reject the returned `Future` with `Rapira\Kv\Exception\StorageException` when `await()` runs.

### Basic usage

```php
<?php

declare(strict_types=1);

$client = \Rapira\Kv\get_client();
$cache = $client->getStorage('cache');

// Store a value for 60 seconds (TTL uses microseconds).
$cache->set('user:42', '{"role":"admin"}', 60_000_000)->await();

$raw = $cache->get('user:42')->await();
if ($raw !== null) {
    $cache->setTtl('user:42', 120_000_000)->await();
}

$entries = $cache->getMany(['user:42', 'user:99'])->await();
$cache->delete('user:42')->await();
```

### Overlapping async operations

With network drivers such as `redis`, start multiple operations first and await their futures afterward. All operations run concurrently on the host I/O runtime instead of waiting sequentially for each network round trip.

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

### IDE autocomplete and static analysis

Install [`rapira/contract`](https://github.com/rapira-rs/contract) as a development dependency for interfaces, PHPDoc generics, and exception classes:

```bash
composer require --dev rapira/contract
```

You can also inspect the runtime stub files [`rapira_kv.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/plugins/kv/rapira_kv.stub.php) and [`rapira.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira.stub.php) in the Rapira repository.

## Working with `Rapira\Future` {#futures}

Client plugins return `Rapira\Future` objects representing host operations:

| Method | Signature | Behavior |
| --- | --- | --- |
| `isComplete` | `isComplete(): bool` | Returns `true` when the result or error is ready; never blocks. |
| `await` | `await(int $timeout = -1): mixed` | Waits for the result, throws the operation's exception on failure, or throws `Rapira\Exception\TimeoutException` when `$timeout` elapses. |

Key `Future` semantics:

- **Timeout argument:** `$timeout` is in microseconds. `-1` (default) waits without a caller timeout, `0` checks without blocking, and positive values wait up to that duration. Passing `$timeout < -1` throws `\ValueError`.
- **Retry after timeout:** When `$timeout` elapses, `await()` throws `Rapira\Exception\TimeoutException` while the underlying operation keeps running. You can call `await()` again on the same `Future` later.
- **Idempotent `await()`:** Calling `await()` again on a settled `Future` returns the same value or rethrows the same exception object instance (`===`).
- **Unawaited operations:** Operations start when the method is called and run to completion even if you drop the `Future` without calling `await()`. They can outlive the current request, have no guaranteed relative completion order, and log failures under the `kv` target at `warn` level.
- **PHP execution timers and watchdog:** `await()` pauses Linux per-thread PHP execution timers (`max_execution_time`), respects the remaining wall-clock budget, and wakes immediately when [`request_terminate_timeout_secs`](/docs/process-model/#pool-management) fires.

## Logging and shutdown {#logging-and-shutdown}

- **Log target:** Startup messages (`info`), Sentinel primary refresh failures (`warn`), unawaited KV operation failures (`warn`), and driver shutdown warnings (`warn`) emit under the `kv` target. See [Logging](/docs/logging/#per-target-overrides).
- **Graceful shutdown:** After PHP workers stop, Rapira drains in-flight `Future` operations and shuts down KV drivers within the remaining [`[server].stop_timeout_secs`](/docs/configuration/#the-server-section) budget. If the deadline expires with unfinished futures, Rapira logs a warning on the `rapira` target and exits. A second `SIGTERM` or `SIGINT` forces immediate exit with code `130`.

<section class="faq-section">
<details class="faq-item">
<summary>Does the memory driver keep data across SIGUSR2 reloads?</summary>
<div class="faq-answer">

Yes. In-memory KV storages live in the host process outside PHP worker heaps. App recycles (`max_requests`) and reloads (`SIGUSR2`, `SIGHUP`) preserve in-memory entries. Restarting the `rapira` process clears them.

</div>
</details>
<details class="faq-item">
<summary>Why are KV TTLs in microseconds instead of seconds?</summary>
<div class="faq-answer">

All Rapira PHP timeout and TTL APIs (`Dispatcher::receive()`, `Future::await()`, and KV TTLs) use integer microseconds for consistency. The `memory` driver tracks nanosecond-resolution deadlines, and the `redis` driver rounds positive microsecond TTLs up to at least `1` millisecond.

</div>
</details>
<details class="faq-item">
<summary>Why does \Rapira\Kv\get_client() throw NoClientError?</summary>
<div class="faq-answer">

`\Rapira\Kv\get_client()` throws `Rapira\Exception\NoClientError` when `rapira.toml` has no `[kv.<name>]` table. Add at least one `[kv.<name>]` section and restart Rapira.

</div>
</details>
</section>

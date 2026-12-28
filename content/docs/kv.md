---
title: Key-value storage
description: "Configure and use Rapira's native key-value plugin with memory and Redis drivers, Rapira\\Future async operations, and [kv.<name>] TOML settings."
---

Rapira includes a native key-value plugin for shared caching, session storage, and coordination across PHP worker threads. Configure each storage under `[kv.<name>]` in `rapira.toml` and access it from PHP through `\Rapira\Kv\get_client()`.

Two drivers ship in the server binary: `memory` for process-wide in-memory storage and `redis` for Redis and Valkey backends. Every operation returns a `Rapira\Future`. Starting a network operation returns immediately so PHP can overlap round trips on the host I/O runtime. Calling `await()` blocks the PHP worker thread until the result arrives.

> [!NOTE]
> Native key-value storage and `Rapira\Future` are available in Rapira `v0.12.0` and later.

## Enabling key-value storage {#enabling}

Add one or more `[kv.<name>]` tables alongside `[http]` or `[grpc]` in `rapira.toml`:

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

A configuration file with `[kv]` alone fails startup; configure `[http]` or `[grpc]` in the same file. An empty `[kv]` table also fails startup. Each storage table requires a `driver` key (`"memory"` or `"redis"`), and Rapira rejects unknown drivers or unknown driver keys at startup.

Rapira preserves the order of `[kv.<name>]` tables from `rapira.toml`. Calling `$client->getStorageNames()` returns the configured names in that exact order. See [The `[kv]` section](/docs/configuration/#kv) for the full TOML key schema.

> [!WARNING]
> On Linux and macOS, reload signals (`SIGUSR2`, `SIGHUP`) recycle PHP apps without reloading `[kv]` settings. Restart Rapira after editing `[kv.<name>]` in `rapira.toml`.

## Drivers {#drivers}

### Memory driver {#driver-memory}

The `memory` driver provides a process-wide in-memory key-value store shared across all PHP worker threads and pools. Data persists across requests, app recycles (`max_requests`), and Linux or macOS reloads (`SIGUSR2`, `SIGHUP`), and resets when the server restarts.

```toml
[kv.cache]
driver = "memory"
memory_limit_mb = 64
key_limit_bytes = 4096
sweep_interval_sec = 60
```

See [The `[kv]` section (`memory`)](/docs/configuration/#kv-memory) for all `memory` keys, types, and defaults.

The driver divides `memory_limit_mb` across independent cache shards, and each shard enforces its own weight limit. Each entry weighs `128` bytes plus its key length and value length. Under memory pressure, a full shard can evict entries before their TTL expires even when other shards have free space.

When `value_limit_mb` is unset, Rapira subtracts `key_limit_bytes` and `128` bytes of overhead from each shard's admission capacity. Rapira targets at least 1 MiB before that deduction when `memory_limit_mb` allows. Set `value_limit_mb` explicitly when your application requires a guaranteed minimum value size. Startup fails if `value_limit_mb` exceeds what a single shard can admit within `memory_limit_mb`.

Reads on `get()`, `getMany()`, `has()`, and `setTtl()` reject expired keys lazily. When `sweep_interval_sec` is positive, a background task periodically scans the store to reclaim unread expired entries.

Memory operations execute synchronously in process memory, ignore operation timeouts (`withTimeout()`), and return already-completed `Rapira\Future` objects. Configuring only `memory` storages does not start a multi-threaded I/O runtime.

### Redis driver {#driver-redis}

The `redis` driver connects to Redis or Valkey over TCP, TLS, or Unix domain sockets. It supports standalone servers, Redis Cluster, and Redis Sentinel using the host multi-threaded I/O runtime.

Configure exactly one topology key: `url`, `cluster`, or `sentinel`. Rapira connects eagerly during startup and fails startup if the backend is unreachable within `connect_timeout_ms`. See [The `[kv]` section (`redis`)](/docs/configuration/#kv-redis) for all `redis` keys, types, and defaults.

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

Supported URL schemes are `redis://` (plain TCP), `rediss://` (TLS verified against the operating system certificate store, or `rediss://.../#insecure` to skip certificate verification), and `redis+unix://` on Linux and macOS (for example `redis+unix:///run/redis.sock`). Windows rejects `redis+unix://` URLs at startup. Optional `username`, `password`, `db`, and `resp3` keys override fields parsed from `url`. Omitting `resp3` keeps any `?protocol=resp3` query parameter from `url`, while explicit `resp3 = false` forces RESP2.

#### Cluster

```toml
[kv.catalog]
driver = "redis"
cluster = ["redis://127.0.0.1:7001", "redis://127.0.0.1:7002"]
prefix = "cat:"
```

Cluster mode rejects `db` and `service_name`. Batch writes (`setMany()`), batch deletes (`deleteMany()`), and prefixed `clear()` group keys by CRC16 hash slot so each batch targets one primary. Unprefixed `clear()` runs `FLUSHDB ASYNC` on every primary. Keys that share a `{tag}` hash tag map to the same slot.

Setting `resp3 = true` enables RESP3 and `resp3 = false` forces RESP2 across all seeds. When you omit `resp3`, Rapira inherits the seed URL protocol and rejects mixed protocols. Cluster mode rejects Unix sockets, mixed TLS modes (including verified `rediss://` with `rediss://.../#insecure`), and mismatched seed databases. It also rejects mixed or asymmetric inline credentials when `username` or `password` is unset. Background Cluster recovery uses a 1-second cooldown. When Cluster recovery is unavailable or in cooldown, commands fail with `StorageException` (`"Redis cluster connection is unavailable"`) without retrying automatically.

#### Sentinel

```toml
[kv.sessions]
driver = "redis"
sentinel = ["redis://127.0.0.1:26379", "redis://127.0.0.1:26380"]
service_name = "mymaster"
db = 0
```

Sentinel mode requires a non-empty `service_name`. Every URL in `sentinel` must use the same TLS mode (all `redis://`, all `rediss://`, or all `rediss://.../#insecure`). Primary connections inherit that TLS scheme automatically. Primary lookups poll Sentinels unordered (up to 3 concurrently per wave) with `connect_timeout_ms` split across waves. TCP keepalive and Linux `TCP_USER_TIMEOUT` settings apply to Sentinel and primary connections.

Unrecoverable connection errors, `READONLY`, `MASTERDOWN`, and operation timeouts trigger one background primary refresh (with a 500 ms cooldown) outside the caller's operation timeout. Successful reads can continue on a demoted primary until a write or error triggers refresh. Rapira returns the original `StorageException` to PHP without retrying the failed operation automatically.

#### TTL precision, `clear()`, and TLS roots

Redis TTLs use millisecond precision (`PX` and `PEXPIRE`). Positive microsecond TTLs round up to whole milliseconds with a minimum of `1` millisecond (`1` through `1000` microseconds becomes `1` millisecond).

`clear()` acts only on the storage's configured scope:

- **Standalone or Sentinel without `prefix`:** Runs `FLUSHDB ASYNC` on the configured database.
- **Standalone or Sentinel with `prefix`:** Scans matching keys with `SCAN` (`COUNT 500`) using an escaped glob pattern and removes them with `UNLINK`.
- **Cluster without `prefix`:** Verifies full 16,384-slot primary coverage via `CLUSTER SLOTS` and runs `FLUSHDB ASYNC` on every primary.
- **Cluster with `prefix`:** Verifies full 16,384-slot primary coverage via `CLUSTER SLOTS`, scans every primary, and runs per-slot `UNLINK` with bounded concurrency (`32`).

> [!NOTE]
> TLS connections (`rediss://`) verify certificates against the operating system certificate store. Append `/#insecure` (`rediss://host:6379/#insecure`) to skip certificate verification for self-signed or private test servers.

## PHP API {#php-api}

The KV PHP API works in [Classic](/docs/classic/), [Worker](/docs/worker/), and [Dispatcher](/docs/dispatcher/) modes under `rapira serve`.

Call `\Rapira\Kv\get_client()` to obtain the `Rapira\Kv\KvClient` handle. If `[kv]` is not configured in `rapira.toml`, `\Rapira\Kv\get_client()` throws `Rapira\Exception\NoClientError`.

| Method | Signature | Behavior |
| --- | --- | --- |
| `Rapira\Kv\get_client` | `get_client(): KvClient` | Returns the KV client handle, or throws `Rapira\Exception\NoClientError`. |
| `KvClient::getStorage` | `getStorage(string $name): KvStorage` | Returns the named storage handle, or throws `Rapira\Kv\Exception\NoStorageError`. |
| `KvClient::getStorageNames` | `getStorageNames(): array` | Returns `list<non-empty-string>` in `rapira.toml` order. |
| `KvStorage::name` | `name(): string` | Returns this storage's configured name. |
| `KvStorage::withTimeout` | `withTimeout(?int $timeout): static` | Returns a new storage handle bounded by `$timeout` microseconds (`null` restores the configured timeout); original handle stays unchanged; throws `\ValueError` if `$timeout < 1`. |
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
- **Synchronous validation:** Empty keys, keys longer than `key_limit_bytes`, values larger than `value_limit_mb`, and `$ttl < 1` throw `\ValueError` immediately before starting an operation. Non-string entries in `getMany()`, `deleteMany()`, or `setMany()` throw `\TypeError` immediately.
- **Numeric PHP array keys:** PHP converts canonical decimal integer string keys (such as `"42"`) to `int` array keys in `getMany()` results. Passing PHP `int` keys to `setMany()` converts them to decimal strings.
- **Backend errors:** Unreachable servers, protocol errors, and driver `timeout_ms` expirations reject the returned `Future` with `Rapira\Kv\Exception\StorageException` when `await()` runs.
- **Per-handle timeouts:** `$storage->withTimeout($timeout)` returns a new handle with a `$timeout` microsecond operation limit (`null` restores `timeout_ms`) and leaves the original handle unchanged. The timeout starts when you call the storage method (not `await()`) and covers connect, reconnect, and response. Expired operations reject with `StorageException` (not `TimeoutException`). The `memory` driver executes inline and ignores this timeout.
- **Failed writes:** If `set()`, `setMany()`, `delete()`, `deleteMany()`, `setTtl()`, or `clear()` throws `StorageException` (including a timeout or lost connection after send), the write outcome is unknown. The backend may have applied the write in full or in part; callers that must know must read back.

### Basic usage (Classic mode)

This entry script runs with `mode = "classic"` from the configuration above:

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

### Overlapping async operations (Classic mode)

With network drivers such as `redis`, start all operations first. Call `await()` on each `Future` afterward. The host I/O runtime executes the pending operations concurrently:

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

Add [`rapira.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira.stub.php), [`rapira_kv.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/plugins/kv/rapira_kv.stub.php), and [`rapira_exception.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira_exception.stub.php) to your project for IDE completion. See [`rapira-rs/contract`](https://github.com/rapira-rs/contract) for full PHPDoc generic definitions.

## Working with `Rapira\Future` {#futures}

Client plugins return `Rapira\Future` objects representing host operations:

| Method | Signature | Behavior |
| --- | --- | --- |
| `isComplete` | `isComplete(): bool` | Returns `true` when the result or error is ready; never blocks. |
| `await` | `await(int $timeout = -1): mixed` | Waits for the result, throws the operation's exception on failure, or throws `Rapira\Exception\TimeoutException` when `$timeout` elapses. |

Key `Future` semantics:

- **Worker blocking:** Starting an operation never blocks PHP. Calling `await()` with `-1` or a positive timeout blocks the PHP worker thread until settlement or timeout. In Dispatcher mode, this wait pauses other Fibers on that worker. Use `isComplete()` or `await(0)` for non-blocking checks inside a Fiber scheduler.
- **Timeout argument:** `$timeout` is in microseconds. `-1` (default) waits without a caller timeout, `0` checks without blocking, and positive values wait up to that duration. Passing `$timeout < -1` throws `\ValueError`.
- **Retry after timeout:** When `$timeout` elapses, `await()` throws `Rapira\Exception\TimeoutException` while the underlying operation keeps running. You can call `await()` again on the same `Future` later.
- **Idempotent `await()`:** Calling `await()` again on a settled `Future` returns the same value or rethrows the same exception object instance (`===`).
- **Unawaited operations:** Calling a storage method starts the operation immediately, and it runs to completion even if you drop the `Future` without calling `await()`. Unawaited operations can outlive the current request, have no guaranteed relative completion order, and log failures on target `rapira` at `error` level with `plugin = "kv"`.
- **PHP execution timers and watchdog:** `await()` pauses Linux per-thread PHP execution timers (`max_execution_time`) and respects the remaining wall-clock budget. On Windows, `max_execution_time` stays active during `await()`, and `await()` checks it every 10 ms. On all platforms, `await()` wakes immediately when [`request_terminate_timeout_secs`](/docs/process-model/#pool-management) fires.

## Logging and shutdown {#logging-and-shutdown}

- **Log targets:** Storage startup messages (`info`), Sentinel primary refresh failures (`warn`), and driver shutdown warnings (`warn`) emit under the `kv` target. Unawaited `Future` failures emit under the `rapira` target at `error` level with `plugin = "kv"`. See [Logging](/docs/logging/#per-target-overrides).
- **Graceful shutdown:** After PHP workers stop, Rapira drains in-flight `Future` operations and shuts down KV drivers within the remaining [`[server].stop_timeout_secs`](/docs/configuration/#server) budget. If the deadline expires with unfinished futures, Rapira logs a warning on the `rapira` target and exits. A second `SIGTERM` or `SIGINT` (or `Ctrl-C` / `Ctrl-Break` on Windows) forces immediate exit with code `130`.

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

`\Rapira\Kv\get_client()` throws `Rapira\Exception\NoClientError` when `rapira.toml` has no `[kv.<name>]` table. Add at least one `[kv.<name>]` table to `rapira.toml`. Restart Rapira to load the new configuration.

</div>
</details>
</section>

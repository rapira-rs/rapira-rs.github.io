---
title: "'make it faster' the correct way"
date: 2026-12-08
description: "How we find and fix real performance bottlenecks in Rapira using CPU pinning, frame-pointer release builds, perf, flamegraphs, a multi-VM benchmark rig, and PGO."
author: Rapira Team
image: /blog/make-it-faster-the-correct-way/preview.jpg
imageDark: /blog/make-it-faster-the-correct-way/preview-dark.jpg
tags: ["performance", "rust", "sys"]
---

Asking an engineer or an AI agent to "make it faster" usually creates noise. Without measurements, you guess where CPU time goes. You add speculative caches, rewrite allocations in cold code, and test once on an unpinned laptop.

Real optimization follows a strict loop. First, isolate the hardware and reproduce the workload. Next, profile an optimized binary with symbols and read the counters and flamegraphs. Finally, fix only what the profile proves and verify the change against measured noise.

Consider a real regression from our benchmark dashboard. In [PR #355](https://github.com/rapira-rs/rapira/pull/355), we added symlink containment to [static file serving](/docs/static-files/). Every unit test and end-to-end test passed. After merge, [rapira.rs/benchmarks](https://rapira.rs/benchmarks/) flagged a red cliff on `hello-rapira-dispatcher-static`. Capacity dropped by `36.15%`, from `359,801` to `229,716 req/s`, and `p99` latency jumped by `31.17%`, from `2.75 ms` to `3.61 ms`. Meanwhile, `hello-rapira-dispatcher` without static middleware moved by `+0.81%`, which stayed inside our `2.5%` noise floor.

{{< static-regression-chart >}}

The dashboard already isolated the change to one middleware on cache misses. Both `hello` targets hit `GET /?name=you` and run the same PHP script. Only the `[http.static]` middleware differed between them. Here is the exact engineering workflow that turned that `-36.15%` regression into a `+22.44%` gain above the baseline.

## Pin processes to disjoint CPU cores

Unpinned single-host benchmarks often produce impossible numbers. When the server and load generator share cores, threads fight for CPU time and migrate across L3 cache complexes (CCDs). Every cross-CCD migration invalidates local cache lines and creates huge scheduler variance.

We hit a textbook example while benchmarking OpenTelemetry host spans on a 32-vCPU KVM guest backed by an AMD Ryzen 9 9950X3D. We tested a 4-worker HTTP dispatcher (`wrk -t4 -c64`, 5 s warmup, 10 s run) in three modes: tracing disabled, `always_off`, and `always_on`. Without core pinning, recording and exporting `56.5 MB` of spans looked `12%` to `14%` faster than disabling tracing completely. Even reversing the run order from `always_on` back to `disabled` kept the inverted order.

| Mode | Unpinned forward (`a -> b -> c`) | Unpinned reversed (`c -> b -> a`) | Pinned (`0-7` vs `19,20,25-30`) | Pinned delta | Pinned `p99` |
| --- | ---: | ---: | ---: | ---: | --- |
| OTel disabled (`a`) | 382,276 req/s | 390,340 req/s | 575,417 req/s | 0.00% | 484 / 460 us |
| `always_off` (`b`) | 406,691 req/s | 412,344 req/s | 560,268 req/s | -2.63% | 699 / 671 us |
| `always_on` (`c`) | 437,198 req/s | 431,951 req/s | 516,811 req/s | -10.18% | 1.01 / 1.11 ms |

The KVM guest hid the dual-CCD L3 cache topology of the physical Ryzen 9 9950X3D. Cross-vCPU migrations dropped baseline throughput by about `32%` and buried the per-request cost of tracing. Pinning `rapira` and the local OTLP collector to vCPUs `0-7` and `wrk` to disjoint idle vCPUs `19,20,25-30` fixed both problems. Baseline throughput jumped to `575,417 req/s`, and true cost order returned with round-to-round spread under `1%`.

Follow four rules when you benchmark locally on one host:

- **Check host load first:** Inspect `/proc/stat` or `mpstat -P ALL` so you exclude noisy cores used by other processes.
- **Separate server and client cores:** Use `taskset -c` to put the server and client on disjoint cores.
- **Verify client headroom:** Confirm that the load generator stays unsaturated. Tools like `ghz` and `k6` spend roughly 4x Rapira's CPU per gRPC call.
- **Alternate run order and run A/A checks:** Run `A -> B -> B -> A` pairs on the same setup. Measure `A` against `A` first to learn your noise floor.

With core pinning in place, we reproduced the PR #355 regression locally (`workers = 2`, PHP `8.6.1-dev` ZTS). We pinned `rapira` to cores `0-7` and ran `wrk -t8 -c256 -d10s --latency` from cores `8-15`:

```bash
taskset -c 0-7 ./rapira serve static.toml &
taskset -c 8-15 wrk -t8 -c256 -d10s --latency 'http://127.0.0.1:8080/?name=you'
```

On `GET /?name=you`, throughput fell from `578,608 req/s` (`#354`) to `316,165 req/s` (`#355`, `-45.4%`). On `GET /nonexistent?name=you`, throughput fell from `456,339 req/s` to `297,125 req/s` (`-34.9%`). Cached file hits on `/expect.txt` stayed fast (`799,307` vs `810,359 req/s`), and disabling `[http.static]` showed no change (`734,686` vs `734,296 req/s`).

## Compile a release binary with symbols and frame pointers

Never optimize from an unoptimized `-O0` debug build. Debug builds omit function inlining, keep iterator state machines unrolled, and add integer overflow checks. Hotspots in a debug binary often vanish in release mode, while real bottlenecks stay hidden.

Instead, build your exact release profile with DWARF debug info and frame pointers enabled. For Rapira (`lto = "thin"`, `codegen-units = 1` in `Cargo.toml`), run:

```bash
CARGO_PROFILE_RELEASE_DEBUG=true \
RUSTFLAGS="--cfg tokio_unstable -C force-frame-pointers=yes" \
cargo build --release --bin rapira
```

> [!NOTE]
> **Why `--cfg tokio_unstable` is in `RUSTFLAGS`**
>
> `--cfg tokio_unstable` is not a profiling or test flag. It is Rapira's standard build flag across local builds, CI, and release binaries. Rapira enables Tokio's `io-uring` feature in `Cargo.toml` so `tokio::fs` file reads can use `io_uring` on Linux when the kernel allows it. Tokio requires `--cfg tokio_unstable` for `io-uring`, so keep it when you set custom `RUSTFLAGS`. Only `CARGO_PROFILE_RELEASE_DEBUG=true` and `-C force-frame-pointers=yes` are profiling flags here. See [Build from source](/docs/intro/build-from-source/) for standard build flags.

The same rule applies to every native shared library (`.so`) that your process links or loads at runtime. If any `.so` library omits debug symbols or frame pointers, call stacks stop at unknown frames when execution enters it. Native `.so` dependencies need `-O2 -g -fno-omit-frame-pointer`, or matching `debuginfod` symbols on distributions that preserve frame pointers. On `x86_64`, confirm frame pointers in any `.so` by checking a disassembled function prologue for `push %rbp; mov %rsp,%rbp`.

In Rapira, `libphp.so` is our concrete case of this rule, so we inspect `execute_ex` to keep PHP worker stacks complete. When you profile through `rapira-rs/benchmarks`, pass `FRAME_POINTERS=1` to add `-C force-frame-pointers=yes` to server builds.

Frame pointers solve two common profiling traps we observed on thin-LTO Rust binaries:

- **Avoid `--call-graph=dwarf` on thin LTO:** Under `lto = "thin"` and `codegen-units = 1`, DWARF unwinding stopped at the first Rust frame. Frame-pointer unwinding (`--call-graph=fp`) resolved `99.9%` of stacks cleanly.
- **Use `--no-inline` with `perf script`:** Synthetic inline expansion on LTO binaries inserts misleading `drop` and reference-counting chains.

Use the frame-pointer build to find hotspots. Confirm final throughput deltas on a plain release build.

## Inspect hardware counters and CPU profiles with perf

Start with `perf stat` before opening a call tree. Hardware counters show whether a slowdown comes from extra instructions, cache misses, branch mispredictions, or scheduler context switches.

> [!WARNING]
> **KVM guests: watch out for per-PID `perf -p` hypervisor traps**
>
> Inside a KVM guest, `perf stat -p <pid>` triggers `amd_pmu_v2_enable_all` (`native_write_msr`) hypervisor traps on every `futex` and `epoll` switch. In our OpenTelemetry tests, per-PID monitoring cut throughput by about `64%` (`~206k req/s` flat across modes). When the server stays pinned to cores `0-7`, monitor those cores with `-C 0-7` instead of `-p <pid>`. CPU-wide monitoring removed the traps, restored `551.6k req/s` throughput, kept counters at `100.0%`, and lost zero samples.

Run `perf stat` and `perf record` against the pinned server cores during steady load:

```bash
# 1. Measure hardware counters on pinned server cores 0-7
perf stat -C 0-7 -e cycles,instructions,cache-references,cache-misses,branches,branch-misses,context-switches -- sleep 8

# 2. Sample CPU call stacks with frame pointers
perf record -C 0-7 -F 499 --call-graph=fp -o pr355.perf.data -- sleep 8

# 3. Print top inclusive call trees and compare two captures
perf report -i pr355.perf.data --stdio --no-inline --percent-limit 1
perf diff pre-static.perf.data pr355.perf.data
```

Here is what `perf stat` printed on `GET /?name=you` and `GET /nonexistent?name=you` before and after commit `eed58801`:

| Build | Endpoint | Req/s | Cycles/req | Insns/req | IPC | Branches/req | Cache miss % |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `pre-static` (`13855cc0`) | `/?name=you` | 426,085 | 63,152 | 44,270 | 0.70 | 8,715 | 6.45% |
| `eed58801` | `/?name=you` | 260,093 | 124,394 (+97%) | 121,934 (+175%) | 0.98 | 24,758 (+184%) | 2.84% |
| `pre-static` (`13855cc0`) | `/nonexistent?name=you` | 338,918 | 80,564 | 58,828 | 0.73 | 11,711 | 6.43% |
| `eed58801` | `/nonexistent?name=you` | 244,530 | 126,670 (+57%) | 123,331 (+110%) | 0.97 | 24,850 (+112%) | 2.81% |

Notice the counter trap here. Instructions per cycle (IPC) rose from `0.70` to `0.98`, and the cache-miss percentage dropped by half. That happened because the CPU executed a tight, cache-friendly syscall loop three times longer per request. Always divide cycles and instructions by completed requests instead of trusting raw IPC or miss ratios.

Next, `perf report --stdio` showed why cycles per request doubled. Time inside `StaticFiles::on_request` jumped from `13.32%` to `44.86%` of total samples (`32,603` samples on `eed58801`). Almost all of that growth sat in one call chain: `CachingBackend::resolve_allowed` (`38.13%`), `std::sys::fs::unix::canonicalize` (`36.19%`), `libc::__readlink` (`34.19%`), and kernel `__x64_sys_readlink` (`24.17%`).

Running `strace` on a single request explained the exact syscall count. On Linux, glibc `realpath()` executes one `readlink()` syscall for every path component from `/` down to the leaf. Before `eed58801`, `GET /?name=you` executed one `statx` syscall on the static root directory. Commit `eed58801` called `std::fs::canonicalize()` on both the target path and `self.root` before checking if the path existed or was a directory. That turned one `statx` into `18 readlink` plus `1 statx` syscalls locally (10 `readlink` on the shorter CI path). On `/nonexistent?name=you`, `tower-http` `ServeDir` swallows `NotFound` during `is_dir()` and still calls `open()`, producing `20 readlink` syscalls per miss.

## Analyze flamegraphs

Text tables from `perf report` show top callers, while flamegraphs expose the full CPU budget on one screen. Convert `perf script --no-inline` output into an SVG flamegraph with Brendan Gregg's `FlameGraph` tools, or load folded stacks into `go tool pprof`:

```bash
# Single capture flamegraph
perf script -i pr355.perf.data --no-inline | stackcollapse-perf.pl | flamegraph.pl --minwidth 0.5 > pr355.svg

# Differential flamegraph (red = regression, blue = improvement)
difffolded.pl pre-static.folded pr355.folded | flamegraph.pl > diff.svg
```

{{< flamegraph-diagram >}}

Read a flamegraph with four rules:

- **Width shows CPU share, not time:** The X axis sorts sibling frames alphabetically and scales width by sample count. A wider box consumes more CPU.
- **Height shows stack depth:** Bottom boxes are thread roots (such as `rapira-io-*` and `rapira-http-*` in Rapira), and upward stacks lead to active leaf code.
- **Hunt for wide top plateaus:** A wide top bar like `__x64_sys_readlink` burns CPU directly. Trace down to see why the caller runs it.
- **Separate thread groups and compare diffs:** Inspect I/O threads separately from worker threads (in Rapira, `rapira-io-*` shards versus `rapira-http-*` PHP workers). Differential flamegraphs highlight regressions in red and speedups in blue.

Reading the whole width of `StaticFiles::on_request` also exposed three secondary miss costs that guesswork never finds:

- **Unconditional write locks:** `CachingBackend` acquired `RwLock<Store>::write()` on every cache miss even for absent keys, costing `1.16%` to `1.64%` CPU.
- **Heap allocation before miss check:** `CachingBackend::open()` allocated `Box::pin(self.clone().fill(path))` and cloned three `Arc` handles before checking disk.
- **Redundant directory probes:** `StaticFiles::eligible()` forwarded `/` and trailing-slash URLs to `ServeDir`, even though `append_index_html_on_directories(false)` never serves directory indexes.

## Fix only what the profile proved

In [PR #415](https://github.com/rapira-rs/rapira/pull/415), we targeted only the four bottlenecks shown in the profile while preserving strict symlink containment:

- **Probe metadata before `canonicalize()`:** Call `std::fs::metadata()` before `resolve_allowed()` so missing paths and directories skip `canonicalize()`. Regular files still check symlink containment.
- **Skip write locks and `Box::pin` on misses:** Absent entries return under the read lock via `CachingOpenFuture::Ready`. Misses never take `RwLock::write()` or box a future.
- **Fast-reject trailing-slash URLs:** `StaticFiles::eligible()` rejects paths ending in `/` before touching `ServeDir`.
- **Cache the canonical root by inode identity:** `Store` caches `canon_root` by `(dev, ino)` with a 1-second TTL, refreshing immediately on symlink swaps.

Both local pinned runs (2 workers) and the full CI benchmark rig verified the fix:

| Environment and case | Before fix (`PR #355`) | After fix (`PR #415`) | vs pre-#355 baseline |
| --- | ---: | ---: | ---: |
| Local pinned `GET /?name=you` | 316,165 req/s | 720,869 req/s | +24.6% (vs 578,608) |
| Local pinned `GET /nonexistent?name=you` | 297,125 req/s | 558,834 req/s | +22.5% (vs 456,339) |
| CI `hello-rapira-dispatcher-static` cap | 229,716 req/s | 451,472 req/s | +22.44% (vs 2aa0751) |
| CI `hello-rapira-dispatcher-static` p99 | 3,611 us | 2,795 us | -1.81% (vs 2aa0751) |

That turned a `-36.15%` red regression on [rapira.rs/benchmarks](https://rapira.rs/benchmarks/) into a `+22.44%` green improvement, and `web-rapira-dispatcher` returned within noise (`-0.66%`).

## Why we use two load-generator servers and one Rapira server

Single-host `taskset` tests isolate regressions fast during development. However, shared localhost loopback stacks still differ from real multi-host TCP traffic. In [`rapira-rs/benchmarks`](https://github.com/rapira-rs/benchmarks), we automate nightly A/B runs on dedicated Google Compute Engine hardware.

{{< bench-rig-diagram >}}

A standard rig provisions three collocated VMs in `europe-west4` (plus an optional fourth `c3d-highcpu-8` PostgreSQL 18.6 VM for database targets):

- **One Rapira server (`c3d-highcpu-16`):** 8 physical AMD EPYC Genoa cores with SMT disabled (`threads_per_core = 1`).
- **Two separate load-generator servers (`2x c3d-highcpu-8`):** 4 physical cores each (SMT disabled), running `wrk2` for HTTP/1.1 and `h2load` for gRPC.
- **Pinned environment:** All VMs use `gVNIC`, one pinned Fedora Cloud 44 image, `chrony` clock sync, and GCE `max_run_duration` auto-delete (~$2.13 per 85-minute CI run).

Why split traffic across two dedicated loader VMs instead of using one loader or running everything on one box? First, one loader VM saturated at ~92% CPU on fast `hello` workloads. Earlier single-loader runs pushed `wrk2` calibration intervals late on one overloaded thread. That caused `+11%` to `+13%` phantom `p99` jumps with unchanged Rapira code. Adding a second loader VM cuts per-loader CPU in half so the load generators never become the bottleneck.

Second, cloud VMs from the same machine family still vary by up to `10%` across separate boots (`10.19%` on `grpc-rapira` capacity, `15.36%` on HTTP `p99`). Our driver removes that drift with four safeguards:

- **Paired alternating rounds:** Each run tests `base` and `new` back-to-back on the same VMs across three alternating rounds (`base/new`, `new/base`, `base/new`).
- **Separate `rate` and `cap` stages:** The `rate` stage holds constant load near ~50% server CPU to measure `p99`, `RSS`, and `PSS`. The `cap` stage drives fewer workers past saturation to measure `successful_rps`.
- **Calibrated A/A noise floors:** We test a binary against itself to set noise floors (`2.5%` capacity, `3.0%` HTTP `p99`, `2.0%` RSS, `19.5%` gRPC `p99`). Points turn green or red only when all three rounds agree on sign and exceed the floor.
- **Strict voids and skew retries:** Any NIC drop, transport error, probe failure, or server `WARN`/`ERROR` log voids the cell. A skewed `wrk2` loader calibration triggers one retry.

You can launch the same rig locally or sync an uncommitted checkout with `FRAME_POINTERS=1` to run `perf` on GCE:

```bash
make up RIG_NAME=dev-bench REF=main BASE=$(python3 -m rig base --suite ci) FRAME_POINTERS=1
make bench
make down
```

## Profile-Guided Optimization (PGO) on real traffic

Once you eliminate wasted syscalls and lock contention, Profile-Guided Optimization (PGO) squeezes extra performance out of LLVM. PGO feeds branch probabilities and call frequencies into `rustc` so LLVM lays out hot paths and sidelines cold code.

After `make bench` finishes on the GCE rig, `make pgo` collects a merged PGO profile across the full CI workload (`box/pgo.sh` and `rig/pgo.py`). It builds an instrumented `rapira` binary and runs every `rate` target from both loaders:

```bash
RUSTFLAGS="--cfg tokio_unstable -Cprofile-generate=/opt/bench/pgo/data -Cllvm-args=-runtime-counter-relocation -Cllvm-args=-disable-vp" \
cargo build --release --locked --bin rapira --target x86_64-unknown-linux-gnu
```

Notice two non-obvious flags in that build. Processes that terminate via `_exit` skip normal exit handlers and lose all `.profraw` counters silently. Setting `LLVM_PROFILE_FILE="/opt/bench/pgo/data/rapira-%p%c.profraw"` enables LLVM continuous mode (`%c`), which mmaps counters directly to disk. On Linux, continuous mode requires `-Cllvm-args=-runtime-counter-relocation` and `-Cllvm-args=-disable-vp` (disabling value profiling).

After every target completes with zero transport errors, `box/pgo.sh` merges `.profraw` files using the matching toolchain's `llvm-profdata`:

```bash
llvm-profdata merge -o merged.profdata data/*.profraw
llvm-profdata show --counts --function=check_request merged.profdata
llvm-profdata show --counts --function=status_in_trailers merged.profdata
```

Those two `llvm-profdata show` checks confirm non-zero block counts inside hot HTTP (`check_request`) and gRPC (`status_in_trailers`) functions so empty profiles fail immediately. CI collects native `x86_64` profiles on GCE and native `aarch64` profiles on Linux ARM64 runners. It publishes immutable `pgo-<sha7>-<digest8>-linux-<arch>.tar.gz` archives and `pgo-index.json` to the [`pgo` release in `rapira-rs/benchmarks`](https://github.com/rapira-rs/benchmarks/releases/tag/pgo). Release workflows validate the matching `rustc` and LLVM versions and apply the profile to Linux binaries, static binaries, and Docker images. To apply a matching Linux profile locally, pass `-Cprofile-use`, `-Cllvm-args=-disable-vp`, and `--target`:

```bash
RUSTFLAGS="--cfg tokio_unstable -Cprofile-use=/abs/path/merged.profdata -Cllvm-args=-disable-vp" \
cargo build --release --locked --bin rapira --target x86_64-unknown-linux-gnu
```

In paired GCE A/B runs on `x86_64`, PGO increased capacity by `1.3%` to `7.2%` across 12 of 13 targets. It also reduced `p99` latency by up to `9.4%` and binary size by `4.4%` with zero regressions. See [Building with PGO (Linux)](/docs/intro/build-from-source/#pgo) to apply a published profile or collect one for your workload.

## Checklist before you say "make it faster"

1. **Define the target:** Pick one endpoint, one metric (`p99`, `successful_rps`, or RSS), and a measurable goal.
2. **Pin cores and check the client:** Pin disjoint cores with `taskset -c`. Exclude busy host CPUs and check client headroom.
3. **Build release with symbols:** Keep release optimizations, debug info, and frame pointers in both your binary and linked `.so` libraries.
4. **Profile counters and stacks:** Divide `perf stat` totals by completed requests (`-C` on pinned KVM cores). Then inspect `perf record` and flamegraphs.
5. **Fix only proven hotspots:** Remove syscalls, locks, and allocations shown in wide plateaus. Verify gains on an uninstrumented release build.
6. **Validate on real traffic:** Confirm gains across alternating A/B rounds above your A/A noise floor. Apply PGO last to tune compiler layout.

## Further reading

### Books

- **[Systems Performance: Enterprise and the Cloud (2nd Edition, 2020)](https://www.brendangregg.com/systems-performance-2nd-edition-book.html)** by Brendan Gregg. This classic reference covers Linux performance methodology, hardware observability, `perf`, and BPF profiling.
- **[Understanding Software Dynamics (2021)](https://www.informit.com/store/understanding-software-dynamics-9780137589838)** by Richard L. Sites. This modern book examines CPU pipelines, caches, lock contention, and tail-latency measurement.
- **[Performance Analysis and Tuning on Modern CPUs (2nd Edition, 2024)](https://github.com/dendibakh/perf-book)** by Denis Bakhvalov. This open book covers PMU counters, top-down microarchitecture analysis, branch prediction, and PGO on x86 and ARM.
- **[Algorithms for Modern Hardware](https://en.algorithmica.org/hpc/)** by Sergey Slotin. This modern online book connects CPU pipelining, cache hierarchies, branchless code, and SIMD to hardware measurements.
- **[The Rust Performance Book](https://nnethercote.github.io/perf-book/)** by Nicholas Nethercote. This actively maintained handbook covers profiling, benchmarking, allocations, build profiles, LTO, and PGO in Rust.
- **[Is Parallel Programming Hard, And, If So, What Can You Do About It?](https://www.kernel.org/pub/linux/kernel/people/paulmck/perfbook/perfbook.html)** by Paul E. McKenney. This classic open book explains multicore scaling, cache coherence, lock contention, and lock-free synchronization.

### Articles and papers

- **[What Every Programmer Should Know About Memory (2007)](https://www.akkadia.org/drepper/cpumemory.pdf)** by Ulrich Drepper. This classic paper explains CPU caches, virtual memory, TLBs, NUMA topology, and false sharing.
- **[Producing Wrong Data Without Doing Anything Obviously Wrong! (2009)](https://users.cs.northwestern.edu/~robby/courses/322-2013-spring/mytkowicz-wrong-data.pdf)** by Todd Mytkowicz et al. This classic ASPLOS paper shows how measurement bias and memory layout skew uncalibrated benchmarks.
- **[Gallery of Processor Cache Effects (2010)](https://igoro.com/archive/gallery-of-processor-cache-effects/)** by Igor Ostrovsky. These classic experiments demonstrate cache lines, associativity, hardware prefetching, and false sharing.
- **[Systems Benchmarking Crimes](https://gernot-heiser.org/benchmarking-crimes.html)** by Gernot Heiser. This concise guide lists common benchmarking flaws, unfair baselines, and invalid statistics.
- **[Flame Graphs](https://www.brendangregg.com/flamegraphs.html)** and **[Linux perf Examples](https://www.brendangregg.com/perf.html)** by Brendan Gregg. These practical references explain `perf` commands, stack sampling, and flamegraph reading.
- **[Performance Hints](https://abseil.io/fast/hints.html)** by Jeffrey Dean and Sanjay Ghemawat. This modern Abseil guide covers latency estimates, work reduction, memory layout, and disciplined profiling.
- **[The Return of the Frame Pointers (2024)](https://www.brendangregg.com/blog/2024-03-17/the-return-of-the-frame-pointers.html)** by Brendan Gregg. This recent article explains why Linux distributions restore `-fno-omit-frame-pointer` for reliable stack profiling.
- **[Profile-guided Optimization](https://doc.rust-lang.org/rustc/profile-guided-optimization.html)** in *The rustc Book*. The official compiler guide explains `-Cprofile-generate`, `llvm-profdata merge`, and `-Cprofile-use`.

Explore live results on [rapira.rs/benchmarks](https://rapira.rs/benchmarks/), inspect [`rapira-rs/benchmarks`](https://github.com/rapira-rs/benchmarks), read the [build from source](/docs/intro/build-from-source/) and [process model](/docs/process-model/) docs, or review [PR #415](https://github.com/rapira-rs/rapira/pull/415).

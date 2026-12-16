---
title: "用正确的方式「让它更快」"
date: 2026-12-08
description: "我们如何通过 CPU 绑核、启用帧指针的 release 构建、perf、火焰图、多虚拟机基准测试集群以及 PGO，在 Rapira 中定位并修复真实的性能瓶颈。"
author: Rapira Team
image: /blog/make-it-faster-the-correct-way/preview.jpg
imageDark: /blog/make-it-faster-the-correct-way/preview-dark.jpg
---

要求工程师或 AI 代理「让它更快」往往只会制造噪声。没有测量数据，你只能猜测 CPU 时间花在了哪里。你可能会添加凭空臆测的缓存、重写冷路径中的内存分配，然后在未绑核的笔记本电脑上跑一次测试就草草收场。

真正的性能优化遵循严格的闭环。首先，隔离硬件环境并复现工作负载。接着，对带有调试符号的优化构建产物进行性能剖析，读取硬件计数器和火焰图。最后，只修复剖析结果证实的问题，并对照实测噪声水平验证改动效果。

来看一个来自我们基准测试看板的真实性能回退案例。在 [PR #355](https://github.com/rapira-rs/rapira/pull/355) 中，我们为[静态文件服务](/zh/docs/static-files/)添加了符号链接边界限制。所有单元测试和端到端测试均已通过。然而合并之后，[rapira.rs/benchmarks](https://rapira.rs/benchmarks/) 在 `hello-rapira-dispatcher-static` 上标记了一道红色断崖：吞吐容量下降了 `36.15%`，从 `359,801` 跌至 `229,716 req/s`；`p99` 延迟飙升了 `31.17%`，从 `2.75 ms` 上升至 `3.61 ms`。与此同时，未启用静态文件中间件的 `hello-rapira-dispatcher` 波动仅为 `+0.81%`，仍处于 `2.5%` 的噪声阈值之内。

{{< static-regression-chart title="hello-rapira-dispatcher-static 吞吐容量对比 2aa0751" y_axis="容量变化 (%)" noise_label="A/A 噪声带 (+-2.5%)" reg_title="PR #355 (-36.15%)" reg_sub="未命中时调用 canonicalize()" fix_title="PR #415 (+22.44%)" fix_sub="元数据探测 + 根目录缓存" >}}

测试看板已经将问题范围缩小到单个中间件在缓存未命中时的路径。两个 `hello` 测试目标都请求 `GET /?name=you`，并运行同一份 PHP 脚本。两者唯一的区别在于是否启用 `[http.static]` 中间件。下面是将这次 `-36.15%` 的性能回退扭转为超出基线 `+22.44%` 性能提升的完整工程流程。

## 将进程绑定到互不重叠的 CPU 核心

未绑定核心的单机基准测试常常得出违背常理的数据。当服务端与压测端共享 CPU 核心时，线程会相互争抢算力并在不同的 L3 缓存复合体（CCD）之间迁移。每一次跨 CCD 迁移都会使本地缓存行失效，进而带来极大的调度抖动。

我们在基于 AMD Ryzen 9 9950X3D 的 32 vCPU KVM 虚拟机上对 OpenTelemetry 宿主 span 做基准测试时，就遇到过一个教科书级的反例。我们测试了一个 4 worker 的 HTTP dispatcher（`wrk -t4 -c64`，预热 5 秒，运行 10 秒），涵盖三种模式：禁用追踪、`always_off` 和 `always_on`。在未绑核的情况下，记录并导出 `56.5 MB` 的 span 数据竟然看起来比完全禁用追踪还要快 `12%` 到 `14%`。即使把测试顺序从 `always_on` 倒过来测到 `disabled`，这种颠倒的大小关系依然存在。

| 模式 | 未绑核正序 (`a -> b -> c`) | 未绑核倒序 (`c -> b -> a`) | 绑核 (`0-7` 对比 `19,20,25-30`) | 绑核变化 | 绑核 `p99` |
| --- | ---: | ---: | ---: | ---: | --- |
| 禁用 OTel (`a`) | 382,276 req/s | 390,340 req/s | 575,417 req/s | 0.00% | 484 / 460 us |
| `always_off` (`b`) | 406,691 req/s | 412,344 req/s | 560,268 req/s | -2.63% | 699 / 671 us |
| `always_on` (`c`) | 437,198 req/s | 431,951 req/s | 516,811 req/s | -10.18% | 1.01 / 1.11 ms |

KVM 虚拟机向客户机隐藏了物理 Ryzen 9 9950X3D 的双 CCD L3 缓存拓扑。跨 vCPU 迁移使基线吞吐量暴跌约 `32%`，彻底掩盖了追踪在单次请求上的真实开销。将 `rapira` 和本地 OTLP collector 绑定到 vCPU `0-7`，同时将 `wrk` 绑定到互不重叠的空闲 vCPU `19,20,25-30`，一举解决了这两个问题。基线吞吐量跃升至 `575,417 req/s`，真实的开销排序得以恢复，且轮次之间的波动控制在 `1%` 以内。

在单台主机上进行本地基准测试时，请遵循以下四条规则：

- **先检查宿主机负载**：查看 `/proc/stat` 或 `mpstat -P ALL`，排除正被其他进程占用的嘈杂核心。
- **隔离服务端与客户端核心**：使用 `taskset -c` 将服务端和压测客户端绑定到互不重叠的 CPU 核心上。
- **确认客户端余量充足**：确保压测工具自身未达到 CPU 饱和。例如 `ghz` 和 `k6` 在每次 gRPC 调用中消耗的 CPU 大约是 Rapira 的 4 倍。
- **交替运行顺序并做 A/A 校验**：在同一环境下按 `A -> B -> B -> A` 成对运行测试。先用 `A` 对比 `A`，测出当前环境的噪声基准线。

绑核就位后，我们在本地复现了 PR #355 的性能回退（`workers = 2`，PHP `8.6.1-dev` ZTS）。我们将 `rapira` 绑定到核心 `0-7`，并在核心 `8-15` 上运行 `wrk -t8 -c256 -d10s --latency`：

```bash
taskset -c 0-7 ./rapira serve static.toml &
taskset -c 8-15 wrk -t8 -c256 -d10s --latency 'http://127.0.0.1:8080/?name=you'
```

在 `GET /?name=you` 上，吞吐量从 `578,608 req/s`（`#354`）下降至 `316,165 req/s`（`#355`，`-45.4%`）。在 `GET /nonexistent?name=you` 上，吞吐量从 `456,339 req/s` 下降至 `297,125 req/s`（`-34.9%`）。对 `/expect.txt` 的缓存文件命中依然很快（`799,307` 对比 `810,359 req/s`），而禁用 `[http.static]` 时则几乎没有变化（`734,686` 对比 `734,296 req/s`）。

## 编译带有符号与帧指针的 Release 二进制文件

切勿基于未开启优化的 `-O0` debug 构建进行性能调优。Debug 构建会省略函数内联、保留未优化的迭代器状态机，并插入整数溢出检查。Debug 二进制文件中的热点往往在 release 模式下完全消失，而真正的瓶颈却被掩盖。

相反，请直接使用完全一致的 release 配置，并开启 DWARF 调试信息与帧指针。对于 Rapira（`Cargo.toml` 中配置了 `lto = "thin"`、`codegen-units = 1`），运行以下命令：

```bash
CARGO_PROFILE_RELEASE_DEBUG=true \
RUSTFLAGS="--cfg tokio_unstable -C force-frame-pointers=yes" \
cargo build --release --bin rapira
```

> [!NOTE]
> **为什么 `RUSTFLAGS` 中包含 `--cfg tokio_unstable`**
>
> `--cfg tokio_unstable` 并不是性能剖析标志或测试标志。它是 Rapira 在本地构建、CI 以及正式发布二进制文件中的标准编译参数。Rapira 在 `Cargo.toml` 中启用了 Tokio 的 `io-uring` 特性，以便当 Linux 内核允许时，`tokio::fs` 的文件读取可以使用 `io_uring`。Tokio 要求开启 `io-uring` 时必须传入 `--cfg tokio_unstable`，因此设置自定义 `RUSTFLAGS` 时请保留该参数。此处仅 `CARGO_PROFILE_RELEASE_DEBUG=true` 和 `-C force-frame-pointers=yes` 属于性能剖析专用标志。标准构建参数请参阅[从源码构建](/zh/docs/intro/build-from-source/)。

同样的规则适用于进程在运行期链接或加载的所有原生共享库（`.so`）。如果任何一个 `.so` 库缺少调试符号或帧指针，一旦执行流进入该库，调用栈就会在未知帧处中断。原生 `.so` 依赖需要开启 `-O2 -g -fno-omit-frame-pointer`，或者在默认保留帧指针的发行版上安装匹配的 `debuginfod` 调试符号。在 `x86_64` 平台上，可以通过反汇编函数序言检查是否存在 `push %rbp; mov %rsp,%rbp`，从而确认任意 `.so` 是否保留了帧指针。

在 Rapira 中，`libphp.so` 就是这项规则的具体体现，因此我们会检查 `execute_ex` 来确保 PHP worker 调用栈完整。通过 `rapira-rs/benchmarks` 进行性能剖析时，传入 `FRAME_POINTERS=1` 即可为服务端构建自动添加 `-C force-frame-pointers=yes`。

帧指针解决了我们在 thin-LTO Rust 二进制文件上遇到的两个常见剖析陷阱：

- **在 thin LTO 下避免使用 `--call-graph=dwarf`**：在 `lto = "thin"` 且 `codegen-units = 1` 时，DWARF 栈展开会在第一个 Rust 帧处中断；而使用帧指针展开（`--call-graph=fp`）能清晰解析 `99.9%` 的调用栈。
- **配合 `perf script` 使用 `--no-inline`**：在开启 LTO 的二进制文件上启用合成内联展开会插入误导性的 `drop` 和引用计数调用链。

使用帧指针构建定位热点，然后在普通的 release 构建上确认最终的吞吐量变化。

## 使用 perf 检查硬件计数器与 CPU 剖析

在查看调用树之前，先运行 `perf stat`。硬件计数器能告诉你性能下降究竟源自额外的指令数、缓存未命中、分支预测失败，还是调度器上下文切换。

> [!WARNING]
> **KVM 虚拟机用户注意：防范按 PID 监控 `perf -p` 引发的虚拟机监控器陷入**
>
> 在 KVM 虚拟机内，执行 `perf stat -p <pid>` 会在每次 `futex` 和 `epoll` 切换时触发 `amd_pmu_v2_enable_all`（`native_write_msr`）虚拟机监控器陷入（hypervisor trap）。在我们的 OpenTelemetry 测试中，按 PID 监控使吞吐量骤降约 `64%`（所有模式都被压平在 `~206k req/s`）。当服务端绑定在核心 `0-7` 上时，请改用 `-C 0-7` 按核心监控，而不要使用 `-p <pid>`。按核心监控消除了这种陷入开销，使吞吐量恢复至 `551.6k req/s`，计数器采样率保持 `100.0%`，且零样本丢失。

在稳态负载期间，针对绑定给服务端的 CPU 核心运行 `perf stat` 和 `perf record`：

```bash
# 1. 测量绑定给服务端的核心 0-7 上的硬件计数器
perf stat -C 0-7 -e cycles,instructions,cache-references,cache-misses,branches,branch-misses,context-switches -- sleep 8

# 2. 使用帧指针采样 CPU 调用栈
perf record -C 0-7 -F 499 --call-graph=fp -o pr355.perf.data -- sleep 8

# 3. 打印排名靠前的包含式调用树并对比两次采样结果
perf report -i pr355.perf.data --stdio --no-inline --percent-limit 1
perf diff pre-static.perf.data pr355.perf.data
```

以下是提交 `eed58801` 前后，`perf stat` 在 `GET /?name=you` 和 `GET /nonexistent?name=you` 上的输出对比：

| 构建 | 端点 | Req/s | Cycles/req | Insns/req | IPC | Branches/req | Cache miss % |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `pre-static` (`13855cc0`) | `/?name=you` | 426,085 | 63,152 | 44,270 | 0.70 | 8,715 | 6.45% |
| `eed58801` | `/?name=you` | 260,093 | 124,394 (+97%) | 121,934 (+175%) | 0.98 | 24,758 (+184%) | 2.84% |
| `pre-static` (`13855cc0`) | `/nonexistent?name=you` | 338,918 | 80,564 | 58,828 | 0.73 | 11,711 | 6.43% |
| `eed58801` | `/nonexistent?name=you` | 244,530 | 126,670 (+57%) | 123,331 (+110%) | 0.97 | 24,850 (+112%) | 2.81% |

请注意这里的计数器陷阱。每周期指令数（IPC）从 `0.70` 升至 `0.98`，缓存未命中率也下降了一半。这是因为 CPU 在每次请求中多执行了一个三倍长度、紧凑且缓存友好的系统调用循环。务必将周期数和指令数除以已完成的请求数，切勿轻信原始 IPC 或缓存未命中率。

接下来，`perf report --stdio` 揭示了单次请求的 CPU 周期翻倍的原因。`StaticFiles::on_request` 的耗时占比从 `13.32%` 跃升至总采样数的 `44.86%`（`eed58801` 共计 `32,603` 次采样）。几乎全部增量都集中在同一条调用链上：`CachingBackend::resolve_allowed`（`38.13%`）、`std::sys::fs::unix::canonicalize`（`36.19%`）、`libc::__readlink`（`34.19%`）以及内核函数 `__x64_sys_readlink`（`24.17%`）。

对单次请求运行 `strace` 解释了具体的系统调用次数。在 Linux 上，glibc 的 `realpath()` 会为从 `/` 到末端路径的每一级目录组件都执行一次 `readlink()` 系统调用。在 `eed58801` 之前，`GET /?name=you` 仅对静态根目录执行一次 `statx` 系统调用。提交 `eed58801` 在检查路径是否存在或是否为目录之前，就对目标路径和 `self.root` 同时调用了 `std::fs::canonicalize()`。这使得本地请求从 1 次 `statx` 变成了 `18` 次 `readlink` 外加 `1` 次 `statx`（路径更短的 CI 环境中为 10 次 `readlink`）。而在 `/nonexistent?name=you` 上，`tower-http` 的 `ServeDir` 在 `is_dir()` 阶段吞掉了 `NotFound` 错误并继续调用 `open()`，导致每次未命中产生 `20` 次 `readlink` 系统调用。

## 分析火焰图

`perf report` 的文本表格列出了最耗时的调用方，而火焰图则在一屏之内展示完整的 CPU 时间分配。你可以使用 Brendan Gregg 的 `FlameGraph` 工具将 `perf script --no-inline` 的输出转换为 SVG 火焰图，或者将折叠后的调用栈加载到 `go tool pprof` 中：

```bash
# 单次采样火焰图
perf script -i pr355.perf.data --no-inline | stackcollapse-perf.pl | flamegraph.pl --minwidth 0.5 > pr355.svg

# 差分火焰图（红色 = 回退，蓝色 = 优化）
difffolded.pl pre-static.folded pr355.folded | flamegraph.pl > diff.svg
```

{{< flamegraph-diagram title="PR #355 火焰图: GET /?name=you (32,603 次采样, 核心 0-7)" y_axis="调用栈深度" x_axis="占 CPU 总采样的比例 (非挂钟时间)" all_label="全部 (32,603 次采样, 核心 0-7)" io_label="rapira-io-* (HTTP I/O 分片, ~78%)" php_label="rapira-http-* (~22%)" tcp_label="hyper / tokio / 内核 TCP (~33%)" plateau_title="顶部宽平台 = 叶子热点" plateau_sub="每次未命中 18 次 readlink() 系统调用" side_title="次要未命中开销" side_sub="statx (2.5%) + RwLock::write (1.2%)" >}}

阅读火焰图有四条规则：

- **宽度代表 CPU 占比，而非时间顺序**：X 轴按字母顺序排列同级栈帧，并根据采样数量缩放宽度。方框越宽，消耗的 CPU 越多。
- **高度代表调用栈深度**：底部的方框是线程起点（例如 Rapira 中的 `rapira-io-*` 和 `rapira-http-*`），向上逐层延伸至实际执行的叶子代码。
- **寻找顶部宽平台**：像 `__x64_sys_readlink` 这样位于顶部的宽横条在直接消耗 CPU。向下追踪即可查明调用方为何执行它。
- **区分线程组并对比差分图**：将 I/O 线程与 worker 线程分开查看（在 Rapira 中即 `rapira-io-*` 分片与 `rapira-http-*` PHP worker）。差分火焰图会用红色标出性能回退，用蓝色标出性能提升。

通读 `StaticFiles::on_request` 的完整宽度后，还暴露出三个靠猜测永远无法发现的次要未命中开销：

- **无条件获取写锁**：即使键不存在，`CachingBackend` 也在每次缓存未命中时获取 `RwLock<Store>::write()`，消耗了 `1.16%` 到 `1.64%` 的 CPU。
- **未命中检查前的堆分配**：`CachingBackend::open()` 在检查磁盘之前就分配了 `Box::pin(self.clone().fill(path))` 并克隆了三个 `Arc` 句柄。
- **冗余的目录探测**：尽管 `append_index_html_on_directories(false)` 从不提供目录索引，`StaticFiles::eligible()` 仍将 `/` 和以斜杠结尾的 URL 转发给了 `ServeDir`。

## 只修复剖析结果证实的问题

在 [PR #415](https://github.com/rapira-rs/rapira/pull/415) 中，我们在保留严格符号链接边界检查的前提下，仅针对剖析结果指出的这四个瓶颈进行了修复：

- **在 `canonicalize()` 之前探测元数据**：在调用 `resolve_allowed()` 之前先调用 `std::fs::metadata()`，使不存在的路径和目录直接跳过 `canonicalize()`。普通文件仍然会执行符号链接边界检查。
- **未命中时跳过写锁和 `Box::pin`**：不存在的条目在读锁保护下直接通过 `CachingOpenFuture::Ready` 返回。缓存未命中再也不会获取 `RwLock::write()` 或在堆上装箱 future。
- **快速拒绝以斜杠结尾的 URL**：`StaticFiles::eligible()` 在触及 `ServeDir` 之前直接拒绝以 `/` 结尾的路径。
- **按 inode 标识缓存规范化根目录**：`Store` 以 `(dev, ino)` 为键缓存 `canon_root`，TTL 为 1 秒，并在发生符号链接切换时立即刷新。

本地绑核测试（2 个 worker）和完整的 CI 基准测试集群均验证了这项修复：

| 环境与用例 | 修复前 (`PR #355`) | 修复后 (`PR #415`) | 对比 #355 之前基线 |
| --- | ---: | ---: | ---: |
| 本地绑核 `GET /?name=you` | 316,165 req/s | 720,869 req/s | +24.6% (对比 578,608) |
| 本地绑核 `GET /nonexistent?name=you` | 297,125 req/s | 558,834 req/s | +22.5% (对比 456,339) |
| CI `hello-rapira-dispatcher-static` 容量 | 229,716 req/s | 451,472 req/s | +22.44% (对比 2aa0751) |
| CI `hello-rapira-dispatcher-static` p99 | 3,611 us | 2,795 us | -1.81% (对比 2aa0751) |

这使得 [rapira.rs/benchmarks](https://rapira.rs/benchmarks/) 上 `-36.15%` 的红色回退变成了 `+22.44%` 的绿色提升，同时 `web-rapira-dispatcher` 也回到了噪声区间内（`-0.66%`）。

## 为什么我们使用两台压测机和一台 Rapira 服务器

在开发阶段，单机 `taskset` 测试可以快速定位性能回退。然而，共享的本机回环网络栈终究与真实的多主机 TCP 流量存在差异。在 [`rapira-rs/benchmarks`](https://github.com/rapira-rs/benchmarks) 中，我们每晚在专用的 Google Compute Engine 硬件上自动运行 A/B 基准测试。

{{< bench-rig-diagram title="GCE COLLOCATED 压测集群 (europe-west4, gVNIC, 关闭 SMT)" loader1_title="loader-1" loader2_title="loader-2" loader_spec="c3d-highcpu-8 (4 核)" loader_tools="wrk2 / h2load" traffic_label="HTTP / gRPC" server_title="server (服务端)" server_spec="c3d-highcpu-16 (8 核)" ab_label="base 对比 new (3 轮)" pgo_label="PGO (-Cprofile-generate)" db_title="db (可选)" db_spec="c3d-highcpu-8 (4 核)" rate_stage="rate (~50% CPU) -> p99, RSS, PSS" cap_stage="cap (饱和) -> successful_rps" >}}

一套标准集群会在 `europe-west4` 区域置备三台同节点放置的虚拟机（针对数据库测试目标还会额外选配第四台 `c3d-highcpu-8` PostgreSQL 18.6 虚拟机）：

- **一台 Rapira 服务端（`c3d-highcpu-16`）**：8 个物理 AMD EPYC Genoa 核心，禁用超线程（`threads_per_core = 1`）。
- **两台独立的压测机（`2x c3d-highcpu-8`）**：每台配备 4 个物理核心（禁用 SMT），分别运行 `wrk2`（HTTP/1.1）和 `h2load`（gRPC）。
- **固定环境配置**：所有虚拟机统一使用 `gVNIC`、固定版本的 Fedora Cloud 44 镜像、`chrony` 时钟同步，以及 GCE `max_run_duration` 自动销毁机制（每次 85 分钟的 CI 运行成本约 `$2.13`）。

为什么将流量拆分到两台专用的压测虚拟机，而不是只用一台压测机或全跑在同一台机器上？首先，在极快的 `hello` 工作负载下，单台压测虚拟机的 CPU 利用率在 ~92% 时就已饱和。早期的单压测机运行曾导致过载线程上的 `wrk2` 校准间隔延迟，从而在 Rapira 代码未做任何改动的情况下造成了 `+11%` 到 `+13%` 的虚假 `p99` 飙升。增加第二台压测虚拟机使单台压测机的 CPU 负载减半，确保压测端永远不会成为瓶颈。

其次，即使属于同一机型系列，云端虚拟机在不同次启动之间的性能差异仍可达 `10%`（`grpc-rapira` 容量波动 `10.19%`，HTTP `p99` 波动 `15.36%`）。我们的测试驱动通过四项保障措施消除这种漂移：

- **成对交替轮次**：每次运行都会在同一批虚拟机上连续交替执行三轮 `base` 与 `new` 对比测试（`base/new`、`new/base`、`base/new`）。
- **分离 `rate` 与 `cap` 阶段**：`rate` 阶段将恒定负载维持在服务端 ~50% CPU 附近，用于测量 `p99`、`RSS` 和 `PSS`；`cap` 阶段则用更少的 worker 压至饱和状态，用于测量 `successful_rps`。
- **标定过的 A/A 噪声阈值**：我们通过同一二进制文件的自我对比来确定噪声阈值（容量 `2.5%`、HTTP `p99` `3.0%`、RSS `2.0%`、gRPC `p99` `19.5%`）。只有当三轮结果的正负号完全一致且均超过噪声阈值时，数据点才会标记为绿色或红色。
- **严格作废与倾斜重试**：任何网卡丢包、传输错误、探针失败或服务端 `WARN`/`ERROR` 日志都会使该次测试单元格作废。若 `wrk2` 压测端校准发生倾斜，则会触发一次重试。

你也可以在本地拉起同一套集群，或者带 `FRAME_POINTERS=1` 同步尚未提交的本地代码到 GCE 上运行 `perf`：

```bash
make up RIG_NAME=dev-bench REF=main BASE=$(python3 -m rig base --suite ci) FRAME_POINTERS=1
make bench
make down
```

## 基于真实流量的配置文件引导优化 (PGO)

一旦消除了多余的系统调用和锁竞争，配置文件引导优化（PGO）便能进一步榨干 LLVM 的编译优化潜力。PGO 将运行期的分支概率和调用频次反馈给 `rustc`，使 LLVM 能够紧凑排布热路径并将冷代码移出主路径。

在 GCE 集群上完成 `make bench` 后，`make pgo` 会跨完整的 CI 工作负载采集并合并 PGO 配置文件（`box/pgo.sh` 和 `rig/pgo.py`）。它会构建一个带插桩的 `rapira` 二进制文件，并通过两台压测机运行所有 `rate` 测试目标：

```bash
RUSTFLAGS="--cfg tokio_unstable -Cprofile-generate=/opt/bench/pgo/data -Cllvm-args=-runtime-counter-relocation -Cllvm-args=-disable-vp" \
cargo build --release --locked --bin rapira --target x86_64-unknown-linux-gnu
```

请注意该构建命令中两个不太起眼的参数。通过 `_exit` 退出的进程会跳过正常的退出处理函数，导致所有 `.profraw` 计数器数据悄无声息地丢失。设置 `LLVM_PROFILE_FILE="/opt/bench/pgo/data/rapira-%p%c.profraw"` 会启用 LLVM 连续写入模式（`%c`），将计数器直接 mmap 映射到磁盘。在 Linux 上，连续模式需要同时传入 `-Cllvm-args=-runtime-counter-relocation` 和 `-Cllvm-args=-disable-vp`（禁用值剖析）。

在所有测试目标以零传输错误完成后，`box/pgo.sh` 会使用对应工具链的 `llvm-profdata` 合并 `.profraw` 文件：

```bash
llvm-profdata merge -o merged.profdata data/*.profraw
llvm-profdata show --counts --function=check_request merged.profdata
llvm-profdata show --counts --function=status_in_trailers merged.profdata
```

这两条 `llvm-profdata show` 检查用于确认热门 HTTP 函数（`check_request`）和 gRPC 函数（`status_in_trailers`）内部存在非零基本块计数，从而在产生空配置文件时立即失败。CI 会在 GCE 上采集原生 `x86_64` 配置文件，并在 Linux ARM64 runner 上采集原生 `aarch64` 配置文件。它会将不可变的 `pgo-<sha7>-<digest8>-linux-<arch>.tar.gz` 归档文件和 `pgo-index.json` 发布到 [`rapira-rs/benchmarks` 中的 `pgo` 发布版本](https://github.com/rapira-rs/benchmarks/releases/tag/pgo)。发布工作流会校验匹配的 `rustc` 和 LLVM 版本，并将该配置文件应用于 Linux 二进制文件、静态二进制文件和 Docker 镜像。要在本地应用匹配的 Linux 配置文件，请传入 `-Cprofile-use`、`-Cllvm-args=-disable-vp` 和 `--target`：

```bash
RUSTFLAGS="--cfg tokio_unstable -Cprofile-use=/abs/path/merged.profdata -Cllvm-args=-disable-vp" \
cargo build --release --locked --bin rapira --target x86_64-unknown-linux-gnu
```

在 `x86_64` 上成对执行的 GCE A/B 测试中，PGO 使 13 个测试目标中的 12 个容量提升了 `1.3%` 到 `7.2%`。它还将 `p99` 延迟降低了最高 `9.4%`，二进制文件体积减小了 `4.4%`，且零性能回退。请参阅[使用 PGO 构建（Linux）](/zh/docs/intro/build-from-source/#pgo)，了解如何应用已发布的配置文件或为你的工作负载采集配置文件。

## 在说出「让它更快」之前的检查清单

1. **明确目标**：选定一个端点、一个指标（`p99`、`successful_rps` 或 RSS），以及可衡量的优化目标。
2. **绑核并检查压测端**：使用 `taskset -c` 将服务端与客户端绑定到互不重叠的核心。排除繁忙的宿主机 CPU 并确认客户端余量充足。
3. **构建带调试符号的 release 版本**：在主二进制文件及所链接的 `.so` 库中同时保留 release 优化、调试信息和帧指针。
4. **剖析计数器与调用栈**：将 `perf stat` 总数除以已完成请求数（在绑核 KVM 虚拟机上使用 `-C`）。随后检查 `perf record` 和火焰图。
5. **只修复经证实的热点**：移除宽平台所揭示的多余系统调用、锁竞争和堆分配。在未插桩的普通 release 构建上验证收益。
6. **在真实流量上验证**：在多轮交替的 A/B 测试中确认收益超过 A/A 噪声阈值。最后应用 PGO 微调编译器代码布局。

## 延伸阅读

### 书籍

- **[Systems Performance: Enterprise and the Cloud (2nd Edition, 2020)](https://www.brendangregg.com/systems-performance-2nd-edition-book.html)**，Brendan Gregg 著。这本经典参考书全面涵盖 Linux 性能分析方法论、硬件可观测性、`perf` 以及 BPF 性能剖析。
- **[Understanding Software Dynamics (2021)](https://www.informit.com/store/understanding-software-dynamics-9780137589838)**，Richard L. Sites 著。这本现代著作深入探讨了 CPU 流水线、缓存、锁竞争与尾延迟测量。
- **[Performance Analysis and Tuning on Modern CPUs (2nd Edition, 2024)](https://github.com/dendibakh/perf-book)**，Denis Bakhvalov 著。这本开源图书涵盖了 x86 与 ARM 架构下的 PMU 计数器、自顶向下微架构分析、分支预测及 PGO。
- **[Algorithms for Modern Hardware](https://en.algorithmica.org/hpc/)**，Sergey Slotin 著。这本现代在线图书将 CPU 流水线、缓存层级、无分支代码以及 SIMD 与硬件测量紧密结合。
- **[The Rust Performance Book](https://nnethercote.github.io/perf-book/)**，Nicholas Nethercote 著。这本持续维护的手册涵盖了 Rust 中的性能剖析、基准测试、内存分配、构建配置、LTO 与 PGO。
- **[Is Parallel Programming Hard, And, If So, What Can You Do About It?](https://www.kernel.org/pub/linux/kernel/people/paulmck/perfbook/perfbook.html)**，Paul E. McKenney 著。这本经典开源著作系统讲解了多核扩展性、缓存一致性、锁竞争与无锁同步。

### 文章与论文

- **[What Every Programmer Should Know About Memory (2007)](https://www.akkadia.org/drepper/cpumemory.pdf)**，Ulrich Drepper 著。这篇经典论文阐释了 CPU 缓存、虚拟内存、TLB、NUMA 拓扑以及伪共享。
- **[Producing Wrong Data Without Doing Anything Obviously Wrong! (2009)](https://users.cs.northwestern.edu/~robby/courses/322-2013-spring/mytkowicz-wrong-data.pdf)**，Todd Mytkowicz 等著。这篇经典 ASPLOS 论文揭示了测量偏差和内存布局如何扭曲未标定的基准测试结果。
- **[Gallery of Processor Cache Effects (2010)](https://igoro.com/archive/gallery-of-processor-cache-effects/)**，Igor Ostrovsky 著。这组经典实验直观展示了缓存行、组相联度、硬件预取和伪共享的影响。
- **[Systems Benchmarking Crimes](https://gernot-heiser.org/benchmarking-crimes.html)**，Gernot Heiser 著。这篇简明指南列举了常见的基准测试错误、不公平基线以及无效的统计方法。
- **[Flame Graphs](https://www.brendangregg.com/flamegraphs.html)** 与 **[Linux perf Examples](https://www.brendangregg.com/perf.html)**，Brendan Gregg 著。这两份实用参考资料讲解了 `perf` 命令、调用栈采样及火焰图阅读方法。
- **[Performance Hints](https://abseil.io/fast/hints.html)**，Jeffrey Dean 与 Sanjay Ghemawat 著。这份现代 Abseil 指南涵盖延迟估算、减少无效计算、内存布局以及严谨的性能剖析。
- **[The Return of the Frame Pointers (2024)](https://www.brendangregg.com/blog/2024-03-17/the-return-of-frame-pointers.html)**，Brendan Gregg 著。这篇近期文章解释了为何各 Linux 发行版重新默认启用 `-fno-omit-frame-pointer` 以保障可靠的函数栈剖析。
- **[Profile-guided Optimization](https://doc.rust-lang.org/rustc/profile-guided-optimization.html)**，出自 *The rustc Book*。这篇官方编译器指南详细说明了 `-Cprofile-generate`、`llvm-profdata merge` 与 `-Cprofile-use`。

在 [rapira.rs/benchmarks](https://rapira.rs/benchmarks/) 查看实时测试结果，浏览 [`rapira-rs/benchmarks`](https://github.com/rapira-rs/benchmarks) 仓库，阅读[从源码构建](/zh/docs/intro/build-from-source/)与[进程模型](/zh/docs/process-model/)文档，或直接审阅 [PR #415](https://github.com/rapira-rs/rapira/pull/415)。

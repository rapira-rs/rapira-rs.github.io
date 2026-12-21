---
title: 静态文件
description: "在请求到达 PHP 之前提供文件服务，包括 [http.static] 键、中间件规则与共享内存文件缓存。"
---

静态文件中间件会在 PHP 运行前直接从目录中提供匹配的 `GET` 和 `HEAD` 文件。其他所有请求保持不变传递给 PHP。

## 启用中间件

将 `"static"` 添加到 `http.middleware` 并定义 `[http.static]`：

```toml
[http]
middleware = ["static"]

[http.static]
root = "public"     # 必填。相对路径以本文件所在目录为基准。
forbid = [".php"]   # 可选。替换默认列表。
```

`middleware` 按从外到内的顺序执行（内置中间件为 `"static"` 和 `"compress"`）。`root` 没有默认值，相对路径以 `rapira.toml` 所在目录为基准解析。`forbid` 默认为 `[".php"]`，显式指定列表会替换默认值（例如 `forbid = [".php", ".env"]`）。

> [!CAUTION]
> 设置 `forbid = []` 会允许提供 `root` 下的所有文件，包括 PHP 源文件。切勿在公开的 Web 根目录上设置 `forbid = []`。

`forbid` 的每一项都必须以 `.` 开头、至少包含两个字符且不含 `/` 或空白字符。无效条目会导致启动失败。请参阅[配置](/zh/docs/configuration)。

## 启动校验

启动时，Rapira 会校验 `root` 是否存在、是否为目录以及服务器账户是否对其拥有搜索权限（或在 VFS 模式下位于 `/app` 内）。`http.middleware` 中的 `"static"` 项要求定义 `[http.static]`，反之 `[http.static]` 也要求 `http.middleware` 中包含 `"static"`。Rapira 会拒绝重复或未知的中间件名称。

## 服务规则

该中间件仅评估 `GET` 和 `HEAD` 请求，并将所有其他方法传递给 PHP。适用以下路径规则：

- 任何以 `.` 开头的路径段都会交给 PHP，因此 `/.env`、`/.git/config` 和 `/../outside.txt` 绝不会作为静态文件提供。
- `forbid` 对百分号解码后的路径执行 ASCII 大小写不敏感匹配（`/index.php`、`/index%2Ephp` 和 `/Upper.PHP` 都会交给 PHP）。在 Windows 上，中间件在检查 `forbid` 时还会去除末尾的点和空格，并拒绝 `\`、`:` 和 `~<digit>` 路径段。
- 百分号解码后不是有效 UTF-8 的路径（例如 `/%FF.css`）交给 PHP。
- 目录 URL 交给 PHP，因为路由由 PHP 控制；中间件不会提供 `index.html`。
- 缺失的文件、权限错误和无效文件名（过长或包含 NUL）交给 PHP。
- 规范路径目标逃逸出 `root`、经过以点开头的路径段或匹配 `forbid` 后缀的符号链接会传递给 PHP。此规则同时适用于主机磁盘和 `/app` VFS。
- 其他任何读取错误直接返回 `500` 而不调用 PHP，并在 `http` 目标上记录日志。

交由下游的请求会保持不变地到达 PHP。请参阅 [HTTP 请求与响应](/zh/docs/http)。

## 响应头

静态文件响应会设置以下响应头（中间件的 `500` 响应不包含这些响应头）：

- **`Content-Type`：**根据文件扩展名推断，默认为 `application/octet-stream`。
- **`ETag` 和 `Last-Modified`：**如果缺少修改时间或超出 1970 至 9999 年范围，则省略。缓存的磁盘文件使用其字节内容的强 SHA-256 `ETag`，而 `/app` VFS 文件使用应用包摘要和 inode。未缓存的磁盘流会省略 `ETag`，且压缩会弱化强 `ETag` 值。
- **条件请求：**Rapira 会先评估 `If-Match` 或 `If-Unmodified-Since`，再评估 `If-None-Match` 或 `If-Modified-Since`。未满足 `If-Match` 或 `If-Unmodified-Since` 时返回 `412 Precondition Failed`。匹配的 `If-None-Match`（或缺失 `If-None-Match` 时的 `If-Modified-Since`）会返回带 `ETag`、`Last-Modified` 且无响应体的 `304 Not Modified`。Rapira 会忽略重复的 `If-Modified-Since` 或 `If-Unmodified-Since` 请求头。
- **字节范围：**Rapira 在未压缩的 `200` 和 `206` 响应中设置 `Accept-Ranges: bytes`。对于 `GET`，单个有效范围会返回带 `Content-Range` 的 `206 Partial Content`。单位 `bytes` 不区分大小写。位置可以带前导零。Rapira 忽略列表中的空项，并将过长的后缀范围限制为文件大小。无效字节范围、`bytes=-0` 和空文件上的范围会返回 `416 Range Not Satisfiable`，不会调用 PHP。
- **完整响应：**Rapira 忽略 `HEAD` 请求中的 `Range`，也忽略未知单位和对多个范围的请求。

Rapira 根据所选的完整响应检查 `If-Match` 和 `If-Range`。不匹配或重复的 `If-Range` 请求头会返回完整的 `200` 响应。压缩响应没有强 `ETag`。如果 Rapira 选择压缩，在 `If-Match` 中使用未压缩文件的强标签会得到 `412`。在 `If-Range` 中使用同一标签会得到完整的压缩响应（`200`）。要使用该标签续传，请发送 `Accept-Encoding: identity`。

Rapira 始终在静态文件的 `206` 响应中发送未压缩的字节。如果完整响应可能因编码而异，`206` 响应也会包含 `Vary: Accept-Encoding`。

中间件不会设置 `Cache-Control`；如有需要请在反向代理处配置。

## 文件缓存

所有 HTTP I/O 分片共享一个固定大小的内存文件缓存：

- 条目 TTL：`1` 秒。
- 单个缓存文件上限：`256` KiB（更大的文件会在每次请求时从磁盘流式读取）。
- 总缓存容量：`16` MiB。

超过 1 秒后，下一次请求会执行 `stat` 检查设备 ID、inode、修改时间、状态变更时间（`ctime`）和长度。如果全部匹配，Rapira 保留缓存字节；否则重新加载文件。已删除的文件会在 1 秒内传递给 PHP。缓存满时，先淘汰过期条目；若仍满，则跳过缓存新文件。重启 Rapira 会清空缓存；重载会保留缓存。

请将 `root` 存放在本地存储上，因为 `stat` 和 `open` 在连接的 I/O 分片线程上执行，较慢的存储会阻塞该分片上的其他连接。

在 VFS 模式下且 `http.static.root` 指向 `/app` 下时，中间件会直接从内存提供不可变的 VFS 字节。这会绕过磁盘文件缓存，因此 1 秒 TTL、256 KiB 上限、16 MiB 总容量及本地存储要求均不适用。请参阅[内存中的 `/app` VFS](/zh/docs/packing#vfs)。

<section class="faq-section">
<details class="faq-item">
<summary>为什么缓存没有检测到我修改的文件？</summary>
<div class="faq-answer">

文件修改后，Rapira 最多可在 1 秒内继续提供已缓存的文件。过期后，缓存会对比设备号、inode 号、修改时间、状态变更时间（`ctime`）和文件长度。请先写入临时文件，再将其重命名覆盖目标文件以实现原子替换。即使修改时间和文件长度保持不变，Rapira 也能检测到新的 inode 并更新 SHA-256 `ETag`。

</div>
</details>
</section>

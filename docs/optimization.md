# v0.4.1 体积与性能

测量环境：Linux x64 盒子，Node.js 22，2026-11-10。Windows 安装体积为按目录测算的估计值（本仓库的 `postinstall` 在用户机器上按 `process.platform` / `process.arch` 裁剪，不会在 Linux 上删掉 Windows 二进制后再把 `node_modules` 拷过去）。

## 体积

| 项目 | 优化前 | 优化后（本机 Linux x64 实测） | Windows x64 预计（`npm ci` 后） |
|---|---|---|---|
| `node_modules` | 692 MB（701,297,275 B） | **172 MB**（156,717,451 B） | 约 190 MB |
| `onnxruntime-node` | 566 MB（592,736,546 B） | **47 MB**（48,156,722 B） | 约 68 MB（含 DirectML.dll / dxcompiler.dll） |
| 前端 `dist` | 133 KB（132,578 B，单 JS 块 107.5 KB + CSS 24.6 KB） | 133 KB（132,891 B，Vue 69.4 KB + 应用 38.4 KB + CSS 24.6 KB） | 同左 |

`onnxruntime-node` 原 566 MB 的构成（优化前，Linux 安装）：

- Linux x64 CUDA EP（`libonnxruntime_providers_cuda.so`，安装时由 onnxruntime postinstall 下载）：271 MB
- win32（x64 + arm64，含 DirectML）：137 MB
- darwin arm64：87 MB
- linux arm64：25 MB
- TensorRT provider：1.1 MB
- 实际用到的 Linux x64 CPU：`libonnxruntime.so.1` 约 45 MB + binding

做法：

1. `scripts/prune-native.mjs` 作为 `postinstall`：只保留 **当前平台 + 当前架构** 的目录，并删除 `providers_cuda` / `providers_tensorrt` 等 GPU 库。
2. **Windows 上会保留 `bin/napi-v6/win32/<arch>` 的全部文件**（`onnxruntime.dll`、`onnxruntime_binding.node`、`DirectML.dll`、`dxcompiler.dll`），不会预删 Windows 二进制。
3. 不把 `node_modules` 打进发行 zip；用户在自己的 Windows 上跑 `npm ci`，由 postinstall 在本机裁剪。
4. 如需跳过 Linux 上 CUDA 的下载（约 270 MB，随后也会被裁掉），安装前设置环境变量 `ONNXRUNTIME_NODE_INSTALL=skip`。
5. `@gutenye/ocr-node` 仍是正式依赖（截图识别是核心功能），运行时懒加载，不在启动时初始化模型。sharp / `@img` 本来就只装当前平台，未再裁剪。`@techstark/opencv-js`（约 12 MB）被 PaddleOCR 的切行逻辑用到，不能删。
6. 前端体积本来就很小；Vite 把 Vue 拆成独立 chunk，便于浏览器缓存，总量几乎不变。

## 性能

样本：`fixtures/user-opponent-panel.png`（210×557，83 KB，5 个昵称）。

| 项目 | 优化前 | 优化后 |
|---|---|---|
| 服务启动到监听（不加载 OCR） | 207 ms | **145 ms**（`/api/veto/image` 才动态 `import` sharp / PaddleOCR） |
| OCR 引擎首次加载 | 691 ms | **400 ms**（CPU EP，`intraOpNumThreads` ≤ 4，引擎单例） |
| 首张识别（不含引擎加载） | 1429 ms | **1096 ms** |
| 同图再次识别（无缓存） | 1164 ms | **951 ms** |
| 同图再次识别（内存缓存，10 分钟） | — | **1 ms** |
| CLI `--image` 该样本 | 可读出 5 个名字 | 仍读出 5 个名字（约 1.4 s，含引擎加载） |

其它性能改动：

- 大图布局检测会把最长边缩到约 1800 px（原先 `Math.max(1, …)` 导致 4K 图从不缩小）。小图（本样本）仍最多放大 3 倍，保证识别率。
- 列裁剪不再绕道 PNG 再解码。sharp 在 `extract()` / `rotate()` 之后 `metadata().width` 仍可能是**原图**尺寸，所以 `detect()` 必须由调用方传入已校正的宽高，不能再读 metadata。
- 识别结果按内容 SHA-256 做内存缓存（最多 16 张，10 分钟）。
- 模型只加载一次；服务启动路径不再静态导入 `image-ocr.mjs`。
- HTTP 仍是单并发 OCR（`ocrBusy`）。

## 回归

- `npm test`：54 项全部通过（原先 49 项，新增 EXIF 尺寸、双列警告、Windows 路径、裁剪脚本等）。
- `npm run build` 通过。
- `fixtures/user-opponent-panel.png`：5 个名字，顺序正确，装饰昵称 Avicii 标为低置信度。
- `node scripts/veto-cli.mjs --image fixtures/user-opponent-panel.png` 可用。

---

# v0.4.2 性能与体积

测量环境：同一台 Linux x64 盒子，Node.js 24，2026-11-10。对照列是 v0.4.1 在本机的结果（见上文）。

## 前端首屏

默认打开的是选图助手（`VetoView` 同步打包）。设置页与仪表盘改为 `defineAsyncComponent` 懒加载，不占首屏。

| 项目 | v0.4.1 | v0.4.2 |
|---|---|---|
| `dist` 总量 | 133 KB（132,891 B） | 145 KB（148,743 B；CSS 略增，多了两个异步块） |
| 首屏 JS（Vue + 应用，不含懒加载块） | 107.8 KB（69.4 + 38.4） | **104.0 KB**（71.45 + 32.56） |
| 应用入口 `index-*.js` | 38.4 KB（gzip 未单列） | **32.56 KB（gzip 12.92 KB）** |
| 首屏 CSS | 24.6 KB | 28.93 KB（gzip 7.33 KB） |
| 懒加载：`SetupView` / `DashboardView` | 打进首屏 | **6.46 KB / 8.86 KB**（gzip 3.46 / 4.32），进入对应页才下载 |
| 首屏传输（HTML + CSS + 首屏 JS，gzip） | — | **约 48.8 KB**（0.33 + 7.33 + 12.92 + 28.20） |
| 截图预览 | 原图 Object URL | 最长边约 720 px 的 WebP 预览，原图只用于上传 |

其它：识别/分析请求可取消（`AbortController`）；重复点击分析有锁；`?snapshot` 演示态不再打 SSE。

## 后端 / HTTP

| 项目 | v0.4.1 | v0.4.2 |
|---|---|---|
| `GET /api/state`（演示，约 27,383 B JSON） | 无压缩 | **gzip 4,736 B**（约原体积的 17%） |
| 静态 `/assets/*` | 默认短缓存 | **`Cache-Control: public, max-age=31536000, immutable`** |
| `GET /`（`index.html`） | 默认 | **`no-cache`**，避免哈希文件名更新后仍吃到旧 HTML |
| 同图再次 `POST /api/veto/image` | 走内存缓存，响应 `no-store` | 缓存命中：**`private, max-age=60`** + `X-OCR-Cache: HIT`，服务端约 **1 ms**，端到端约 **5 ms**（首张本机 1,410 ms） |
| 并发同一张图 | 后一张可能直接 429（`ocrBusy`） | **in-flight 去重**，共用同一次识别；不同图排队（最多 2 个等待） |
| 限流 429 | 仅 JSON 错误信息 | 增加 **`Retry-After`** 与 `retryAfter` 字段 |
| 事件循环 | OCR 多趟连续跑完 | 布局检测与每列 2x/3x 之间 **`setImmediate`** 让出 |

## CLI

`node scripts/veto-cli.mjs --image fixtures/user-opponent-panel.png`：仍读出 5 个名字（用户2764643、Avicii、我的大巴好基、小火龙YEYA、完美霸霸），识别本身 **1,475 ms**（含引擎；与 0.4.1 约 1.4 s 同一量级）。报告阶段仍受查询门闩（≥1 s 间隔）约束，这是有意的。

## 回归

- `npm test`：62 项全部通过（0.4.1 为 54 项；新增队列去重/溢出/失败不泄漏、gzip、UI 工具、HTTP 缓存与 Retry-After、损坏图不杀进程等）。
- `npm run build` 通过。
- 样本图 OCR 5/5，顺序正确。
- 前后界面对比：`proof/ui-v0.4.2-desktop.png`（1280 宽）、`proof/ui-v0.4.2-mobile.png`（390 宽，2x 设备像素）。

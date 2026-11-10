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

# 更新日志

## 0.4.2 — 2026-11-10

### 界面

- 深色电竞风重排：更突出的上传/粘贴/拖拽区；昵称标签可编辑，置信度与已选/排除/需确认状态一眼可辨，并附图例。
- 地图矩阵卡片在窄屏下替代宽表；BAN / PICK 用高对比颜色与图例。
- 加载/空/错误状态、跳过链接、焦点环与 aria；预览区高度预留，减少布局抖动。
- 响应式：手机 390 与桌面 1280 的前后对比见 `proof/ui-v0.4.2-desktop.png`、`proof/ui-v0.4.2-mobile.png`。

### 性能

- 前端：选图页为默认首屏，设置/仪表盘改为异步分块；截图预览最长边约 720px 降采样。应用 JS 38.4 KB → 32.6 KB（gzip 仍约 12.9 KB），设置与仪表盘各约 6.5 / 8.9 KB 按需加载。
- 后端：同图 OCR 去重队列（满员才 429）、响应 gzip（`/api/state` 27.4 KB → 4.7 KB）、静态 `/assets/` 一年缓存、识别结果短期私有缓存、OCR 各趟之间 `setImmediate` 让出事件循环。
- 损坏图片不再让进程退出（见修复）。

### 修复

- `@fastify/static` 的 `setHeaders` 在 Fastify 5 上没有 `res.setHeader`，导致 `GET /` 返回 400。改为同时兼容 `setHeader` / `header`。
- OCR 队列 `job.finally(...)` 在任务失败时会留下未处理的 Promise 拒绝；`opencv-js` 把 `unhandledRejection` 接到 `abort()`，进程直接退出并在 stderr 倾倒数 MB 源码。现已消化该拒绝，并在引擎加载后卸掉这些钩子。损坏图的 415 之后服务仍可响应。
- 粘贴非图片、在输入框内粘贴、重复提交、取消请求、429 / 熔断的提示与 `Retry-After`。
- 限流响应带 `Retry-After` 与 `retryAfter` 字段，前端可读出“N 秒后再试”。

### 测试与回归

- `npm test` 62 项全部通过；`npm run build` 通过。
- `fixtures/user-opponent-panel.png` 仍读出 5 个名字（CLI 识别约 1.5 s）。

## 0.4.1 — 2026-11-10

### 修复

- **Windows 上 CLI 可能根本不会运行**：`import.meta.url === 'file://' + argv[1]` 在 Win32 路径下恒为 false。改为 `pathToFileURL(path.resolve(argv[1]))` 比较。
- **Windows 上 CLI 缓存/JSON 写到 `/tmp/`**：改为 `os.tmpdir()` 下的 `cs2-veto-cache.json` / `cs2-veto-last.json`。
- **带 EXIF 方向的截图宽高用反**：`inspectImage` 使用校正后的尺寸；OCR 缩放不再误用 `metadata()`（sharp 在 `extract()`/`rotate()` 后仍可能返回原图宽高）。
- **超大图报错误导**：像素超限时提示“图片像素过多”，而不是“无法识别的图片格式”。
- **两列队伍同图时 silently 混在一起**：识别到 ≥2 列时给出警告，提示裁成一队或手动选择“识别为”。
- **错误处理**：`error.message` 为空时不再抛异常。
- **前端**：粘贴监听与 Object URL 在卸载时释放；设置页版本号从过期的 v0.1 改为 v0.4.1。

### 体积

- 安装后 `postinstall` 按当前平台/架构裁剪 `onnxruntime-node`，并去掉 CUDA/TensorRT。Linux x64 上 `node_modules` 从约 692 MB 降到 **172 MB**（`onnxruntime-node` 566 MB → 47 MB）。
- Windows 安装会保留 `win32-x64`（含 DirectML），预计约 190 MB。详见 `docs/optimization.md`。

### 性能

- OCR 引擎懒加载、单例、限制 CPU 线程；服务启动不再导入 sharp。
- 大图预缩放；列裁剪去掉 PNG 往返；同图 10 分钟内存缓存。
- 样本图首张识别约 1.4 s → 1.1 s，缓存命中约 1 ms；启动约 207 ms → 145 ms。

## 0.4.0 — 2026-11-10

截图识别（PaddleOCR v4 / `@gutenye/ocr-node`）进入程序：网页拖入、点击或 Ctrl+V，CLI `--image`。查到几个人就用几个人的数据。

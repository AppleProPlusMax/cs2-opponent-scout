# 更新日志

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

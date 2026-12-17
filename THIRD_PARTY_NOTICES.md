# Third-party notices / 第三方说明

「陶笛谱坊」自身源代码采用 PolyForm Noncommercial License 1.0.0（见 `LICENSE`）。下面只列出随软件分发或在构建时使用的第三方组件，以及它们的公开来源；各组件的版权归各自作者所有。

## 运行时内置

- **dolce-cli 0.9.1（悦谱 Dolce 命令行识谱器）**
  - 目录：`tools/dolce/`
  - 项目：https://github.com/lodebar2026/dolce
  - 许可证：MIT
  - 包含的 `dolce.exe`、模型、DLL、字体等文件按原样随程序分发；`tools/dolce/README.md` 为其随附说明。
  - `onnxruntime.dll` 为 Microsoft ONNX Runtime（MIT）；`Bravura*.otf` 为 Steinberg Bravura 字体（SIL Open Font License 1.1）。
- **Electron 45.7.0**
  - 项目：https://github.com/electron/electron
  - 许可证：MIT
  - Electron 自带 Chromium、Node.js、V8 等组件，各自保留原始许可证与版权声明。
- **Node.js 运行时**（Electron 内置）
  - 项目：https://github.com/nodejs/node
  - 许可证：MIT 等（见 Node.js 发行包中的 LICENSE）。

## 仅构建时使用

- **electron-builder 26.18.0**
  - 项目：https://github.com/electron-userland/electron-builder
  - 许可证：MIT
  - 仅用于把应用打成 Windows 安装版 / 便携版，不进入运行时业务逻辑。

## 字体

- **Microsoft YaHei（微软雅黑）**、**Arial** 等为生成谱面 SVG 时引用的系统字体，不由本软件再分发字体文件；实际字形由运行软件的 Windows 系统提供。
- 自定义图标由使用者在应用内绘制，保存在使用者的本地数据中；默认图标来自项目自带的 `ocarina-icon.json`。

主项目代码仅限非商业用途，商业授权请另行联系版权人；第三方组件请保留 `tools/dolce/README.md` 及本说明。

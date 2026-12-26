# 世界书速览 (VS Code Worldbook Reader)

一个极简的 **SillyTavern 世界书本地只读阅读插件**（VS Code 扩展），基于 [st-worldbook-reader](https://github.com/GalliumWang/st-worldbook-reader) 打造。

直接借助 VS Code 自带的文件资源管理器与搜索能力，**不需要维护额外世界书列表**，在文件管理器中点选本地 `.json` 世界书文件即可用清爽、连续的纯文本视图快速阅读。

## 特性

- **自动识别世界书 JSON**：在资源管理器中点开 `.json` 文件时，自动识别是否为 SillyTavern 世界书（兼容对象型/数组型 `entries` 及 V2/V3 角色卡内嵌 `character_book`），若是则自动以只读阅读视图打开；普通代码项目的 `package.json` 等 JSON 完全不受影响。
- **一键切换源码**：右上角工具栏可随时在 **「世界书速览」↔「JSON 源码」** 之间互切，切回源码后当前会话不会再被自动拉回阅读视图。
- **零编辑、整本合并阅读**：按 `displayIndex` → `uid` → `order` 排序拼接全部条目为连续文本，外部文件更新时自动热刷新。
- **同目录极速翻书**：阅读视图内支持快捷键 `Alt+↑` / `Alt+↓`（或点击顶部 `‹` / `›` 按钮）直接切换同目录下的上一本 / 下一本世界书。
- **侧边跟随预览面板**：按 `Ctrl+K W`（macOS：`Cmd+K W`）或点击编辑器右上角预览图标，可在右侧分屏打开跟随预览，切换不同世界书或编辑 JSON 时实时同步刷新。
- **轻量阅读辅助**：
  - 页内关键词查找高亮、匹配计数与 `Enter` / `Shift+Enter` 上下跳转（`Ctrl+F` 快速聚焦）
  - 切换是否显示条目分隔标题（含 `#序号 · 备注 · [关键词] · 常驻 · 已禁用`）
  - 切换是否包含已禁用条目（自动记住你的偏好）
  - 一键复制整本合并后的纯文本
  - 自动适配 VS Code 当前深色 / 浅色主题

## 安装方式

### 从 `.vsix` 安装
1. 在 VS Code 左侧打开 **扩展（Extensions）** 面板
2. 点击右上角 `...` → **从 VSIX 安装...（Install from VSIX...）**
3. 选择打包好的 `vscode-worldbook-reader-*.vsix` 即可

或使用命令行安装：
```bash
code --install-extension vscode-worldbook-reader-1.0.0.vsix
```

### 从源码构建与打包
```bash
npm install
npm run build
npm test
npm run package
```

## 快捷操作与设置

| 操作 | 方式 |
| --- | --- |
| 打开世界书阅读视图 | 资源管理器单击世界书 `.json`（自动识别），或右键 → **在世界书速览中打开** |
| 切回 JSON 源码 | 编辑器右上角 `{}` 图标 |
| 打开侧边跟随预览 | 编辑器右上角预览图标，或快捷键 `Ctrl+K W` |
| 同目录上一本 / 下一本 | `Alt+↑` / `Alt+↓`（或顶部 `‹` / `›` 按钮） |
| 页内查找与跳转 | `Ctrl+F` 聚焦查找框，`Enter` / `Shift+Enter` 上下跳转，`Esc` 清空 |

可在 VS Code 设置中搜索 `worldbookReader` 调整以下选项：
- `worldbookReader.autoOpen`：是否自动识别并切换世界书 JSON（默认 `true`）
- `worldbookReader.defaultShowHeaders`：默认是否显示条目分隔标题（默认 `true`）
- `worldbookReader.defaultIncludeDisabled`：默认是否包含已禁用条目（默认 `true`）
- `worldbookReader.fontSize`：阅读区正文字号（px）；设为 `0`（默认）时自动跟随 VS Code 的 `editor.fontSize` 设置

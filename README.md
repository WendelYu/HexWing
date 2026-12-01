<p align="center">
  <img src="web/public/logo.png" alt="HexWing Logo" width="128" />
</p>

# HexWing · 海克斯僚机

海克斯大乱斗（ARAM: Mayhem）手机副屏助手：在电脑本地自动识别《英雄联盟》选人 / 对局英雄，通过局域网 WebSocket 毫秒级同步到手机浏览器，支持多大数据网站自由切换与自定义，并支持桌面端**应用内在线自动更新**。**全程只读客户端原生本地接口，不注入内存、不修改游戏文件。**

## 核心功能

- **自动识别当前英雄（零切屏）**：
  - **选人阶段（LCU API）**：实时同步当前已选/预选英雄，以及**大乱斗备选池（Bench）**里的所有候选英雄。
  - **对局阶段（Live Client Data API `127.0.0.1:2999`）**：进游戏后自动获取当前英雄及敌我阵容。
- **零掉帧极致省资源设计**：
  - 对局期间自动暂停后台 LCU 轮询，关闭 Chromium GPU 硬件加速，主窗口关闭即彻底销毁渲染进程仅保留极轻量后台服务，确保《英雄联盟》满帧运行。
- **零掉帧开源双通道自动识别海克斯三选一（支持刷新与自动收起）**：
  - 借鉴 `Hexsight` 与 `AramHex` 开源方案：直接通过 Win32 定位《英雄联盟》游戏窗口客户区并启用 Per-Monitor DPI 感知，仅截取三张卡片标题带并放大至 `310px` 结合三卡独立标题框双通道识别，配合全量海克斯词典 + 国服常见 OCR 错字别名 + 繁简归一化，大幅提升识别率。
  - 对局中以 `BelowNormal` 低优先级后台运行，升级到 `3 / 7 / 11 / 15` 级自动提速探测，标题带指纹未变化时直接复用缓存零开销不掉帧；也可随时点击悬浮窗「点此重识」或按 **`Alt+Q`** 手动识别。
  - 安装 Windows 安装包时自动检测并在管理员权限下静默补齐简体中文 OCR 语言包；应用内内置 **OCR 识别诊断与一键修复弹窗**（可查看最近一次识别到的原始文字与游戏窗口分辨率）。
- **左上角常驻多流派出装悬浮窗 + 无冲突自定义快捷键**：
  - 游戏左上角显示轻量穿透悬浮窗（按 **`Alt+H`** 随时显隐），直接整合 **CCHappy 多个流派玩法 + AramHex 高胜率核心出装**。点击悬浮窗上的 `◀ / ▶` 切换按钮或按下 **`Alt+E`** 即可切换不同流派玩法，并在手机端顶部置顶条毫秒级实时同步。
  - 彻底移除与游戏镜头冲突的 `F1–F12` 快捷键，所有快捷键均可在应用内自由自定义（仅允许 `Alt` / `Ctrl+Shift` 安全组合键）。
- **自由拼装画布与横竖屏手机模拟器**：
  - 手机内置 **「自由拼装画布」**，支持从 `CCHappy` 和 `AramHex` 自由提取并组合任意模块（如 `AramHex 强化胜率榜` + `CCHappy 出装与陷阱提醒`），支持拖拽排序、调整宽高比与内容缩放；支持 **「自适应 / 模拟竖屏 / 模拟横屏」** 实时预览，顶部数据源标签栏始终常驻，随时秒切不同网站。
- **手机扫码即连（无需装 App）**：
  - 打开软件后点击右上角二维码图标即可用手机扫码访问（同一 Wi-Fi）。
  - 支持**备选池按海克斯胜率排序**、点击头像快速预览其他英雄数据、以及屏幕常亮（Wake Lock）。
- **多大数据网站自由切换与自定义**：
  - 内置 `自由拼装画布`、`CCHappy` (`cchappy.top`)、`AramHex` (`aramhex.com`)、`OP.GG`、`腾讯 101 英雄榜`、`HexData`。
  - 支持 **原生分栏 / 直嵌原站（Iframe） / 极速外链（External）** 多种模式自由切换与自定义 URL 模板。
- **应用内在线更新（无需再手动本地打包）**：
  - 每次打 Git 标签（如 `v1.1.0`）推送后，GitHub Actions 自动在云端构建 Windows & macOS 安装包并发布到 GitHub Releases。
  - Windows 安装版打开软件后会自动检测新版本，支持在应用内直接**在线下载并重启安装**；macOS 端支持自动检查新版本并一键跳转下载最新 `.dmg`。
- **模拟测试模式**：
  - 不开游戏也能一键随机模拟海克斯选人 + 6 个备选池英雄，方便测试手机端与新增网站模板。

## 下载与安装

### 方式一：直接下载桌面安装包（推荐，无需安装 Node.js）

前往 [**GitHub Releases**](https://github.com/WendelYu/HexWing/releases) 下载对应系统的安装包，**双击即可安装打开**（关闭主窗口后会保留在系统托盘持续监听对局，右键托盘图标可一键复制手机链接、检查更新或彻底退出）：

- **Windows（64位）**：`HexWing-Setup-<version>-win-x64.exe`（安装包会在桌面与开始菜单创建快捷方式，支持后续应用内在线自动更新）
- **macOS（Apple Silicon M 系列）**：`HexWing-<version>-mac-arm64.dmg`（拖入 Applications 即可打开）

> **国服 WeGame & OCR 识别提示**：
> 1. 若 WeGame 以管理员权限启动，选人阶段读取 LCU 参数需要右键以管理员身份运行 HexWing；进入游戏对局后 Live Client API (`127.0.0.1:2999`) **无需管理员权限**即可自动识别英雄。
> 2. 游戏内自动识别海克斯、按 **`Alt+Q`** 手动识别、按 **`Alt+E`** 切换流派以及按 **`Alt+H`** 显隐左上角悬浮窗时（所有快捷键均可在设置中自定义且禁用 F 区防切镜头），请将游戏显示模式设为 **「无边框模式」**。如电脑缺少简体中文 OCR 语言组件，可在应用顶部扫描图标弹窗中点击 **「一键管理员安装中文 OCR 组件」**，或复制运行 `Add-WindowsCapability -Online -Name "Language.OCR~~~zh-CN~0.0.1.0"`。
> 3. **Windows 防火墙提示**：如果手机打不开电脑的局域网 IP，请在首次弹窗时允许 HexWing / Node.js 访问**专用网络**，或放行 TCP `3000` 端口。

### 方式二：源码运行与发布新版本

```bash
npm install
npm run build
npm start
```

开发联调（前后端热更新，后端 `3000`，Vite 前端 `5173`）：

```bash
npm run dev
```

以后发布新版本只需升级 `package.json` 中的 `version` 并推送 `v*` 标签，GitHub Actions 会自动编译打包并发布到 GitHub Release：

```bash
npm version patch
git push origin main --tags
```

## 自定义大数据网站

在页面右上角点击 **设置（齿轮图标）**，即可添加任何大数据网站：

- 示例 1（CCHappy）：`https://cchappy.top/heroes/{slug}`（模式：`Iframe`）
- 示例 2（AramHex）：`https://aramhex.com/data/hero/{alias}/`（模式：`Iframe`）
- 示例 3（OP.GG）：`https://op.gg/zh-cn/lol/modes/aram-mayhem/{slug}/build`（模式：`External`）
- 示例 4（101 英雄榜）：`https://101.qq.com/#/hero-detail?heroid={id}&datatype=aram`（模式：`External`）

如果某个网站把齐天大圣写成 `wukong` 而不是 `monkeyking`，可在「别名覆盖」里填写：

```text
MonkeyKing=wukong
```

## 开源数据致谢

- 英雄基础信息与头像来自 Riot Games Data Dragon。
- 备选池海克斯大乱斗胜率缓存来自开源仓库 [`czgreat/aramhex-data`](https://github.com/czgreat/aramhex-data)（CC BY-NC 4.0，仅供个人非商业学习使用）。

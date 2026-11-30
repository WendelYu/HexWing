<p align="center">
  <img src="web/public/logo.png" alt="HexWing Logo" width="128" />
</p>

# HexWing · 海克斯僚机

海克斯大乱斗（ARAM: Mayhem）手机副屏助手：在电脑本地自动识别《英雄联盟》选人 / 对局英雄，通过局域网 WebSocket 毫秒级同步到手机浏览器，支持多大数据网站自由切换与自定义，并支持桌面端**应用内在线自动更新**。**全程只读客户端原生本地接口，不注入内存、不修改游戏文件。**

## 核心功能

- **自动识别当前英雄（零切屏）**：
  - **选人阶段（LCU API）**：实时同步当前已选/预选英雄，以及**大乱斗备选池（Bench）**里的所有候选英雄。
  - **对局阶段（Live Client Data API `127.0.0.1:2999`）**：进游戏后自动获取当前英雄及敌我阵容。
- **自动识别银/金/棱彩海克斯并自动切栏**：
  - 桌面端在对局中自动采样识别三选一卡片品质（无边框窗口模式），或随时按全局快捷键 **`Alt+1`（棱彩）/ `Alt+2`（金色）/ `Alt+3`（银色）**。
  - 手机内置「极速分栏」视图融合 `CCHappy` 的梯度角标（`★ 必拿 / S / A / B / 陷 避坑`）、三栏总览与 `AramHex` 的全量国服强化、召唤师技能、核心三件套及高胜率单件出装数据。
- **内嵌网站全屏沉浸模式（CCHappy / AramHex）**：
  - 支持隐藏顶部导航以 `100%` 视口沉浸浏览内嵌页面（横屏内嵌自动开启，竖屏可一键切换），右下角悬浮胶囊随时切换数据源、预览备选池或刷新页面。
- **竖屏 & 横屏自适应布局**：
  - 手机**竖屏**采用单列大字与折叠出装抽屉；手机**横屏**自动切换为左右双栏（左侧品质切栏 + 搜索 + 核心出装，右侧多列海克斯卡片网格）并压缩顶栏，也可手动切换锁定横屏/竖屏。
- **手机扫码即连（无需装 App）**：
  - 打开软件后点击右上角二维码图标即可用手机扫码访问（同一 Wi-Fi）。
  - 支持**备选池按海克斯胜率排序**、点击头像快速预览其他英雄数据、以及屏幕常亮（Wake Lock）。
- **多大数据网站自由切换与自定义**：
  - 内置 `极速分栏`、`CCHappy` (`cchappy.top`)、`AramHex` (`aramhex.com`)、`OP.GG`、`腾讯 101 英雄榜`、`HexData`。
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

> **国服 WeGame 提示**：若 WeGame / 英雄联盟客户端以管理员权限启动，选人阶段读取 `LeagueClientUx.exe` 命令行参数可能需要右键以管理员身份运行 HexWing（或设置环境变量 `LOL_LOCKFILE_PATH` 指向游戏目录的 `LeagueClient\lockfile`）。进入游戏对局后，Live Client API (`127.0.0.1:2999`) **无需管理员权限**即可自动识别英雄。
>
> **Windows 防火墙提示**：如果手机打不开电脑的局域网 IP，请在首次弹窗时允许 HexWing / Node.js 访问**专用网络**，或放行 TCP `3000` 端口。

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

# Overnight Picker

> A 股尾盘选股 · 次日卖出提醒 · 本地模拟账户记录

[![License](https://img.shields.io/badge/license-MIT-green.svg?style=flat-square)](LICENSE)
[![Version](https://img.shields.io/badge/version-0.1.0-orange.svg?style=flat-square)](https://github.com/somewan820/overnight-picker/releases)
[![Platform](https://img.shields.io/badge/platform-macOS%20%7C%20Windows-lightgrey.svg?style=flat-square)](#下载安装)
[![Node](https://img.shields.io/badge/Node.js-20%2B-blue.svg?style=flat-square)](#快速开始)

Overnight Picker 是一款完全本地运行的 A 股桌面工具，按照“一夜持股法”（尾盘买入、次日早盘卖出）帮助你完成三件事：**每天 14:30 自动选股、次日早盘提醒怎么卖、记录每笔模拟买卖并复盘盈亏**。

数据全部保存在你自己的电脑上，无需注册账号、无需 API Key、不自动下单，也不构成投资建议。

## 界面预览

![Overnight Picker 持仓与卖出页](https://raw.githubusercontent.com/somewan820/overnight-picker/main/docs/screenshot.png)

## 功能特性

- **八步自动选股**：交易日 14:30 按一夜持股法规则筛选（涨幅 3%–5%、量比 > 1、换手 5%–10%、流通市值 50–200 亿、20 日内有涨停、均线多头、量能台阶放大、分时站上均价线），14:50 自动尾盘复核，全程有阶段进度提示。
- **次日卖出提醒**：9:15 推送卖出计划（+3% 止盈 / -2% 止损 / 高开 ≥ +2% 开盘即卖 / 10:00 前强制离场）；9:30–10:00 盘中每 30 秒对照实时行情提示“冲高到位 / 跌破均价线 / 立即止损”。
- **快捷买入**：输入 6 位代码自动带出名称与现价，按 5% 仓位自动建议股数，一键记录；支持内联校验与金额/余额预览。
- **快捷卖出**：止盈 / 现价 / 止损一键填单，实时预览预计盈亏（含手续费估算）。
- **模拟账户**：初始资金 0，从零记账，支持负现金；自动统计单笔盈亏、胜率、累计收益、最大回撤，并绘制权益曲线。
- **本地优先**：账户、交易、每日选股结果均存于本机；无账号、无云端上报。

## 系统要求

- macOS 11+（Apple 芯片或 Intel 芯片）
- Windows 10 / 11（64 位）
- 需要联网获取公开行情（无需 API Key）

## 下载安装

前往 [GitHub Releases](https://github.com/somewan820/overnight-picker/releases) 下载对应平台的安装包：

| 平台 | 文件 | 说明 |
| --- | --- | --- |
| macOS Apple 芯片（M1/M2/M3/M4） | `Overnight-Picker-0.1.0-arm64.dmg` | 双击安装 |
| macOS Intel 芯片 | `Overnight-Picker-0.1.0-x64.dmg` | 双击安装 |
| Windows 10/11 64 位 | `Overnight-Picker-0.1.0-win-x64-portable.zip` | 解压后运行 `Overnight Picker.exe` |

### 首次打开提示“无法验证开发者 / 未知发布者”

项目暂未进行代码签名，首次打开需要手动确认：

- **macOS**：右键（或按住 Ctrl 点击）App 图标 → **打开** → 再次点击**打开**；或终端执行：

  ```bash
  xattr -cr "/Applications/Overnight Picker.app"
  ```

- **Windows**：运行/解压后若出现 SmartScreen 提示，点击**更多信息** → **仍要运行**。

## 快速开始（源码运行）

环境要求：Node.js 20+、npm。

```bash
npm install     # 安装依赖
npm start       # 构建并启动
```

开发与验证：

```bash
npm run dev     # 开发模式（热更新）
npm test        # 运行单元测试
npm run smoke   # 运行冒烟测试（含真实行情接口）
```

## 使用方法

1. **今日选股**：交易日 14:30 自动执行；也可点击「立即选股」手动运行。候选卡片展示指标、筛选理由、评分与触发价，点「买入」一键记录。
2. **持仓与卖出**：记录持仓后，次日 9:15 收到卖出计划，盘中按实时提示操作，卖出时点「记录卖出」录入实际成交价。
3. **记录统计**：查看盈亏、胜率、最大回撤与权益曲线，持续复盘。
4. **设置**：可调整选股阈值、卖出纪律、费率、通知与节假日表。

本地数据存储位置：

- macOS：`~/Library/Application Support/Overnight Picker/`
- Windows：`%APPDATA%\Overnight Picker\`

## 构建安装包

```bash
npm run dist:mac:arm64   # macOS Apple 芯片（dmg + zip）
npm run dist:mac:x64     # macOS Intel（dmg + zip）
npm run dist:win         # Windows x64（nsis + zip，需 Windows 或 Intel 芯片 macOS + Wine）
```

产物输出到 `release/`。GitHub Actions 三平台自动构建配置见 [`.github/workflows/build.yml`](.github/workflows/build.yml)。

## 项目结构

```text
overnight-picker/
├── src/                 # 源码
│   ├── main.ts          # Electron 主进程：窗口、托盘、定时任务、IPC
│   ├── preload.ts       # 渲染进程安全桥
│   ├── renderer.ts      # 界面逻辑
│   ├── index.html       # 页面结构
│   ├── styles.css       # 样式
│   └── core/            # 纯逻辑模块
│       ├── market.ts    # 行情客户端（全市场/指数/日K/分时/板块）
│       ├── screener.ts  # 八步选股引擎与尾盘复核
│       ├── sell.ts      # 次日卖出状态机
│       ├── account.ts   # 模拟账户、手续费、统计、建议股数
│       └── config.ts    # 可配置参数与节假日表
├── scripts/             # 构建、图标、测试脚本
├── docs/                # 文档与截图
├── PRD.md               # 产品需求文档
├── CHANGELOG.md         # 更新日志
└── LICENSE              # MIT License
```

## 技术栈

- [Electron](https://www.electronjs.org/) + TypeScript，无运行时第三方依赖
- 行情来源：东方财富公开接口（全市场分页）+ 腾讯公开接口（指数 / 日K / 分时 / 板块）
- 接口限流时自动切换备用域名，并提示“数据可能延迟”

## 常见问题

**为什么关不掉？**
旧版本关闭按钮仅隐藏到托盘；当前版本点击关闭即真正退出。

**行情获取失败 / 数据延迟？**
免费公开接口可能限流，稍后点击「刷新」重试即可。

**当天没有候选股？**
八步规则较严格，无候选属于正常情况，建议空仓等待。

**数据会同步或上传吗？**
不会。所有数据仅保存在本机，人与人之间互不影响。

## 贡献

欢迎提交 Issue 与 Pull Request，请先阅读 [CONTRIBUTING.md](CONTRIBUTING.md)。

## License

[MIT](LICENSE)

---

> 免责声明：本项目仅为研究与学习工具，选股结果与卖出建议不构成任何投资建议；股市有风险，入市需谨慎。

# Overnight Picker（尾盘选股助手）

一款本地运行的 A 股桌面应用，按照“一夜持股法”（尾盘买入、次日早盘卖出）帮你每天选股、提醒卖出，并记录模拟盘买卖与盈亏。数据全部存在本地，不需要注册账号，也不自动下单。

> 本项目是研究/记录工具，不构成投资建议。

## 功能

- **14:30 自动选股**：交易日尾盘按八步规则筛选（涨幅 3%–5%、量比 > 1、换手 5%–10%、流通市值 50–200 亿、20 日内有涨停、均线多头、量能放大、分时站上均价线），14:50 自动尾盘复核。
- **次日卖出提醒**：9:15 推送卖出计划（+3% 止盈 / -2% 止损 / 高开 ≥+2% 开盘即卖 / 10:00 前离场），9:30–10:00 盘中每 30 秒对照实时行情提示。
- **快捷记录**：输入股票代码自动带出名称和现价，按 5% 仓位建议股数一键买入；卖出支持止盈/止损/现价一键填单并实时预览盈亏。
- **模拟账户**：初始资金默认 0（从零记账），支持负现金买入；统计胜率、累计盈亏、最大回撤，并绘制权益曲线。
- **本地存储**：账户、交易、每日选股结果都保存在本机，无云端上报。

## 安装包下载

| 平台 | 文件 | 说明 |
| --- | --- | --- |
| macOS Apple 芯片（M1/M2/M3/M4） | `Overnight Picker-0.1.0-arm64.dmg` | 双击安装 |
| macOS Intel 芯片 | `Overnight Picker-0.1.0-x64.dmg` | 双击安装 |
| Windows 10/11 64 位 | `Overnight Picker-0.1.0-win-x64-portable.zip`（免安装版，解压后运行 `Overnight Picker.exe`） | 免安装直接运行 |

安装包在 GitHub Releases 发布，也可在 `release/` 目录本地构建后获取。

### 首次打开提示“无法验证开发者 / 未知发布者”

应用未做代码签名（个人项目），首次打开需要手动确认：

- macOS：右键（或按住 Ctrl 点击）App 图标 → 打开 → 再点「打开」；或终端执行：
  ```bash
  xattr -cr "/Applications/Overnight Picker.app"
  ```
- Windows：运行安装包时若出现 SmartScreen 提示，点「更多信息」→「仍要运行」。

## 快速开始（源码开发）

环境要求：Node.js 20+、npm。

```bash
npm install        # 安装依赖
npm start          # 构建并启动
npm run dev        # 开发模式（热更新）
npm test           # 运行单元测试
```

## 使用说明

1. **今日选股**：交易日 14:30 自动执行；也可以点「立即选股」手动跑。候选卡片展示指标、理由和触发价，点「买入」直接记录。
2. **持仓与卖出**：记录持仓后，次日早盘自动收到卖出计划；盘中按提示执行并点「记录卖出」录入实际成交价。
3. **记录统计**：查看盈亏、胜率、回撤与权益曲线。
4. **设置**：可修改选股阈值、卖出纪律、费率、通知和节假日表。

本地数据位置：

- macOS：`~/Library/Application Support/Overnight Picker/`
- Windows：`%APPDATA%\Overnight Picker\`

## 构建安装包

```bash
npm run dist:mac:arm64   # macOS Apple 芯片（dmg + zip）
npm run dist:mac:x64     # macOS Intel（dmg + zip）
npm run dist:win         # Windows x64（nsis 安装版 + zip；需要在 Windows 机器或 Intel 芯片 macOS + Wine 环境）
```

Windows 免安装版也可以直接打包本地已生成的 `release/win-unpacked/` 目录为 zip。

GitHub Actions 自动构建三平台安装包的配置见 `.github/workflows/build.yml`（推送该文件需要 GitHub Token 含 `workflow` 权限）。

## 技术栈与结构

- Electron + TypeScript，无运行时第三方依赖。
- 行情来源：东方财富公开接口（全市场分页）+ 腾讯公开接口（指数/日K/分时），无需 API Key；接口限流时自动切换备用域名并提示“数据可能延迟”。
- 核心模块：
  - `src/core/market.ts`：行情客户端（全市场、指数、日K、分时、板块热度）
  - `src/core/screener.ts`：八步选股引擎与尾盘复核
  - `src/core/sell.ts`：次日卖出状态机（止盈/止损/破均价线/强制离场）
  - `src/core/account.ts`：模拟账户、手续费、统计与建议股数
  - `src/core/config.ts`：可配置参数与节假日表

## 常见问题

- **为什么关不掉？** 旧版本关闭按钮只是隐藏到托盘；当前版本点击关闭即真正退出。
- **行情获取失败/数据延迟？** 免费接口可能限流，稍后点「刷新」重试即可。
- **选股当天没有候选？** 属于正常情况，八步规则较严格；不符合时建议空仓。
- **数据会同步吗？** 不会。每个人的账户和记录只在本机。

## License

MIT

# 🔒 WireGuard AllowedIPs 生成器

一个在线工具，用于计算 WireGuard 配置中的 `AllowedIPs` 字段，支持三段逻辑和 IPv4 / IPv6 双栈。

## ✨ 功能特性

- **三段逻辑**：允许范围 → 排除网段 → 例外放行
- **自动排除对端地址**：防止路由死循环
- **IPv4 + IPv6 双栈**支持，可单独开关 IPv6
- **预设快捷配置**：全流量、排除私有网段等常用场景
- **一键复制**：支持 `AllowedIPs = ...` 格式和逐条列表

## 🚀 使用方式

```bash
npm install
npm run dev
```

## 🧮 计算逻辑

```
最终 AllowedIPs = (允许范围 − 排除网段 − 对端地址) ∪ 例外放行
```

## 📦 技术栈

- React 19 + Vite
- 纯原生 CSS-in-JS，无外部 UI 依赖
- BigInt 支持 IPv6 精确运算

## 📄 License

MIT

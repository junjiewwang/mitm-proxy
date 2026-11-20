# 代理端口冲突排查与进程管理

## 背景

浏览器使用本代理后，大量请求报 `NS_ERROR_PROXY_METHOD_NOT_ALLOWED` / `NOT_FOUND`，页面请求失败。

## 根因

`lsof -i :8081` 发现 8081 端口被两个进程同时占用：

- `mitm-proxy` 监听 IPv6 `*:8081`
- `CodeBuddy`（IDE 内置服务）监听 IPv4 `127.0.0.1:8081`

浏览器配置代理为 `127.0.0.1:8081`（IPv4），请求实际连到了 CodeBuddy，它不实现 CONNECT 隧道，返回 405 → `NS_ERROR_PROXY_METHOD_NOT_ALLOWED`。

本代理对 CONNECT 失败只会返回 502/500，不会返回 405/404，这是定位的关键。

## 解决

1. 代理端口从 `8081` 改为 `18081`，并显式绑定 IPv4，避开与 CodeBuddy 冲突：
   ```yaml
   proxy:
     listen: "127.0.0.1:18081"
   ```
2. 浏览器代理地址同步改为 `127.0.0.1:18081`

## Makefile 进程管理

新增 `start` / `stop` / `restart` / `status` 目标，用 pid 文件（`.mitm-proxy.pid`）管理后台进程：

```bash
make start    # 后台启动（nohup，日志写 mitm-proxy.log）
make stop     # 停止
make restart  # 重启
make status   # 查看运行状态
```

## 遗留问题

- 若未来端口再被占用，`start` 时 `127.0.0.1:18081` 会直接报 `address already in use`，便于及时暴露。
- 浏览器代理配置需与 `config.yaml` 的 `proxy.listen` 保持一致。

# WebUI 规则命中可视化（Stage 1）

## 需求

在现有 WebUI 中直观呈现代理流量与规则命中情况，并支持从图表跳转到 Requests 明细，缩短“发现异常 → 定位脚本/规则类型 → 查看请求”的排查路径。

## 本期范围

- 将 SSE 事件接收与 Requests 标签页渲染解耦，建立有容量限制的共享事件数据层。
- 新增独立 Insights 页面，承载命中指标、最近流量趋势、脚本累计命中排行、规则类型分布、匹配请求结果分布和 Top Paths。
- Status 仅保留运行时长、请求/错误、MITM、Go runtime 和 CA 证书状态，避免运行健康与流量分析混在同一长页面。
- 移除 Insights 中重复的代理匹配诊断表格、脚本卡片和 Proxy/Script Tabs；Requests 统一承担真实请求过滤、列表和详情。
- Insights 新增“一键查看全部规则命中”入口，跳转到 Requests 的 Match + Replay 过滤视图。
- 图表支持键盘和鼠标操作，可跳转到 Requests 并应用对应过滤器。
- 复用现有 `/api/requests`、`/api/diagnostics`、`/api/status`、`/api/events`，不修改后端 API。
- 图表库随静态资源本地嵌入，不依赖 CDN，不引入前端构建流程。
- 保持 Rules、Debug、Requests 现有功能，不实施整站框架迁移。

## 数据口径

- 趋势、规则类型和结果分布：来自代理进程最近的内存事件窗口，不代表进程启动以来的全量请求。
- 脚本命中排行：来自规则引擎的进程累计计数；与最近事件窗口不是同一统计口径。
- Hosts 映射不参与普通规则 Match，不计入普通规则命中。
- 时间趋势点击先过滤当前共享事件窗口；后端持久历史和按时间查询留待后续阶段。

## 设计

- 风格：延续现有深色、工业实用型监控界面，以信息密度和可读性为主。
- 布局：趋势图作为主视图，排行与分布作为紧凑辅助视图；窄屏下依次堆叠。
- 色彩：复用现有 CSS 变量，匹配、重放、转发、隧道、错误使用稳定且可区分的颜色。
- 交互：图表元素可点击，排行榜同时提供语义化按钮；保留空态、错误态和 Live/暂停状态提示。
- 架构：新增独立事件数据层和图表模块，`app.js` 负责组合与现有页面逻辑，避免把聚合和渲染继续堆入单体文件。

## 实施进展

- [x] 完成现有 Status、Requests、SSE、诊断接口和规则统计的只读分析。
- [x] 确认 Stage 1 范围并记录数据口径。
- [x] 实现共享事件数据层及单元测试。
- [x] 实现图表、样式和 Requests 联动。
- [x] 完成前端语法检查、单元测试、Go 构建测试和浏览器验证。
- [x] 将 Status 中的分析内容迁移到独立 Insights 页面。
- [x] 按激活页面拆分状态与分析数据轮询，并完成页面拆分回归。
- [x] 移除诊断展示区块并清理前端死代码，保留后端接口兼容。
- [x] 验证全部规则命中入口、Insights 统计刷新和既有图表联动。

### 诊断归并验收

1. Insights 不再出现代理匹配诊断、脚本配置卡片、Proxy/Script Tabs 或样本命中计数。
2. Requests 保持现有筛选、树视图、详情、重发和实时事件能力。
3. “View all rule hits”进入 Requests，并应用 `type=rules`，覆盖 Match + Replay。
4. `/api/diagnostics` 响应保持不变，Insights 指标卡和 Script hits 仍按活跃页面周期刷新。
5. 删除不再使用的诊断 JS 状态、渲染函数、事件绑定和 CSS；Top Paths 空态样式不受影响。

### 页面拆分验收

1. 导航在 Requests 与 Status 之间显示 Insights，Rules、Debug、Requests 行为不变。
2. Status 不再包含规则命中卡片、图表、匹配诊断和 Top Paths。
3. Insights 保留全部既有图表和联动，并集中展示命中指标与 Top Paths；真实事件明细统一归入 Requests。
4. Status 激活时不请求诊断接口；Insights 激活时刷新诊断和 Top Paths，隐藏页面不执行对应周期请求。
5. 独立页面在桌面和 720px 窄屏下无横向溢出，趋势图显示尺寸正确。

## 变更记录

- `webui/static/event-store.js`：提供 2000 条上限的事件存储、订阅、API/SSE 同步合并和实时追加。
- `webui/static/insights.js`：提供纯数据聚合函数、ECharts 趋势图及语义化排行/分布按钮。
- `webui/static/app.js`：统一事件入口；Requests 复用共享事件；新增图表联动、时间桶过滤和全部规则命中入口；删除诊断表格状态与渲染逻辑；按 Status/Insights 激活状态拆分轮询。
- `webui/static/index.html`、`style.css`：新增独立 Insights 导航与页面；Status 仅保留运行状态和 CA；Insights 集中展示命中指标、图表和 Top Paths；删除诊断卡片、Tabs、表格及专用样式；保留键盘控件、响应式和 reduced-motion 样式。
- `/api/diagnostics` 后端响应保持不变；前端仅继续消费 `summary` 和 `scripts`，避免影响其他调用方。
- `webui/static/vendor/`：本地嵌入 ECharts 5.6.0 及许可证。
- `webui/tests/`：事件存储与聚合逻辑单元测试，位于静态 embed 目录之外。

## 验收结果

1. 非 Requests 标签页也会写入共享事件存储，Insights 图表不依赖 Requests 是否激活。
2. 初始事件与 SSE 历史按出现次数合并；浏览器模拟 5 条缓存事件并重复推送后仍显示 5 条。
3. 趋势、规则类型和结果分布均标注最近缓存窗口；脚本排行标注进程累计值。
4. 已验证脚本、规则类型、状态分布和趋势时间桶跳转后过滤器及结果数量正确。
5. 图表库不可用时趋势区域显示降级提示，其他模块不依赖 ECharts；接口/SSE 错误保留现有隔离处理。
6. 已验证原生按钮和趋势控件的键盘 Enter 操作；720px 视口无横向溢出，图表和卡片正确重排。
7. 趋势时间桶默认最近一分钟，时间筛选标签可见且可清除。
8. Status 仅显示 8 个运行状态卡片及 CA；宽屏为 4×2，窄屏为两列。
9. Insights 显示 3 个规则指标及缓存事件卡片，并保留全部图表和 Top Paths；诊断表格、脚本卡片和 Proxy/Script Tabs 已移除。
10. 浏览器验证 Status 激活 5 秒内诊断请求数不增加，Insights 激活后诊断统计周期请求正常增加。
11. 页面拆分后脚本、规则类型、状态与趋势桶的 Requests 联动均保持正确。
12. “View all rule hits”进入 Requests 后应用 `type=rules`，模拟数据中正确显示 1 条 Match + 1 条 Replay。
13. 前端诊断相关 DOM、状态、函数、事件绑定和 CSS 搜索无残留；Top Paths 使用通用 `.table-empty`。
14. `webui/webui.go` 未修改，`/api/diagnostics` 响应保持兼容；统计失败时在 Insights 标题区显示错误状态。

## 验证证据

- `node --experimental-default-type=module --test webui/tests/*.test.js`：11 个测试全部通过。
- `node --experimental-default-type=module --check`：三个前端模块语法检查通过。
- `go build ./...`：通过。
- `go test ./...`：全部 Go 包通过。
- 编辑器 lint：本次相关文件无错误或警告。
- Playwright + 本地静态服务 + 模拟 API/SSE：独立页面、活跃页面轮询、图表渲染、缓存合并、鼠标/键盘联动、时间过滤和响应式检查通过；未将其记为真实代理流量验证。
- `git diff --check`：通过。

## 未完成任务与遗留问题

- Stage 2：暴露逐规则命中统计、支持规则源码行跳转和精确规则过滤。
- Stage 2：`/api/requests` 增加时间范围参数，实现任意趋势桶的服务端明细查询；当前时间桶仅过滤浏览器共享缓存。
- Stage 3：确有需要时再增加有界服务端时间桶或接入 Prometheus 历史查询。
- 当前事件没有唯一 ID；共享数据层通过初始加载与 SSE 恢复的合并策略降低重复计数风险，后续可增加稳定事件 ID 从根本上解决。

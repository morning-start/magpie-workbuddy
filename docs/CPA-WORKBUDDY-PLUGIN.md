# workbuddy-0.9.63-cn.dll 解剖笔记

这份笔记记录对仓库根目录那个未纳入版本管理的 `workbuddy-0.9.63-cn.dll`
（13.96 MiB）的静态分析结果：它是什么、按什么约定被加载、它对 WorkBuddy
上游说了哪些话、以及哪些做法值得本包借鉴。

它不是本包的一部分，也不被本包加载；分析它是为了**读实现、不读文档**地核对
WorkBuddy 的真实协议面（与 [UPSTREAM.md](UPSTREAM.md) 里从上游抄来的认知互为校验）。

---

## 1. 身份判定

| 项 | 值 | 依据 |
|---|---|---|
| 文件 | `workbuddy-0.9.63-cn.dll`，14 641 664 字节 | — |
| 格式 | PE32+ (0x20b)，machine 0x8664 (x86-64)，11 个节 | `e_lfanew=0x80` |
| TimeDateStamp | 0（可复现构建的固定时间戳） | `PE+0x08` |
| 节 | `.text .data .rdata .pdata .xdata .bss .edata .idata .CRT .tls .reloc` | 典型 MinGW/Go cgo 布局 |
| `.rsrc` | **无** → 没有版本信息、图标 | 资源目录项缺失 |
| 数字签名 | **无**（Certificate 目录项缺失） | 数据目录 4 为空 |
| 语言 | **Go 1.27.0**，`-buildmode=c-shared`、`CGO_ENABLED=1`、`-trimpath`、`GOOS=windows GOARCH=amd64 GOAMD64=v1` | 内联 buildinfo（`\xff Go buildinf:` @ `0x61f420`） |
| 模块 | `github.com/mmqz/cpa-multi-plugins/plugins/workbuddy`，版本 `(devel)` | buildinfo 的 `path`/`mod` 行 |
| 依赖 | `router-for-me/CLIProxyAPI/v7 v7.2.30`、`bogdanfinn/tls-client v1.17.0` + `utls v1.8.2-barnius` + `fhttp`、`andybalholm/brotli`、`sirupsen/logrus`、`gopkg.in/yaml.v3`、`golang.org/x/{crypto,net,sys,text}` | buildinfo 的 21 条 `dep` |
| 符号 | 未剥离：729 个 `main.*` 函数名、1 212 个 `.go` 源路径残片 | `-trimpath` 只裁了路径前缀，pclntab 保留 |

结论：这是一支**给 CLIProxyAPI（CPA）用的 WorkBuddy provider 插件**，不是腾讯
自己的模块，也不是 Electron/原生商店件。`-cn` 指它服务的区域（见 §4）。

### 为什么不是 Rust/C++

初看像：MSVC 风格节布局、只 import `KERNEL32`/`msvcrt`、带 `.pdata`/`.xdata`。
但 buildinfo 里的 `path/mod/dep/build` 行、`runtime.*` 符号、`pclntab`
字符串表（`main.xxx` 命名）都是 Go 的指纹；`msvcrt` 与 MinGW 布局来自
`CGO_ENABLED=1` 的 c-shared 链接。

另外，`.rdata` 里那段以 "firstvideo light world media…" 开头、带
`<li class=`、`src="http://` 的超长 ASCII 块，是 **brotli 静态字典**，
说明它用 brotli 解 HTTP 响应体 —— 与依赖表里的 `andybalholm/brotli` 对应。

---

## 2. 导出与宿主桥

`.edata` 只有四个导出（`workbuddy.dll` 的 C ABI）：

| 导出 | 作用 |
|---|---|
| `cliproxy_plugin_init` | 初始化，接收宿主的回调函数指针 |
| `cliproxyPluginCall` | 宿主 → 插件的唯一入口（JSON in / JSON out） |
| `cliproxyPluginFree` | 释放上一条返回的缓冲区 |
| `cliproxyPluginShutdown` | 卸载 |

cgo 侧确认了回调形态：类型名 `_Ctype_cliproxy_host_call_fn` /
`_Ctype_cliproxy_host_free_fn`，包装函数 `main._Cfunc_wb_call_host`、
`main._Cfunc_wb_free_host_buffer`。即**宿主把一个 call/free 回调对交给插件，
插件反过来用它向宿主发起请求**（拿凭证、发 HTTP、推流）。

插件反过来调用宿主的方法名（`.rdata` 里成组出现）：

| 宿主方法 | 用途 |
|---|---|
| `auth.get` / `auth.list` / `auth.save` | 读/列/写宿主的凭证库（CPA 的 `auths/*.json`） |
| `http.do_stream` / `http.stream_read` / `http.stream_close` | 由宿主代发 HTTP（含流式），结果按块回读 |
| `stream.emit` / `stream.close` | 把 SSE 增量推回宿主 |

这也解释了为什么它自带 tls-client/utls：`http.do_stream` 给的是"宿主代发"，
而需要特定 TLS 指纹时它走自己的 `hostHTTPDoDirect` / `hostHTTPDoStreamDirect`。

---

## 3. 插件内的分发方法

方法名在函数体里被编译器拆成 8 字节立即数比较（`auth.par`+`se` 这种形态），
下表按"拼回去的字符串 + `pluginapi` 里的类型名"对齐，带 ⚠ 的是拼接推断：

| 方法 | 语义 | 对应 `sdk/pluginapi` 类型 |
|---|---|---|
| `plugin.register` | 上报 name/version/handlers/management 注册 | `ManagementRegistrationRequest` |
| `auth.login.start` | 起登录，回 `authUrl` 让宿主开浏览器 | `AuthLoginStartResponse` |
| `auth.login.poll` | 轮询登录态 | `AuthLoginPollRequest/Response` |
| `auth.parse` | 解析"导入凭证"文件 | `AuthParseRequest/Response` |
| `auth.refresh` | 刷新 token | `AuthRefreshRequest/Response` |
| `auth.identity` ⚠ | 账号身份/企业信息 | `AuthData` |
| `model.static` | 静态模型表 | `StaticModelRequest` → `ModelResponse` |
| `model.for_auth` | 按某个账号给模型（含别名/能力） | `AuthModelRequest` |
| `executor.execute` | 聊天执行（含流式） | `ExecutorRequest/Response/StreamChunk` |
| `scheduler.pick` | 在多个账号里挑一个 | `SchedulerPickRequest/Response` |
| `usage.handle` | 回传/落账用量 | `UsageRecord` |

外加 `sdk/cliproxy/usage`（`usage.NewManager`）做用量管理，`logrus` 做日志。

---

## 4. 上游 API 面（它到底请求了什么）

三个"区域"（realm）：**cn**（`copilot.tencent.com`）、**global**
（`www.workbuddy.ai`）、**intl**（`www.codebuddy.ai` / `www.codebuddy.cn`）。
另有 `workbuddy.cn`（网页/跳转）、`tencentbuddy.com`、企业域
`<ent>.copilot.qq.com` / `<ent>.sso.codebuddy.cn` / iOA 主机。

### 4.1 登录与凭证

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/v2/plugin/auth/state?platform=` | 拿一个 `state`，同时决定 `loginPlatform` |
| — | `https://<host>/v2/plugin/auth/token?state=`、`/<locale>/space/d/<state>` | 浏览器打开这个（插件只负责把 URL 交出去） |
| GET | `/v2/plugin/login/account?state=` | 轮询到 `uid` 出现即视为登录完成 |
| GET | `/v2/plugin/auth/token?state=` | 换 `accessToken`/`refreshToken`/过期时间 |
| POST | `/v2/plugin/auth/token/refresh` | 续期，刷新令牌走 `X-Refresh-Token` 头 |

### 4.2 模型

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/v3/config` | 模型主表（每个 realm 各自一份；企业走 `/v2/enterprises…`、`/enterprises/personal/models`） |
| GET | `/v2/enterprises` | 企业列表/当前企业 |

### 4.3 聊天

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/v2/chat/completions` | 主用；失败回退 `/v1/chat/completions` |
| POST | `/v2/report` | 客户端侧上报（`reportDelay` 退避） |

UA 是 `CLI/2.108.1 CodeBuddy/2.108.1`，即伪装成官方 CLI 的版本号。

### 4.4 额度/账单

`/v2/billing/meter/` 下：`get-user-resource`（积分/额度）、`daily-checkin`（签到）、
`checkin-status`、`checkin-activity-status`、`get-payment-type`、`claim-compensation`；
试用在 `/billing/ide/trial`。

### 4.5 成长任务（"薅奖励"面）

`/v2/activity/growth/` 下：`tasks`、`tasks/accept`、`energy`、`heatmap`、
`streak`、`redeem`、`makeup-cards`、`lottery/chances|summary|draw`、
`buddy/open|quota|agreement`、`buddy/travel/status|claim`；另有
`/v2/activity/school/vouchers`、`/activity/schoolcb`（开学季）。

### 4.6 其他

`/v2/user-asset/appearance/set`（外观主题，用于触发"换肤"类任务）、
`/v2/report`、`/v0/management/*`（见 §8，它自己提供的管理面）。

---

## 5. 请求头

从字符串邻接关系可确认的（值形态来自上下文）：

| 头 | 何时用 |
|---|---|
| `Authorization: Bearer <access>` | 全部已登录请求 |
| `X-API-Key` + `X-User-Id: anonymous_<key 后 8 位>` | API key 登录方式（与本包 README 记载一致） |
| `X-Enterprise-Id` / `X-Tenant-Id` / `X-No-Tenant-Id` | 企业/团队身份；不带就按个人计划答复 |
| `X-Refresh-Token` | 续期请求专用 |
| `X-Agent-Purpose` / `X-Agent-Runtime` / `X-Agent-Intent` | 告诉服务端"这是哪个客户端在调用" |
| `X-Product` | 产品标识 |
| `X-Trace-ID` / `X-Conversation-Request-ID` / `X-Conversation-Message-ID` | 链路与会话追踪 |
| `X-Forwarded-For` / `X-Real-Ip` | 管理面板侧取客户端 IP |
| `Header-Order:` | tls-client/utls 的指纹定制项 |
| `codebuddy.session_id` / `parentConversationId` / `conversationId` / `requestModelId` / `requestModelName` | 会话/模型归属 |

请求体里还带 WorkBuddy 自己的字段：`workspace_type`、`codebaseEnable`、
`codebaseId`、`knowledgeId`、`mentionContexts`/`mentionContextCount`、
`maxSteps`、`agentType`/`agentName`、`expert_id`、`skillId`/`skillCount`、
`stream_options`。

---

## 6. 模型管线

- **来源分级**：`discovery`（`/v3/config` 现抓）> `pin…`（配置里钉死的清单）>
  `static`（内置兜底）；快照分别缓存为 `models_cn` / `models_global` /
  `models_intl`，带 `fetched_at` 与 stale 判定。
- **能力位**：`supportsImages`、`supportsReasoning`、`supportedEfforts`、
  `defaultEffort`、`canDisableThinking`、`onlyReasoning`、`contextWindow`、
  `maxInputTokens`/`maxOutputTokens`、`isNonChat`、`disabledMultimodal`。
- **别名**：`model-alias` 属性解析；还会记 `learned` 真实模型名
  （`learnedRealModel`/`noteLearnedRealModel`）：上游改了名字，插件的别名跟着学。
- **排除**：按 realm 写 `oauth-excluded-models.workbuddy-<realm>` 到宿主的
  `config.yaml`，宿主热加载生效（面板上的"模型禁用"）。
- **剔除/改写**：`applyVariantPin`、`rewriteModelInPlace`、
  `resolveUpstreamModel`、`mirrorReasoningEffort`、`forceMaxThinking`。

---

## 7. 聊天执行管线

一次 `/v2/chat/completions` 前后它做的事（按函数名复原）：

1. **预处理消息**：`normalizeHistoryInPlace`（把非法 history 拉平）、
   `ensureSystemMessageInPlace`/`rewriteSystemMessagesInPlace`（注入或改写 system）、
   `normalizeToolsInPlace`、`compactToolDescriptions`（压缩工具描述省 token）。
2. **能力注入**：`injectReasoningInPlace`、`prependThoughtInPlace`、
   `mirrorReasoningEffort`。
3. **发流**：`applyIdentityHeaders`/`applyPlatformHeaders`/`applyRealmHeaders`
   → `hostHTTPDoStream` 或 `hostHTTPDoStreamDirect`（后者带 utls 指纹）。
4. **收流**：`awaitStreamHead`（首个字节前用 `streamHeadGate` 卡住，好判断
   "空流/非流错误"）→ `pumpStreamFrames` → `streamChunkAnswers`。
5. **清洗**：`thoughtTagScrubber` 逐块吃掉 `<thought>…</thought>`；
   `mergeToolCallDelta` 合并被拆开的 tool_call；`dropTruncatedToolCalls`
   丢掉 JSON 参数被截断的调用；`fixFinishReasonToolCalls`、
   `foldedFinishReason` 修正 `finish_reason`。
6. **计量**：`sseUsageCollector` 收集 usage（`completion_tokens_details`、
   推理 token），`aggregateSSEWithCollector` 汇总，落到本地台账（§9）。
7. **错误翻译**：`translateChatUpstreamError`/`…Full` —— 把上游的
   `{"code":…}` 翻成人话：

| 上游码 | 插件含义 |
|---|---|
| `6004` / `invalid token` / `token expired` | token 过期或失效 |
| `11115` | `prompt is too long` |
| `11-128` | 试用/额度相关（`trial_claimed` 一线） |
| `exhausted` / `isCreditsExhausted` | 额度耗尽 |
| `isModelNotRegistered` | 模型没开通 |
| `isWafBlocked` / `isChannelRiskControl` | 被 WAF/风控拦（会退避） |
| `isModelScopedRateLimit` / `isSoftRateLimit` | 模型级限流，带 reset 时间 |
| `containsInputTooLargeMarker` | 输入过大 |

限流/冷却：`modelRateLimitRegistry`、`markModelCooldown`、
`parseRateLimitResetAt`（会读 `Retry-After-Ms`）、`filterCoolingModels`；
冷却按"模型 × 账号"记账（`modelRateLimitKey`），过期自动清。

---

## 8. 面板与运维面

它向宿主的 management API 注册了以下路由（内嵌 59 KiB、`zh-CN` 的 HTML 页面）：

| 路由 | 作用 |
|---|---|
| `/v0/management/plugins/workbuddy` | 账号面板 |
| `/v0/management/oauth-excluded-models` | 模型禁用写入 |
| `/v0/management/usage/import` | 用量导入 |
| `/v0/resource/plugins` | 资源挂载 |

面板上的功能（正文可读）：积分余额、CN 每日签到（**09:00 / 21:00**）、
Global"专家包"一次性手动领取、额度耗尽自动**关/删**账号、导入凭证 JSON
（`{"auth":{…},"account":{…}}` 或扁平 `{"accessToken":…}`，落盘
`workbuddy-<uid>.json`）、全部签到、全部任务、开学季、模型禁用、
按区域筛选（CN / Global / Intl / 耗尽）。

管理面自保：`checkManagementAuth`、`loadedManagementKey`、
`mutatingManagementPath`（写操作另加校验）、`allowManagementRequest`、
`managementClientIP`。面板 key 在页面里是混淆的（`_xor`/`_b64e`/`deobfuscate`）。

---

## 9. 本地状态与台账

| 状态 | 形态 |
|---|---|
| 凭证 | 交给宿主 `auth.save`（`workbuddy-<uid>.json`），兼容旧名 `codebuddy-*`、`workbuddy-desktop*` |
| 模型快照 | `model_cache` 文档，按 realm 分键 |
| 用量台账 | `usageLedgerDir` 下的按日/按小时桶，`usagePruneBuckets` 裁剪，`usageLedgerMigrateLegacy` 迁移旧路径 |
| 冷却 | 内存注册表 + `/cooldowns`、`/cooldowns/clear` 暴露给面板 |
| 保活 | `runTokenKeepalive`，`/keepalive` 可手动触发 |
| 生命周期 | `lifecycle_auto`：耗尽后自动禁用/删除，状态机 `rememberLifecycleState` |

用量还会 `forwardUsageToCPAMP` 回传宿主（`/CLIProxyAPI/secrets/cpamp-admin-key`）。

### 9.1 成长任务自动化

这是一批 `runAuto*` 函数，等于把 WorkBuddy 的"任务中心"全流程脚本化：
`runAutoCheckin`、`runAutoChat5`（`wb-chat5-%d-%d` 会话名）、
`runAutoModelChat`、`runAutoSequentialChat`、`runAutoCreateCanvas`
（`wbx_design_canvas_task_create`）、`runAutoTemplateUse`、
`runAutoPlaybookPrompt`（`playbook_prompt_send`）、`runAutoExpertUse` /
`runAutoExpertTeamUse` / `runAutoExpertLighthouse`、`runAutoBuddyApp`
（`buddyapp_enter_click`、`buddyapp_bindaccount_skip_click`）、
`runAutoMPMiniChat`、`runAutoBlackCat`、`runAutoRichMeow`、
`runAutoLibraryRead`、`runAutoSkillFresh`（`skill_info`）、
`runAutoAppearance`、`runAutoFirstBuddy`、`runAutoSchoolSeason`、
`runAutoAutomationCreate`，外加 `growthInNightWindow` / `shouldRunNightTaskNow`
（夜间窗口）、`growthUseMakeupCard`（补签）、`growthStreak` / `growthRedeemTier`
（连登兑换）、`growthLotteryDraw`（抽奖）。

---

## 10. 网络与指纹

- **TLS 指纹**：`tls-client` + `utls`（Chrome 系 profile），`fingerprintDo` /
  `fingerprintProfile` / `fingerprintHostEligible`，可用环境变量
  `WORKBUDDY_FINGERPRINT_PROFILE` 指定。
- **DNS**：`dohLookup` / `queryDoH` 走
  `https://cloudflare-dns.com/dns-query`（`application/dns-json`）。
- **选 IP**：`dialCandidates` / `orderIPs` / `filterDeadIPs` /
  `probeIPStages`（`tcp=ok tls=ok http-write=`）/ `dialStateMarkGood|Dead`
  —— 直连候选 IP，跳过系统 DNS，失败标记淘汰；`billingDialContext`、
  `billingNetDiagProbe` 是账单域的同一套诊断。
- **诊断**：`net-diag dns sys=%s doh=%s`、`briefNetErr`、`retryAfterHint`。
- **救火客户端**：`rescueHTTPClient`（指纹客户端失败时的降级通道）。

---

## 11. 安全与卫生

- 删除/写入前校验路径：`isPathUnder`、`refusing to delete relative path`、
  `refusing to delete unsafe path`、`isSafeWorkbuddyAuthPath`。
- 日志脱敏：`Bearer\s+[A-Za-z0-9._\-+/=]{12,}` → `Bearer ***`、`***jwt***`、
  `truncateRedacted`；请求快照 `wb-dump` 也会先脱敏。
- 错误对象 `statusError` 带 `StatusCode()`，让宿主能区分"上游答复"与"网络故障"。

---

## 12. 与本包（magpie-workbuddy）的关系

**不是同一个东西**：本包是 *magpie* 的 WorkBuddy provider（OpenCode 插件形态），
只负责登录、模型清单和请求头；聊天由 magpie 自己发。这支 DLL 是
*CLIProxyAPI* 的 provider **+ executor**，聊天、流式、用量、调度、面板全包。
两者对同一个上游说话，所以**协议认知可以互校**。

| 能力 | 本包 | 这支 DLL |
|---|---|---|
| 浏览器登录 / 桌面登录 / API key / 导入 | ✅ | ✅（且 `/v2/plugin/*` 全套，含 `state` 轮询） |
| token 续期（含长寿命令牌策略） | ✅ 细 | ✅（`X-Refresh-Token`） |
| `/v3/config` 模型表 | ✅ | ✅ + 三 realm 分桶 + 别名学习 + 钉死清单 |
| 企业/租户头 | ✅ | ✅ + `X-No-Tenant-Id` + 企业域改写 |
| 签到 `daily-checkin` | ✅ | ✅ + `checkin-status`/`get-payment-type` + 09:00/21:00 定时 |
| 积分/额度读取 | ✅ | ✅ + 耗尽自动关/删 + 冷却 |
| 成长任务（lottery/travel/school/…) | ❌ | ✅ 全自动 |
| 聊天执行（`/v2/chat/completions`） | ❌（magpie 代劳） | ✅ 含 `/v1` 回退 |
| 模型级冷却 / 限流隔离 | ❌ | ✅ |
| 本地用量台账 / 回传 | ❌ | ✅ |
| 运维面板 | ❌ | ✅（59 KiB 内嵌页） |
| TLS 指纹 / DoH / IP 直连 | ❌ | ✅ |

### 可直接拿来核对的几处

1. **`X-No-Tenant-Id`**：本包只发 `X-Enterprise-Id`/`X-Tenant-Id`；个人账号时
   它多发一个"没有租户"的显式头。值得在本包对照测试。
2. **`X-Agent-Purpose` / `X-Agent-Runtime` / `X-Agent-Intent` / `X-Product`
   的组合**：UA `CLI/2.108.1 CodeBuddy/2.108.1` + 这四个头是"我是官方 CLI"
   的完整签名，本包只用了其中一部分。
3. **`/v2/plugin/login/account?state=`**：登录完成的判据是"这里回出 uid"，
   而不是"token 可以先换"。轮询判据比本包现在的更早、更稳。
4. **`/v2/billing/meter/checkin-status`**：签到后回读状态，比只信 `daily-checkin`
   的返回更可靠（本包已经有 `today_checked_in` 兜底，但没有这一步）。
5. **模型别名学习**（`learnedRealModel`）：上游把 `X` 解析成 `Y` 时记下来，
   下次别名表不对也不会错。本包的 `alike-names` 测试覆盖了相似名，但没有
   "从回答里反推真实模型"这一层。

---

## 13. 不确定与风险

- **方法名/字段有推断成分**：分发方法是"编译器拆散的字符串比较"，个别名字
  （标 ⚠ 的）靠 `pluginapi` 类型名反推，可能有偏差。
- **配置项只看到键名**：`login_platform`、`scheduler_mode`、`management_key`、
  `lifecycle_auto`、`stream_options`、`models_cn|global|intl` 等，没看到默认值
  与校验规则；面板说明"写入 `config.yaml` 由宿主热加载"。
- **无签名、无版本资源**：任何加载器都会把它当未知来源；也无法验证来源。
- **合规面**：§9.1 那批 `runAuto*` 是刷奖励脚本，官方有风控
  （`isChannelRiskControl`、`isWafBlocked`），这类做法与上游条款相冲突。
  本笔记只做静态阅读，不建议把这类逻辑引入本包。
- **版本语义**：`0.9.63` 与 `(devel)` 同时在二进制里，说明它是本地/dev 构建打出来的，
  不是 CI 发布的产物；与任何公开 release 未必可比。

---

## 14. 复现方法

零依赖，一段 Node 就能把这些事实重新挖出来：

```js
import { readFileSync } from 'node:fs'
const b = readFileSync('workbuddy-0.9.63-cn.dll')
const pe = b.readUInt32LE(0x3c)            // e_lfanew
const opt = pe + 24, dd = opt + 112        // PE32+ 数据目录
const exp = b.readUInt32LE(dd)             // 导出表 RVA → 名字表
// Go buildinfo：魔数 + 8 位 ptrsize/flags，其后是 uvarint 长度 + 文本
const i = b.indexOf(Buffer.from([0xff,0x20,0x47,0x6f,0x20,0x62,0x75,0x69,0x6c,0x64,0x69,0x6e,0x66,0x3a]))
// 文本里 path/mod/dep/build 四类行就是模块、依赖、编译参数
// 函数名：pclntab 里的 "main.*" 字符串，用 /main\.[A-Za-z0-9_.]+/ 抓
```

要"读行为"而不只是"读名字"，下一步得反汇编 `cliproxyPluginCall` 与
`handleMethod`；本轮没有做，因为函数名 + 字符串表已经足够还原协议面。

---

*本文件由静态分析写成，不是本包发布物的一部分；`workbuddy-0.9.63-cn.dll`
本身未纳入版本管理。*

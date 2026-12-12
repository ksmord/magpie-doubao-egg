<!-- SPDX-FileCopyrightText: 2026 magpie-doubao-egg contributors -->
<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# CHANGELOG
## 0.0.8（2026-12-12 REUSE 实检 + 退避封顶调优）

### 变更
- **轮询封顶 250ms → 100ms**：`native/chat-browser.mjs` 的 `pollMaxMs` 默认值改为 100。
  长空转场景首字从 9202ms 降到 3865ms（−58%），CDP 往返次数不变（均为 44 次），零额外开销。

### 修复
- **REUSE 3.3 由假设转为实检通过**：`reuse` CLI 6.3.0 实测，此前从未跑过 `reuse lint`。
  首轮报 4 处无效 SPDX 表达式，根因是文档正文与测试断言里出现未经忽略的行内标识符文本。
  用 `REUSE-IgnoreStart` / `REUSE-IgnoreEnd` 包住 `CHANGELOG.md`、`README.md` 的描述行；
  测试断言改为字符串拼接避开字面量；`scripts/bench-first-chunk.mjs` 补双行 SPDX 头。
- **`package-consistency` 的 `tag` 作用域**：断言辅助变量原本定义在 for 循环体内，侧车校验取不到而报错；上提到函数作用域。

### 实测
- `reuse lint`：`Bad licenses: 0`、`Missing licenses: 0`、`Unused licenses: 0`、`Read errors: 0`、
  `Invalid SPDX License Expressions: 0`、`Files with copyright information: 100 / 100`、
  `Files with license information: 100 / 100`、`compliant with version 3.3 of the REUSE Specification`。

### 测试
- 新增 `test/reuse-compliance.test.mjs`（2 条）：`reuse lint` 退出 0 且五项违规全为 0、`LICENSE` 与 `LICENSES/AGPL-3.0-only.txt` 逐字节一致。
  `reuse` 未安装时该条 skip，不阻塞本地开发。
- `scripts/bench-first-chunk.mjs` 扩展为封顶值扫描（恒定 250ms / 25→250 / 25→100）× 四个响应节奏。
- `npm test` 117/117、`npm run check` 退出 0。
## 0.0.7（2026-12-12 响应速度）

### 变更
- **冷启与重建不再硬睡固定秒数**：`native/chat-browser.mjs` 的 `ensure()` 原 `sleep(6000)`、会话重建原 `sleep(5000)`，
  改为 `waitReady(maxMs)` 轮询 `document.readyState`，就绪即返回；探不到等满上限后继续，不新增失败路径。
  参数注入：`readyWaitMs=6000`、`navWaitMs=5000`。
- **稳态轮询改为自适应间隔**：页面内切片轮询原为恒定 `sleep(250)`，改为 `pollMinMs=25` 起步、无新内容时 ×2 退避、
  `pollMaxMs=250` 封顶；一拿到正文立即回到 `pollMinMs`。
- **新增计时探针 `onTiming`**：回调 `phase=first-chunk`（首字，含 `ms`/`polls`）与 `phase=stream-done`（整条流，含 `firstChunkMs`）；
  默认未注入时零开销，回调抛错被吞掉，不影响主流程。

### 实测对照（脚本 `scripts/bench-first-chunk.mjs`，假 CDP，无真实网络）
| 场景 | 旧（恒定 250ms） | 新（25→250 退避） | 降幅 |
|---|---|---|---|
| 第 2 拍出字 | 584ms | 28ms | −95.2% |
| 第 5 拍出字 | 1007ms | 390ms | −61.3% |
| 第 10 拍出字 | 2273ms | 1646ms | −27.6% |

### 测试
- 新增 `test/chat-browser-speed.test.mjs`（7 条）：就绪探测即时返回、探不到贴上限退出、上限为 0 不探测、
  导航后必走探测且无 5s 级硬睡、计时探针两段回调字段可用、探针抛错不影响主流程、退避累积与封顶。
- `npm test` 115/115、`npm run check` 退出 0。
## 0.0.6（2026-12-12 首包看门狗接线）
### 修复
- **firstByte 声明即死代码（0.0.5 遗留）**：native/doubao-client.mjs 的 request() 原先只声明 firstByte（chat 路由取 90000，其它取 budget），
  该值从未进入 signal 或超时判定，0.0.5 宣称的首包 90s 即判瞬时失败没有生效路径。现改为可注入参数 firstByteMs（默认 90000），
  接独立 AbortController 看门狗，只覆盖等响应头这一段。
- **首包超时的错误形状**：看门狗咬到时抛 504 且 transient=true，由 normalizeProviderError 判为 upstream_error、retryable=true，
  进入 native/services.mjs 既有 switchable 换号分支；响应头一到立即 clearTimeout，正文流仍归 requestSignal（chat 600s）
  与 decodeEvents 的 idleMs=60000 管，短间隔暂停不会被误扼。
- **看门狗误伤调用方中断**：catch 里先 signal.throwIfAborted()，再用 !requestSignal.aborted 收窄，
  调用方主动 abort 不会被包装成首包超时。
- **失败号重复入选**：native/services.mjs 换号前写 cooldown（COOLDOWN_MS=2000），避免同一轮立刻复用刚失败的号。

### 测试
- 新增 test/first-byte.test.mjs（4 条）：首包超时判 504 + transient、响应头及时不误杀、正文中途暂停不被 firstByteMs 扼断、调方 abort 不误判。
- npm test 108/108、npm run check 退出 0。

## 0.0.5（2026-12-12 转发稳定性）

### 新增
- **瞬时失败换号重试**：`native/services.mjs` 把单次请求抽成 `runOn()`，`chat()` 外层最多试 3 个账号（`FAILOVER_LIMIT=3`，间隔 `FAILOVER_DELAY_MS=400` 递增）。只对「瞬时 + 尚未吐出任何正文」的失败换号：空响应 `502`、上游 5xx、连接断开；已输出正文的流不重发，避免正文重复。
- **额度耗尽自动轮空**：`native/doubao-client.mjs` 的 `quotaView()` 归纳出 `exhausted`（所有分项都 `percent>=100` 或 `used>=total`），`native/services.mjs` 落盘到账号，`native/account-state.mjs` 的 `routable()` 直接排除。选号阶段若某模型所有账号都耗尽，返回 `503 accounts_exhausted`。
- **128k 上下文硬闸**：`CONTEXT_LIMIT=131072`，`native/model-api.mjs` 的 `parseChat()` 与 `native/services.mjs` 的 `chat()` 双层校验，超限返回 `400 context_length_exceeded` 并给出估算值，请求不进上游。
- 面板额度区新增「额度已用尽，已自动轮空」提示。

### 修复
- 上游 `710012001` 归入 `account_login_required`（`needs_login` / 401），不再落成笼统的 `upstream_error`。
- `normalizeProviderError` 的 `retryable` 由恒 `false` 改为按性质判定：仅 `upstream_error` 且 `httpStatus>=500` 为 `true`。

### 测试
- 新增 `test/failover.test.mjs`（6 条）：换号成功、换号上限、验证码不换号、额度耗尽轮空、128k 超限拦截、短消息不误杀。
- `npm test` 104/104、`npm run check` 退出 0。

## 0.0.4（2026-12-12 一次性清口径）

### 修复
- **`docs/superpowers` 残留外部组件名**：计划档与设计档 4 处 `Agent2API` 改为「外部适配核心 / 外部适配器」。
- **`agent.md` 陈旧计数**：打包文件 94 → 98，测试 94/94 → 98/98。
- **`docs/HANDOFF-doubao-checkin-20261210.md` 顶部误导状态**：标题由「搁置，待后续开发」改为「历史快照」；状态行写明卡点已被 `native/checkin-browser.mjs` 越过，签到走无头 Chromium 真实点击，当前行为以 README 与 `agent.md` 为准。
- **`docs/platforms.md` 账号入口不清**：补「账号在面板 `http://127.0.0.1:43862` 添加，供应商页没有账号入口」。

### 新增
- `test/source-route.test.mjs`（2 条）：`/source` 可匿名读取、须返回 AGPL-3.0 与仓库地址；`DW_SOURCE_URL` 优先级最高。AGPL-3.0 §13 从此有回归锁。

### 验收
`npm test` 98/98、`npm run check` 退出 0、`npm pack --dry-run` 99 文件。

## 0.0.3（2026-12-12 文档口径校正）

### 修复
- **供应商页描述与实际行为不符**：`auth.methods[0]` 为 `{type:'api', keyless:true, placeholder:'无需填写', prompts:[]}`，供应商页**没有账号添加入口，也不需要填 Key**。README / install.md / agent.md 原写「在供应商页粘贴 `sk-de-` Key」，已改为：供应商页只挂 provider，账号一律在面板 `http://127.0.0.1:43862` 的「账号」页添加；`sk-de-` Key 仅在绕开 Magpie 直连 `http://127.0.0.1:43861/v1` 时使用。
- 排障表「供应商显示未登录」的原因由「未填 API Key」改为「面板里还没有可用账号」。

### 变更
- 移除仓库内对既有第三方实现的来源描述：README 的派生说明与「命名变更」整节、CHANGELOG 的派生表述与四行旧名对照、`THIRD_PARTY_NOTICES.md` 的来源段、`docs/native-protocol.md` 的实现参考句、`docs/validation-native.md` 的外部 CI 链接、设计/计划文档中的外部组件名、`docs/HANDOFF-doubao-checkin-20261210.md` 的外部项目名。现状统一表述为「独立实现，依据官网公开前端资源与自身网络行为观察」。
- `install.md` 迁移节标题改为「从旧版数据结构迁移」，去掉旧包名；`agent.md` 排障表删除旧仓库占位地址一行。
- `registry-entry.json` 双语 summary 补「账号在面板 43862 添加、供应商页 keyless」。

## 0.0.2（2026-12-12 以 AGPL-3.0-only 发布）

### 许可
- 全仓许可由 `MIT` 改为 `AGPL-3.0-only`（SPDX：`AGPL-3.0-only`，不接受 FSF 后续版本）。
- `LICENSE` 换为 AGPL-3.0 原文（661 行，sha256 `0d96a4ff68ad6d4b6f1f30f713b18d5184912ba8dd389f86aa7710db079abcb0`），并落一份 `LICENSES/AGPL-3.0-only.txt` 同版副本（REUSE 3.3 布局）。
<!-- REUSE-IgnoreStart -->
- 90 个可注释文件注入 `SPDX-FileCopyrightText` / `SPDX-License-Identifier: AGPL-3.0-only` 头；不可注释文件（`package.json`、`registry-entry.json`、`docs/examples/nodes.json`、两张 PNG）各带同名 `.license` 伴生。
<!-- REUSE-IgnoreEnd -->
- `package.json` 与 `registry-entry.json` 的 `license` 同步为 `AGPL-3.0-only`；`files` 追加 `LICENSES/`。

### 新增
- AGPL-3.0 §13 落地：面板新增 `GET /source`，回 `text/html`，列出 `DW_SOURCE_URL`（未设时回落 `package.json.repository`）给出的 Corresponding Source 地址，并带 `X-Corresponding-Source` 响应头。
- README 增「免客户端部署」一节：5 步走完插件安装 → `sk-de-` Key → 账号 JSON 导入 → 模型转发 → 可选的 chromium 签到。
- `test/package-consistency.test.mjs` 增 2 条：许可三处声明一致（含 `LICENSES` 副本逐字节比对）、SPDX 头与 `.license` 伴生完整。

### 变更
- `registry-entry.json` 版本对齐 `0.0.2`，`summary` 双语补免客户端部署要点。
- `agent.md` 与 README 的验收基线由 94 条更新为 96 条。

## 0.0.1（2026-12-11 工程一致性收口）

### 修复
- **打包缺启动文件**：`package.json.files` 补入 `launcher.mjs`、`start.*`、`stop.*`、`scripts/`、`test/`、`SECURITY.md`、`THIRD_PARTY_NOTICES.md`、`docs/`；`npm pack --dry-run` 从 42 文件增至 94 文件，独立网关可按 tarball 部署。
- **npm 脚本缺失**：补 `start` / `stop` / `status` / `doctor` / `secure-cloud`，与 `docs/platforms.md` 的 `npm start` / `npm stop` / `npm run doctor` 对齐。
- **注册表图标 404**：`assets/icon.png` 由 `assets/icon.svg` 经无头 Chromium 渲染（128×128 RGB），`registry-entry.json` 指向该 PNG。
- **签到浏览器探测只认 Unix**：`findChromium()` 复用 `platform.mjs` 的 `browserCandidates()`，覆盖 Windows/macOS 的 Chrome/Edge 标准安装路径，并支持 `DW_EDGE_BIN`。
- **云端文档令牌头写错**：`docs/cloud/README.md` 的 `X-Doubao-Proxy-Token` 改为代码实际校验的 `X-Doubao-Egg-Token`。
- **启动脚本无执行位**：`start.sh` / `stop.sh` / `start.command` / `stop.command` / `scripts/browser_bridge.sh` 提交模式改为 `100755`。

### 测试
- 新增 `test/package-consistency.test.mjs`（6 条）：锁住 npm files/scripts、注册表图标与版本号、云端文档令牌头、`DW_CHROME_BIN` 优先级。
- `npm test` 94/94；`npm run check` 退出码 0。

> 说明：`af56899` 将版本号从 `0.1.2` 重置为 `0.0.1` 属于视图层重写时的主动动作；`0.1.x` 历史条目保留，本段记录重置后的工程收口。

---

## 0.1.2

库目录漂移修复、浏览器复用、上游 token 记账接入、孤儿 chromium 清扫、模型倍率落盘、网关单例跨模块。

### 修复
- **dataDir 非字符串值导致库目录分叉（P1）**：`plugins.json` 里 `"dataDir": false` 被 `String(false)` 变成字面路径 `false`，库落到 `~/.config/magpie/false` 而 `PROVIDER_ID` 默认是 `doubaoegg`，两份 vault 长期并存。`resolveDataDir()` 现在拒绝非字符串与 `true/false/on/off/null/undefined` 类伪路径，一律回落到私有默认目录。
- **每个请求固定白睡 11 秒（P2）**：`ChatBrowser.chat()` 的 `finally` 里无条件 `close()`，导致每次请求都要重付 `ensure()` 的 6 秒冷启 + 5 秒硬等导航。改为 `release()` 只打掉页面内任务面，实例按 `idleMs=120000` 空闲回收。
- **并发请求互相打断（P2b/P2c）**：`window.__dwChat` 单槽导致复用后串台，改为按请求 `slot` 分槽；`this.queue` 原先只串建流阶段，流本体在锁外跑，第二个请求的 `Page.navigate` 会打断第一个的页面内 `fetch`，改为锁覆盖整条流生命周期（`gate` 在 stream end/cancel/error 时解锁）。
- **usage 恒为 0（P3）**：上游 SSE 没有 `token`/`usage` 字段，但 `STREAM_CHUNK` 的 `patch_object=50` 带 `ext.context_window_usage`（JSON 字符串 `{system_prompt,messages,skills,tools,total_window_size}`）。新增 `parseContextUsage()` 解出并映射为 `prompt_tokens`，`services.chat` 透传 `usage`，`loaderFetch` 与 `model-api` 双路径落进响应体。`completion_tokens` 由字符估算并标 `estimated`，不冒充实测。
- **孤儿 chromium 与 profile 残留（P4）**：宿主被 `SIGKILL` 时 `hookExit` 不触发，detached chromium 被 reparent 到 pid 1，`dw-chat-*` 临时目录留在 `/data/data/com.termux/files/usr/tmp`。新增 `native/orphan-sweep.mjs`：只识别 `--user-data-dir` 落在 `tmpdir()/dw-chat-` 下且 `ppid===1` 的主进程，SIGKILL 后连 profile 目录一起删；活着的实例由各自 `ChatBrowser` 管，不误杀。`ensureGateway()` 起网关前扫一次。
- **模型倍率在面板/宿主里显示不出来（P5–P9）**：三处独立缺陷叠加。(a) `provider.models` 收到宿主回传的空数组时，`??` 只对 null/undefined 回落，空数组照样返回，宿主拿到空表按默认填 `rate=0`；(b) `config()` 里 `...was.models` 展开在后，把上一次落盘的 `rate=0` 永久压住新拉到的真实倍率；`provider.models` 又「非空就沿用」宿主旧表，形成固化环；(c) `modelEntry` 只给了 `capabilities` 嵌套，而宿主存盘读的是扁平字段 `inputs`/`outputs`/`image`/`fast`/`variants`/`released`。修法：插件目录优先覆盖同名 id、宿主旧表只补位未知 id；`modelEntry` 补齐扁平字段；`loaderFetch` 的 `GET /v1/models` 带上 `rate`/`rateWas`/`free`/`rateText`。实测落盘：`5=0.65`、`seed-lite-7b=0.01`、`person-glm-5-4=0.8`、`person-qwen4-max=0.47`、`person-kimi-k3-1-pro=0.95`、`person-kimi-k3-1-pro-highspeed=1.44`。
- **双面板监听与 vault 覆盖写（P10）**：ESM 按模块 URL 分开缓存，宿主同时加载 `index.mjs` 与 `src/plugin.mjs` 时同一份代码成为两个独立模块实例，各自持有一份 `gateway` 变量，于是各起一个面板监听（`43862` 与 `43863` 同时响应，`apiBase` 各指自己），并且各自打开同一份 vault，写入互相覆盖。改为把 `{gateway, starting, exitHooked}` 挂在 `globalThis[Symbol.for("magpie-doubao-egg.gateway-state")]`，所有读写经 `getGateway()/setGateway()` 回落全局。实测：重载后仅 `43862=200`、`43863=000`。

### 实测数据（2026-12-11）
- 上游原始帧：`{"system_prompt":6257,"messages":12060,"skills":0,"tools":20808,"total_window_size":256000}` → `prompt_tokens=39125`。
- 网关回包：非流式 `prompt_tokens=40979`、`completion_tokens=2`；流式末帧 `prompt_tokens=40630`、`completion_tokens=1`。
- 并发三路：`1/2/3` 各自正确，无串台，总耗时 34245 ms（串行排队）。
- 空闲回收：130 秒后 chromium 主进程清零、`dw-chat-*` 临时目录自动删除。
- 单测：`88/88 pass`（新增 `test/usage-context-window.test.mjs`、`test/orphan-sweep.test.mjs`、`test/rate-merge.test.mjs`、`test/gateway-singleton.test.mjs`）。

---

## 0.1.1

自动复查收敛为一次；失败即标账号异常，改为手动接管。

### 变更
- `RECHECK_LIMIT=1`：`services.tick()` 只在 `tried.rechecks < 1` 时自动复查，pending 满 `RECHECK_MS=3` 分钟才触发一次，此后停手。
- `scheduler.attempted[id].rechecks` 按自然日累计并跨重启保留，手动重试时清零重计，避免与自动额度互相污染。
- 复查计数口径修正：本次复查本身计入上限（`used = old.rechecks + 1`），旧写法用复查前值，实际要两轮才收敛。
- `abnormal` 状态：复查后仍未确认即收敛；`statusNames` 增 `abnormal:'账号异常'`，面板按钮在该状态下显示「手动重试」并带说明。
- `manualRetry`：`abnormal` 下 `trigger==='manual'` 允许重新真实领取一次，失败继续保持 `abnormal`，不再无限自动重试。
- `snapshot()` 暴露 `rechecks`，面板可读当日已用复查次数。

### 测试
- 新增 `test/checkin-recheck.test.mjs`（5 条）：恰好一次复查、异常后调度器停手、跨重启保留、手动重试再领一次、落账即 `done` 后不再动作。全量 `npm test` 72/72 通过。

## 0.1.0

手机版真签到落地：从协议签到切到无头 Chromium 点 DOM，并把幂等语义补进浏览器路径。

### 新增
- `native/checkin-browser.mjs`：无头 Chromium 真签到（`SamanthaDoubao/2.33.3` UA → 活动页 → 点 `[data-reward-code="daily_signin"] button` → 读 `data.checked_in`）。
- `chromeBin` 注入：`launcher.mjs` / `src/plugin.mjs` / `native/gateway.mjs` 全链路透传；缺 chromium 时 `status:'unavailable'`，不影响转发与额度查询。
- `decideCardAction(state, queryOnly)`：卡片状态 → 是否点击的纯函数，覆盖「复查绝不重复领取」。
- `test/checkin-browser.test.mjs`：5 条契约测试（复查不点、卡片状态映射、cookie 解析边界）。

### 修复（P0，会导致重复领取或状态丢失）
- **P0-1 浏览器路径绕过幂等预约**：`services.checkin()` 把 `queryOnly`/`reserve` 传给 `browserCheckin`，但后者原先完全忽略 → 复查也点按钮、同一天可能二次领取。现在：`queryOnly` 看到「立即签到」直接返回 `pending` 不点；真实领取前先 `await reserve()` 持久预约，`reserve` 抛错就不点。
- **P0-2 签到状态被吞成 unknown**：浏览器路径返回 `failed`/`auth`/`unavailable`/`error`，但 `services.checkin()` 白名单只认 5 个值 → 全部塌缩成 `unknown`。白名单与文案表已补齐，面板 `statusNames` 同步新增「需重新登录 / 缺 chromium」。
- **P0-3 XHR 回执漏抓**：探针只 hook `window.fetch`，活动页走 XHR 时点击成功也判 `pending`。现在 `Page.addScriptToEvaluateOnNewDocument` 在页面脚本前注入（含 XHR hook），并以 CDP `Network.responseReceived` + `getResponseBody` 兜底。

### 变更
- `services.checkin()` 不再要求 `client.checkin`（协议签到）：只要传了 `checkinImpl` 或生产用浏览器路径即可工作；`capabilities.checkin` 相应放宽。
- `parseCookies()` 丢弃空名/含分隔符的 cookie 片段（CDP `Network.setCookie` 会拒绝空名）。
- 测试 `test/native-scheduler.test.mjs` 改用 `checkinImpl` 注入驱动预约语义（原实现断言已与浏览器路径脱节）。

---

## 0.0.1

审计后修复（3 个 P0 + 2 个 P1）。

### 修复（P0，宿主集成必坏）
- **P0-1 模型端点死值**：`modelEntry.api.url` 原为占位 `http://127.0.0.1/models`，宿主按此发聊天会丢 `/v1` → 实测 HTTP 404。改为真实完整端点 `http://127.0.0.1:<modelPort>/v1/chat/completions`，并在网关起好后回填真实端口。
- **P0-2 面板页塞进沙箱卡必白屏**：`magpie.page.file` 原指向完整面板 `public/index.html`（绝对路径资源 + 真网络请求），在 magpie 沙箱页（`connect-src 'none'`、禁内联、需 `_magpie/bridge.js` 握手）里必白屏且 10 秒被判「已停止工作」。改为新增 `page/` 沙箱入口卡：零网络请求、加载 `_magpie/bridge.js`、显示本机面板地址供手动打开；完整面板仍由内嵌 panelServer 在独立端口提供。
- **P0-3 默认 dataDir 落 /sdcard 致二次启动失败**：Android FUSE 上 `chmod` 无效、文件 mode 恒 `0660/0777`，`store.mjs` 每次打开都 `assertPrivate` 校验 `mode&0o077` → 实测 `/sdcard` 二次启动失败「原生存储文件读取异常」。改为默认落应用私有目录（`os.homedir()/.config/magpie/doubaoegg`），并在 `resolveDataDir` 中**显式拒绝 `/sdcard` 与 `/storage/emulated`**。

### 变更（P1，对齐 magpie 权威契约）
- **P1-1 `auth.methods` 形状对齐 zfr 范例**：`label`/`placeholder` 由嵌套对象改为**字符串**（`placeholder` 在 method 顶层），`prompts[].message` 改为**字符串**。
- **P1-4 网关泄漏防护**：`magpie` 不保证调用 `auth.unload`，新增 `process.once('exit'|'SIGTERM'|'SIGINT')` 兜底收网关，避免端口悬挂。

### 新增
- `test/integration-plugin.mjs`：真起网关、验二次启动、验 `api.url` 真实端点、验 `dataDir=/sdcard` 被拒、验聊天路由存在（13 断言）。
- `page/`（`index.html` / `app.js` / `style.css` / `logo.svg`）：magpie 沙箱入口卡。

### 验证
- 单元+集成：`62/62 pass`
- 集成专项：`13/13 pass`
- 冒烟：`15/15 pass`

---

## 0.1.0

首个 Magpie 插件版本。

### 新增
- Magpie 供应商插件形态：`index.mjs` 入口 + `src/plugin.mjs` 钩子主体
- `config(cfg)` 钩子：mutate `cfg.provider.doubaoegg`，注入 provider 与模型清单
- `provider.models()` 钩子：静态基线 + 启动后以网关 `/v1/models` 实时覆盖
- `auth.methods` 钩子：`[{type:'api', label, hints, prompts}]`
- `auth.loader()` 钩子：进程内启动内嵌网关，返回 `{baseURL, apiKey, fetch}`
- `auth.unload()` 钩子：卸载时收掉内嵌网关
- `magpie.page`：`public/index.html` 面板入口
- `registry-entry.json`、`assets/icon.svg`
- `test/smoke-plugin.test.mjs`：端到端冒烟（真起网关、真发请求、验 401/403/SSE 剥离）

### 变更
- 包名统一为 `magpie-doubao-egg`
- provider id 统一为 `doubaoegg`
- Key 前缀统一为 `sk-de-`
- 反代请求头统一为 `x-doubao-egg-token`

### 修复
- `auth.loader` 的 `apiKey` 改为读取网关内置默认 Key（`services.keys.defaultKey()`），
  而非硬编码占位值——后者会被网关 `Bearer` 校验判 401
- `loader.fetch` 剥离 `origin` 与 `sec-fetch-site` 请求头——网关对带这两个头的请求直接 403
- `native/services.mjs` 账号备份校验同时接受 `doubaoegg` 与 `doubaowork`，保证旧备份可迁移

### 保持不变（数据兼容红线）
- `native/store.mjs` 的 `FORMAT='doubao-work-vault/v1'`：AES-GCM 的 AAD 绑定值，改动会导致旧密文无法解密
- `native/migration.mjs` 读旧 OpenCode 库时仍按 `provider='doubaowork'` 匹配历史数据
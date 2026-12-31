# P0-S1 工程稳定性收口基线

- 基线 ID：`p0-s1-20261231-rc1-offline`
- 日期：2026-12-31
- 工程验收：**离线通过，冻结当前工程交付范围**
- 真实模型上线：**未通过历史 RC1，待新批次真实验收授权**
- 本轮付费 API 请求：**0 次**

本基线固化工程能力和可重现验收命令，不代表模型池全部达标，不代表生产环境账单已经核对。真实验收方案见 [P0-S1 后续真实模型验收](p0-s1-real-model-acceptance.md)。

## 1. 已完成交付

| 任务 | 已交付能力 | 核心实现与验证 |
| --- | --- | --- |
| S1.1 单行动三级准入 | 严格/兼容/拒绝；非法目标与无效格式隔离；原始证据独立于原局 | `server/admission.ts`、`scripts/verify-vote.ts`、`tests/admission.test.ts` |
| S1.2 全行动验证矩阵 | 15 种行动逐项分级；真实原始、历史对象、离线模拟三类证据分开；未验证不冒充通过 | `shared/action-admission.ts`、`scripts/action-matrix.ts`、`scripts/verify-actions.ts`、`tests/action-matrix.test.ts` |
| S1.3 原始响应与质量追踪 | 首次/重试独立留痕、离线重放、受控加密留存与空间保留策略 | `server/action-capture.ts`、`scripts/quality-actions.ts`、`tests/action-capture.test.ts` |
| S1.4 模型看板和预警 | 首次成功率、重试恢复率、失败分布、行动准入与证据覆盖 | `server/model-quality.ts`、`admin/ModelQuality.tsx`、`tests/model-quality.test.tsx` |
| S1.5 根因治理 | 优先公开发言、放逐票、狼人夜聊；纠错与压缩重试，拒绝歧义/非法决策，不补造投票 | `server/action-failures.ts`、`scripts/report-action-causes.ts`、`tests/action-root-causes.test.ts` |
| S1.6 预算与费用熔断 | 单局/批次额度、派发前预留、未知/异常用量、价格未核验拒绝、预算随存档恢复 | `server/request-budget.ts`、`scripts/report-budget.ts`、`tests/request-budget.test.ts` |
| S1.7 故障注入与综合验收 | 网络/模型/预算/并发/进程崩溃安全停止；合法响应耐久落盘、断点续局、锁保护 | `server/session.ts`、`server/durable-file.ts`、`server/execution-lock.ts`、`tests/engineering-chaos.test.ts`、[验收报告](p0-s1.7-acceptance.md) |

准入只在完整、正常结束、无歧义的原始响应经过裁判校验后分级；兼容只移除对象外的格式，不代替模型作决定。历史已采纳对象不是完整原始证据。三种通过/拒绝状态之外，缺少证据的行动仍是未验证状态。

## 2. 收口实测（2026-12-31）

本轮重新执行综合工程验收和只读历史报告：

| 验收 | 结果 |
| --- | --- |
| `npm run verify:engineering` | TypeScript 通过；376/376 测试通过，0 失败 |
| 综合套件中的故障注入 | 31 项；含三局完整离线六人模拟、4 个真实 SIGKILL 场景 |
| 15 种行动离线矩阵 | 195/195 模拟判定符合预期；46 份有行动的模型局（另 1 空局、6 演示局），0 不可读存档、1 份未完整采集 |
| GLM-4.5-Air 原始投票回放 `glm-air-rc1-02` | 兼容通过（trailing-text，合法对象），输入 5,483 / 输出 408 Token；正式投票准入仍拒绝 |
| 历史请求预算报告 | 47 模型局，1,461 请求，7,780,329 已知 Token，1,615,539 未知预留 Token，59 次未知用量；未核价不等于免费 |
| 历史真实 RC1 上线检查 | **未通过**，退出码 1（预期的防护结果） |
| 供应商模型、语音及 OSS 请求 | 0 |

上一轮 S1.7 另有 Vite 前端无写入构建通过、150/150 历史文件哈希一致的证据；详见 S1.7 报告。未重新进行浏览器视觉验收。综合测试是生产相关离线子集，不是仓库所有用例。测试网络保护层会拒绝未模拟的 fetch/TCP/UDP；相关回环 HTTP 与 PCM 资源用例不在该套件内。历史预算报告中 573 条有上下文样本未出现算法判定异常候选，不能推断供应商账单无异常。

### 历史 RC1 处置：封存为失败对照

| 局 | 结果 | 请求/采纳 |
| --- | --- | --- |
| 0914aa | 狼人胜 | 31/31 |
| 83ef06 | 狼人胜 | 18/16 |
| f31df1 | 未完成，p3 放逐投票断点 | 19/15 |

全批 68 次请求、62 采纳、1 次用量未知；已采纳行动 P95 30.236 秒。但第三局发生重启、手动重试、超重试限制，四票封存、一票缺失。因此不满足三局无人干预的上线门槛。历史原始请求失败与当前离线兼容判定均保留，不改局、不代投、不自动解封准入、不复活旧批次作为新上线证据。

## 3. 可复现验收

从项目根目录运行：

```sh
npm run verify:baseline
npm run verify:engineering
npm run verify:actions
npm run verify:vote -- --replay glm-air-rc1-02
npm run report:budget
npm run report:stability -- --release --batch rc1
```

前两项分别验证冻结内容和工程回归，后三类历史检查只读本机证据。历史回放缺少本地私有数据时不可重现，不能凭空补齐。最后一项当前应返回非零；不得将该退出码当成工程回归失败，也不得用它授权真实运行。全部命令均不得加 `--run`。

## 4. 基线完整性和变更管理

- `docs/p0-s1-baseline.json` 保存范围、冻结时 Git HEAD、工作树脏状态和逐文件 SHA-256；范围包含 server、shared、scripts、tests、admin、client/src 下非隐藏文件及客户端入口、依赖/编译配置、示例环境、README 和本阶段文档。生成清单自身不在哈希范围，且冻结命令拒绝覆盖已有清单。
- 本地 .env、模型连接配置、data 目录、未公开响应/凭据、Git 元数据、构建产物、独立站与公共媒体资源不归入快照。文件清单不包含私有响应正文或密钥，也不证明外部账单真实性。
- `npm run verify:baseline` 只读核验。哈希变化、新增或缺失文件返回非零；缺失根目录、清单无效等异常也失败。改动后先针对影响面回归，再以新版本记录差异和验收证据；不得直接覆盖当前清单。
- 当前工作树包含之前的多阶段开发改动，未选择提交范围；本次冻结是内容基线而非已提交 Git 版本，不进行自动 commit/tag/push。提交前需人工确认需纳入的文件。
- 未覆盖分布式多机排他、真实线路、突发断电/物理磁盘损坏、全供应商账号级费用控制、TTS 费用及视觉验收。独立探针、连接测试、独立赛后访谈不在对局预算内。本阶段不宣告真实上线通过。

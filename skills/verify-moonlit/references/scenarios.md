# 场景与用例

表中是 tests/ 下的文件名，按请求选取。用例改名时按事件名或行为搜索。新需求与下列基线不同时，按新需求验证，并指出哪些旧断言需要更新。

## 规则与信息边界

| 场景 | 优先用例 | 关键观察 |
| --- | --- | --- |
| 猎人开枪、警徽与遗言 | engine.test.ts、recovery.test.tsx | 区分被放逐者、被枪带走者和接徽者。核对任务顺序、执行者、事件次数和下一阶段。 |
| 守卫与女巫 | engine.test.ts、identity-cards.test.tsx | 白狼王板，同刀口单守可活，同守同救则死，奶穿猎人不能开枪。普通观众看不到私密死因，图鉴与判定一致。 |
| 人数优势、屠边、屠城 | victory.test.ts、engine.test.ts | 同一残局切规则。两狼一神一民仅人数优势判狼胜。一狼两民无神时仅屠边判狼胜。白狼王计狼，警徽不改阵营，双方全灭判平。 |
| 投票与视角 | engine.test.ts、vote-flow.test.ts、monologues.test.tsx、http.test.ts | 比较同一帧的普通观战、上帝视角和玩家信息包。揭票前不公开票向，警长放逐票权重 1.5。切上帝视角不改变玩家知识，内心独白不进入公开帧。 |
| AI 推理和接话 | wolf-plan.test.ts、good-read.test.ts、dialogue.test.ts、speech-review.test.ts、awareness.test.ts | 狼队计划不进好人上下文。核对发言当时可见的事件，分清转述、自述、已证实事实。真实局评价引用轮次、席位和具体原话，标明样本量。 |
| 人物、情绪和记忆 | character-engine.test.tsx、characters.test.tsx、emotion.test.tsx、lineup.test.tsx | 换座和换模型后人物身份保持一致，演示局或中止局不写长期经历，同一局不重复记忆。 |
| 恢复与回放 | recovery.test.tsx、session.test.ts、replay-chapters.test.ts、archive-store.test.ts | 暂停后恢复，检查待办任务、最后一帧、已提交发言和旧请求。不能重复落盘或提前泄露后续事件。 |

### 示例：猎人带走警长

```sh
node --import tsx --test --test-name-pattern='被放逐的猎人带走警长|旧存档在处理警徽|shot ends the game' tests/engine.test.ts
```

核对匹配到的标题，零匹配不能算通过。12 人标准局第二天，放逐 8 号猎人，开枪带走 5 号警长。对局继续时由 5 号决定警徽去向。传给 6 号则由 6 号选择方向，撕徽则跳过选方向。两条分支最终都只有 8 号发表一次遗言，再入夜。另查旧档恢复，以及开枪直接终局时跳过遗言。不要把夜间中刀的猎人套入白天放逐流程。

## 剧场与录制

| 场景 | 优先用例 | 补充实看或实听 |
| --- | --- | --- |
| 发言与预取 | speech-pipeline.test.ts、streaming.test.ts、voice-tempo.test.ts | 前一席末句进入下一席上下文，下一席草稿不提前出现。真人未提交时等待，暂停后迟到语音不串场。语音失败时字幕保留，台词只提交一次。 |
| 夜间报幕 | night-host.test.ts、score.test.ts | 核对板型、主持人口令和天亮顺序，普通观众听不到私密结果。快速夜晚与完整演出分开验。 |
| 镜头、表情和结算 | director.test.ts、stage.test.tsx、animated-bust.test.tsx、stage-show.test.tsx | 观察发言者与被点名者、双人同框、夜间闭眼、逐票揭晓、多人离席和胜方揭晓。记录遮挡、跳切、音画错位对应的事件或时间点。 |
| 官网与大厅 | hero-dither.test.ts、cast-scroll.test.ts、guide-depth.test.ts、interface.test.ts | 从首页直达观战指南，再回人物志，检查滚动是否失控。进入剧场检查日夜主题和弹窗。 |
| 视频制作室 | studio.test.ts、studio-export.test.ts | 用临时样本检查预览与导出片段的起止、音轨和字幕，避免覆盖原片。 |

如需浏览器，优先使用隔离的本地环境。开发服务会加载 .env 并使用项目 data/。可在不含私密配置和真实存档的临时副本中运行 `ARCHIVE_STORE=local npm run dev`，若 tsx 管道受限可尝试 `ARCHIVE_STORE=local node --import tsx scripts/dev.ts`。使用终端实际打印的本机地址，官网为 `/`，剧场为 `/?theater`。确认选择演示局并关闭在线配音，避免误开模型局。只关闭本次启动的服务。

录制验收按目标画幅记录从发牌到结算的实际观察。至少标出一个值得保留的片段和影响录制的问题（如有），给出时间点或轮次。没有音频证据时把听感列为未验证。演示局使用预写台词，不能据此评价真实模型的推理、争论或等待时间。

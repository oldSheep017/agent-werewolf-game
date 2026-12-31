# 当前配乐（MP3）

背景音乐默认关闭，在全局设置中开启，选「跟随对局阶段」即可自动切换。大厅、白天和夜晚沿用原配乐。固定选曲只在对局生效。切歌淡化约 0.6 秒，配音时音乐降至 32%。

- 投票和公开揭票使用 `bgm-voting.mp3`，关键票的翻牌声随画面延后。
- 好人、狼人胜利分别使用 `bgm-victory-villagers.mp3`、`bgm-victory-werewolves.mp3`。胜利曲播完转入 `bgm-review.mp3`。自动打开复盘时保留六秒庆祝，手动打开直接切换。平局和中止直接使用复盘配乐。
- 游戏音效使用发牌、翻牌、入夜、天亮、狼人行动和离席六个文件，独立于背景音乐开关。狼人的提示声跟随主持人公开行动口令或上帝视角的狼人投票，每晚一次。
- 视频制作室可以手动选择七首配乐。仅对局演出和连续回放自动触发阶段音效。

## 历史合成配乐

`day-woodland-v1.wav`（林间小调）：96 BPM，约20秒，暖色和弦与拨弦旋律。
`night-moonlight-v1.wav`（月下低语）：72 BPM，约26.67秒，低音铺底与稀疏旋律。

两段均由本项目的 `scripts/generate-music.ts` 离线合成，不使用外部歌曲、录音或采样，无需音频服务密钥。22050Hz、单声道、16-bit PCM WAV。循环尾音按周期回卷，包含轻微延迟效果；运行脚本可重现。

默认静音，由用户点击开启。开启后播放；页面隐藏时约1.5秒渐弱，昼夜变化时交叉淡入淡出。音量可调。音乐不触发任何模型请求。

`day-country-guitar-v4.wav`（西部午后）：68 BPM，约42秒，轻快的低音拨弦与少量合成口哨，原创乡村风拨弦循环，由 `scripts/generate-country-music.ts` 合成，并非真实吉他录音。
开启音乐后，对局暂停或尚未开始也会播放；页面隐藏时渐弱，回到页面后恢复。

`day-discussion-v1.wav`（白昼推理）：110 BPM、16小节、约34.9秒。本地合成拨弦、木琴和钟琴质感、低音与轻打击乐，脚本为 `scripts/generate-discussion-music.ts`；非真人乐器录音。

`day-discussion-v2.wav`：保留110 BPM、16小节律动，用柔和的合成电钢琴音色替换尖锐拨弦。

`day-discussion-v3.wav`：保留讨论版节奏，将主旋律换为柔和的合成长笛音色，并非真实乐器录音。

`day-discussion-sampled-v1.wav`：90 BPM，约42.7秒，沿用讨论旋律，使用 macOS 自带通用 MIDI 采样音源中的长笛、吉他和低音，不是实况演奏。生成脚本依赖 macOS 系统音源。

`day-discussion-sampled-v2.wav`：保留 90 BPM 与旋律，移除长笛采样，旋律改由吉他采样演奏。

## 发布格式与压缩

`client/public/audio/` 只保留浏览器实际播放的两段 **FLAC**（无损压缩，采样规格与源一致，循环无接缝）：

| 音轨 | 原始 WAV | FLAC | 缩减 |
| --- | --- | --- | --- |
| 白昼推理 `day-discussion-sampled-v2` | 7.18 MB | 2.47 MB | 65.5% |
| 月下低语 `night-moonlight-v1` | 1.12 MB | 206 KB | 82.0% |

原始 WAV 全部移到 `assets/audio-wav/`，该目录不在 `client/public/` 下，因此不会被 Vite 整体复制进 `dist/`；四个 `scripts/generate-*-music.ts` 的输出路径也已同步改到该目录。此前 `dist/audio/` 有 11 个 WAV 共 63 MB，其中 9 个从未被前端引用，现在发布产物只有约 2.7 MB。

复现压缩（依赖 macOS 自带 `afconvert`，无需第三方编码器或联网）：

```sh
npx tsx scripts/compress-audio.ts          # FLAC，默认，无损
npx tsx scripts/compress-audio.ts --aac    # AAC/M4A 64kbps，约 0.4 MB
```

AAC 更小但**有损**：编码器会引入 priming/padding，循环回卷时可能出现微小间隙；若切到 AAC，需把 `client/src/TheatreMusic.tsx` 中的扩展名改成 `.m4a`（`scripts/dev.ts` 已提供 `audio/mp4` 响应类型）。FLAC 在 Chrome 56+、Firefox 51+、Safari 11+ 原生支持，本项目只在 macOS 本机播放，默认选无损。音乐仍由用户点击开启、默认静音，不触发任何模型请求。

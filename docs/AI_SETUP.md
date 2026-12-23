# MuseFlow AI 接入与联调

## 本地验收

默认 `MUSEFLOW_MODE=mock`。工作区使用关键词和对话风格生成模拟提议，歌词使用本地模板，音频使用本地合成的六秒 WAV 旋律。模拟音频用于检查任务、播放器、下载和权限。它不会朗读文本、模仿真人或为原唱换声。

运行 `pnpm exec vitest run --config vitest.config.ts tests/unit/ai-studio.test.ts` 可离线验证工具选择、Qwen 结构化响应、CosyVoice 消息顺序、任务恢复、克隆与删除、翻唱音色限制和缺失配置。测试替换了网络传输，无法证明服务账号可用、音质达标或已完成外部删除。

## 服务端配置

本阶段保持模拟模式。获得预算、服务权限和授权样本后，才在服务端环境中设置以下参数并重启。切换模式或账户前先核对未完成任务和克隆档案，保留原服务的可用凭据以完成删除。密钥和授权录音不要提交到仓库。

| 环境变量 | 用途 |
| --- | --- |
| `MUSEFLOW_MODE` | `real` 会调用真实服务，包含生成提议所需的模型请求。服务失败不会回退到模拟结果。 |
| `DASHSCOPE_API_KEY` | 北京地域百炼密钥，需有文本、语音合成和音色复刻权限。 |
| `DASHSCOPE_WORKSPACE_ID` | 百炼北京业务空间 ID。未提供时使用传统域名 `dashscope.aliyuncs.com`，仅适用于仍能访问此入口的账户。 |
| `DASHSCOPE_TEXT_MODEL` | 默认 `qwen-plus`，需支持指定工具调用和非思考模式。 |
| `DASHSCOPE_TTS_MODEL`、`DASHSCOPE_VOICE` | 默认 `cosyvoice-v3-flash` 和 `longanyang`。复刻与复用时需采用同一模型。 |
| `FAL_KEY` | fal 服务密钥，供 MiniMax Music 2.6 生成歌曲。 |
| `KITS_API_KEY`、`KITS_VOICE_ID` | Kits API 密钥及已许可的数字音色 ID。CosyVoice 的音色 ID 不可用于此接口。 |
| `KITS_MEDIA_HOST` | 如果服务商返回其他签名下载域名，核实后加入具体主机名，多个以英文逗号分隔。默认只接受 Kits、Arpeggi、S3 及 Google Storage 的指定域名，禁用重定向。 |

## 后续真实联调清单

1. [百炼工具调用](https://help.aliyun.com/zh/model-studio/qwen-function-calling)接收本轮请求及上游提供的对话历史。确认模型返回的提议可审阅，未确认前不执行生成工具。生成歌词后检查语言、段落和作品归档。
2. [fal 歌曲接口](https://fal.ai/models/fal-ai/minimax-music/v2.6/api)接收歌词和描述。检查输出有伴奏和演唱。用同一 [队列任务 ID](https://docs.fal.ai/model-apis/model-endpoints/queue) 查询时不重复提交。
3. [CosyVoice 合成](https://help.aliyun.com/zh/model-studio/cosyvoice-websocket-api)接收朗读文本。验证预置音色后，用明确授权的清晰单人录音测试[音色复刻](https://help.aliyun.com/zh/model-studio/voice-clone-design-http-api)。录音以 Base64 直接传给百炼，检查试听、复用、停止授权与供应商删除结果。
4. [Kits 歌声转换](https://docs.kits.ai/api-reference/introduction/quick-start)接收授权原唱音频和平台配置的音色 ID。建议使用干净的原唱人声轨，比较前后旋律、节奏和音色。如[返回结果](https://docs.kits.ai/api-reference/types-limits/inference-job)含重新混音的音频则优先使用，否则保存转换后的人声。
5. 对照服务商账单和平台积分流水，分别记录用量、费用与结果。远程超时、失联或交付状态不明时，先核查任务 ID、音色 ID 和供应商记录，不能靠重复提交来判断成功与否。

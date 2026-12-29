# MuseFlow AI 接入与联调

## 本地验收

默认 `MUSEFLOW_MODE=mock`。工作区使用关键词和对话风格生成模拟提议，歌词使用本地模板，音频使用本地合成的六秒 WAV 旋律。模拟音频用于检查任务、播放器、下载和权限。它不会朗读文本、模仿真人或为原唱换声。

运行 `pnpm exec vitest run --config vitest.config.ts tests/unit/ai-studio.test.ts` 可离线验证工具选择、Qwen 结构化响应、CosyVoice 消息顺序、任务恢复、克隆与删除、翻唱音色限制和缺失配置。测试替换了网络传输，无法证明服务账号可用、音质达标或已完成外部删除。

## 使用 OpenRouter 和 Hugging Face

pnpm dev 和 pnpm start 会使用启动进程的 HTTP_PROXY、HTTPS_PROXY 和 NO_PROXY。使用本机代理时，请在启动前将 NO_PROXY 设为 localhost,127.0.0.1,::1，确保本地文本接口直连。修改代理环境变量后重启服务。未设置代理时默认直连。

将下面的变量合并到服务端 .env，保留数据库、登录和存储配置，填好密钥后重启 pnpm dev。生产环境需要先重新构建。新模板预选这组音频适配器，已有部署未设置选择项时仍使用 fal、百炼和 Kits。mock 模式忽略所有外部路由。

```dotenv
MUSEFLOW_MODE=real
MUSIC_PROVIDER=openrouter
SPEECH_PROVIDER=openrouter
CLONE_PROVIDER=openrouter
COVER_PROVIDER=huggingface
OPENROUTER_API_KEY=
OPENROUTER_MUSIC_MODEL=google/lyria-4
OPENROUTER_TTS_MODEL=fish-audio/s3-pro:free
OPENROUTER_CLONE_MODEL=fish-audio/s3-pro:free
HF_TOKEN=
```

手动选择工具可直接测试音频，Agent 自动选择和写词共用文本模型。设置 LLM_BASE_URL（例如 http://127.0.0.1:8317/v1）、LLM_API_KEY 和 LLM_MODEL 即可使用支持指定工具调用的 OpenAI 兼容接口。留空 LLM_BASE_URL 时沿用百炼。密钥仅放服务端。不要把生产录音或未经同意的素材传入第三方社区空间。

| 功能 | 可选服务商 | 验收步骤 |
| --- | --- | --- |
| 朗读 | SPEECH_PROVIDER 为 openrouter 或 dashscope | 先用短句试默认声音。OPENROUTER_VOICE 可填写模型支持的音色 ID。 |
| 复刻 | CLONE_PROVIDER 为 openrouter 或 dashscope，留空沿用朗读服务商 | 选择授权的短录音，试听后选该音色朗读。复用时走复刻服务商。OpenRouter 每次都接收原始样本，平台只保留本地关联，删除或撤销后不能再使用该档案。 |
| 翻唱 | COVER_PROVIDER 为 huggingface 或 kits | Seed-VC 选择干净的原唱人声轨，再上传目标音色录音。确认两份录音的授权后提交。交付转换的人声，不做伴奏分离与混音。HF_TOKEN 建议使用最小权限的个人令牌。社区空间可能休眠、排队或超额。 |
| 歌曲 | MUSIC_PROVIDER 为 openrouter 或 fal | 最后测试。Lyria 4 会产生费用，确认报价前核对模型价格。可关联已有歌词。 |

免费模型失败不会自动改用付费模型。切换到付费语音需显式修改对应模型名为 fish-audio/s3-pro。更换提供商或模型前先处理未完成任务。旧音色绑定原复刻服务和模型，恢复原配置后才能继续复用。OpenRouter 流式请求中断后需核对用量，Seed-VC 已保存事件 ID 时只尝试获取原任务结果，事件过期后需要人工核对。

[OpenRouter 密钥](https://openrouter.ai/keys) · [Lyria 4](https://openrouter.ai/google/lyria-4) · [语音与参考录音](https://openrouter.ai/docs/guides/overview/multimodal/tts) · [Hugging Face 令牌](https://huggingface.co/settings/tokens) · [Seed-VC 空间](https://huggingface.co/spaces/Plachta/Seed-VC)

### 新增适配器

在 server/services/ai 下实现 Adapter.run，在 adapters.ts 按工具注册稳定的服务及模型标识、所需密钥、授权提示与处理函数。异步任务首次接受时调用 save 保存 ID，恢复时只查询已有任务。需要参考录音的翻唱使用 sample，依赖原始样本的复刻使用 profile 并实现 reuse。新增持久远端音色服务时同时扩展 discardVoice 清理逻辑。用 tests/unit/audio-adapters.test.ts 验证网络契约，隔离库测试见 tests/unit/audio-worker.test.ts。

## 原有服务端配置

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

# MuseFlow 接口契约

工作区使用同源 HTTP 接口。请求中的用户身份来自 Better Auth 会话，服务端决定权限、价格和任务状态。字段定义见 [StudioState、Proposal 和 Action](../shared/contracts/studio.ts)。

## 路由目录

| 方法与路径 | 用途 |
| --- | --- |
| `GET /api/v1/health` | 检查 Web 进程，返回 `{"status":"ok","service":"web"}` |
| `POST /api/auth/sign-up/email` | 使用 name、email、password 注册 |
| `POST /api/auth/sign-in/email`、`POST /api/auth/sign-out` | 登录、注销 |
| `GET /api/studio` | 登录后返回工作区快照，未登录时返回 204 |
| `POST /api/studio` | 提交 JSON 动作，成功后重新读取快照 |
| `POST /api/upload` | 使用 multipart 提交 file 和 kind，返回素材 id |
| `GET /api/assets/:id` | 按归属和授权读取文件，支持 Range。追加 `?download=1` 下载 |
| `GET /api/inspiration/:id` | 试听站内原创旋律，id 来自推荐条目 |

## 关键数据结构

快照包含当前用户、运行模式、工具价格、会话、消息、任务、作品、推荐和钱包。只有管理员会收到 admin 数据。列表筛选在客户端完成。素材上传类型和大小限制见[运行说明](STUDIO.md#实现边界)。

| action | 关键参数和行为 |
| --- | --- |
| chat | prompt 必填。可选 conversationId、tool、style、sourceId、voiceId、consent。返回 conversationId |
| confirm / cancel | confirm 的 id 是报价编号，cancel 的 id 是排队任务编号 |
| favorite / personalize | 按 id 切换作品或灵感收藏，或用 enabled 开关个性化 |
| rename / cover | 用 id 和 title 重命名，或用音频 id 和 coverId 更换封面 |
| revoke / delete | 撤销声音授权或删除指定素材。外部删除待确认时返回 pending |
| admin.adjust / admin.user | 为 userId 调整指定币种的余额或启停账号。调额须传唯一 requestId |
| admin.tool / admin.grants | 更新单价和启用状态，或设置新用户赠额 |
| admin.release | 核实未交付后按任务 id 释放冻结积分。所有管理员动作都需 reason |

## 对话消息流与持久化

例如，向 `POST /api/studio` 提交下列请求。

```json
{"action":"chat","prompt":"写一段爵士歌词"}
```

1. 服务端保存会话、消息、工具提议和报价。客户端在最新快照中按 conversationId 找到对应助手消息，展示 quote.input、amount、currency 和 expiresAt。
2. 用户确认后发送 `{"action":"confirm","id":"<quote.id>"}`。报价有效期 15 分钟，调价后需重新报价。重复确认同一报价仅创建一项任务。
3. 任务由 queued 进入 running，交付后为 succeeded。明确失败或取消进入 failed 或 cancelled。unknown 保留冻结，等待核对。任务与积分规则见[账户说明](ACCOUNTS.md)。
4. 客户端按 quote.taskId 查找任务及其作品。待处理任务每 2.5 秒检查一次，快照请求未完成时跳过本轮。刷新后从数据库恢复。

常见错误包括参数错误 400、需要登录 401、权限不足 403、素材不可访问 404、报价冲突 409 及服务配置缺失 503。业务错误提示从响应的 data.message 读取。

## Provider 内部契约

[运行时适配器](../server/services/ai/index.ts)提供 plan、generate 和 deleteVoice。自动选择工具时，模型仅提出下一步。指定工具时直接进入业务校验。翻唱需要已授权的音频，克隆需要明确授权的声音样本。许可的 Kits 翻唱音色和 CosyVoice 克隆档案不可混用。

外部任务编号持久化后可用于恢复查询。模式、模型和凭据由服务端配置，见 [AI 接入](AI_SETUP.md)。[MF-03 端口样例](PROVIDER_CONTRACT.md)保留在测试目录，用于检验能力、错误分类和路由规则。

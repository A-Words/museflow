# 创作与积分流程

[创作接口](API_CONTRACT.md)负责提议和确认，[任务执行器](../server/services/studio/worker.ts)负责交付。模型没有直接修改余额或授权的权限。

## 主流程

```mermaid
sequenceDiagram
    actor User as 创作者
    participant API as 工作区接口
    participant DB as PostgreSQL
    participant Worker as 任务执行器
    participant AI as AI 适配器
    User->>API: 提交创作要求
    API->>DB: 保存消息、工具提议和报价
    API-->>User: 返回会话编号，刷新后展示报价
    User->>API: 确认报价编号
    API->>DB: 校验、创建任务并冻结积分（同一事务）
    Worker->>DB: 领取任务，复核权限并更新执行版本
    Worker->>AI: 发起生成或恢复外部任务
    AI-->>Worker: 返回结果
    Worker->>DB: 校验执行权，写入作品和积分结算
    User->>API: 刷新快照查看结果
```

## Agent 步骤

自动模式依据当前要求和最近的对话生成一项工具提议。直接选定工具时跳过模型规划。服务端校验素材归属、授权、工具状态与单价。配乐未指定歌词时可以沿用当前会话最近的可用歌词。

输入变化需重新报价。确认时锁定报价行，若已存在对应任务就复用原结果。报价过期、价格版本改变或服务配置不匹配时拒绝确认。

## 任务状态

```mermaid
stateDiagram-v2
    [*] --> queued
    queued --> running: 已冻结且检查通过
    queued --> cancelled: 取消或权限变化
    running --> succeeded: 产物已归档
    running --> failed: 明确失败
    running --> unknown: 无法确认交付
    running --> cancelled: 授权撤销
    unknown --> failed: 管理员确认未交付
    unknown --> cancelled: 授权撤销
```

## 积分状态与计算

每种积分有独立钱包：`available` 是可用余额，`held` 是冻结额，二者均为非负整数。服务端采用精确整数运算，工作区接口返回 JSON 数字。报价快照记为 `q > 0`；无需收费的规划调用不走零额冻结。

| 事件 | 前提 | 可用余额变化 | 冻结额变化 | 流水与状态 |
| --- | --- | --- | --- | --- |
| 发放/调整 | 注册赠送或管理员授权，调整后不透支且不得动用冻结额 | `+g` 或 `-g` | `0` | `grant` / `adjust`，带原因 |
| 创建任务 | 可用余额 ≥ q，报价及并发校验通过 | `-q` | `+q` | reservation=`held`，`hold` |
| 成功交付 | reservation=`held` | `0` | `-q` | reservation=`captured`，`capture` |
| 明确失败/取消 | reservation=`held` | `+q` | `-q` | reservation=`released`，`release` |
| 结果未知 | reservation=`held` | `0` | `0` | 保持冻结，记录核对事件 |

结算使用确认时冻结的金额，后续调价不影响已确认任务。交付失败时释放冻结，结果未知时等待核对。站内积分与供应商实际计费分开。

账本保留 append-only 流水，使用唯一业务操作键去重。最终动作在锁定 reservation 后从 `held` 条件更新为 `captured` 或 `released`，同一任务不得分别插入两种最终动作。管理员不能直接覆盖历史余额或删除流水；纠错通过新调整记录完成。

## 并发和崩溃恢复

- 同一报价只能建一个任务。冻结时检查可用余额，结算只接受仍处于冻结状态的记录。重复确认或重复处理终态不会再次扣费。
- 执行器只领取仍有冻结记录的任务。心跳超过两分钟未更新时，新执行器可接管，旧执行器无法提交结果或删除已接管的远端音色。
- 保存了外部任务编号时，适配器可按原编号查询。真实任务缺少编号且无法确认派发结果时转入 unknown，不重新发起生成。管理员核对后才能手动释放积分。

## 声音授权撤销与删除

翻唱和克隆需要已授权的源音频。克隆音色可用于同服务的语音合成。撤销后，平台保留作品和流水记录，禁止关联音频播放、下载和复用，取消相关未交付任务并释放积分。

删除档案时先停止本地访问。外部删除未确认前显示等待删除。共享样本和失败克隆的处理见[声音清理与恢复](STUDIO.md#声音清理与恢复)。

## 完成证据

一次真实创作至少保存脱敏的 `conversationId`、`toolCallId`、`taskId`、Provider 标识/请求 ID、状态事件、产物元数据和积分流水关联。日志不保存密钥、完整私人音频或未必要的文本。Mock 保存 `sourceMode=mock`，界面与验收报告都显式标记，不能混入真实服务成功率。

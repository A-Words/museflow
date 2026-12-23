# MuseFlow 系统架构

## 技术选型与待定项

| 层 | 当前实现 |
| --- | --- |
| Web | 单个 Nuxt 4 应用，TypeScript、Vue、Nuxt UI 和 Tailwind CSS |
| 接口 | Nitro 同源 API，Better Auth 数据库会话，Zod 校验 |
| Agent | AI SDK 生成结构化工具提议。工作区按快照刷新，服务端确认报价后调度任务 |
| 存储 | PostgreSQL、Drizzle 迁移、pg 事务和私有本地媒体目录 |
| 任务 | Nitro 插件领取持久队列中的任务，另行重试未交付音色的清理 |
| 验证 | Vitest、Nuxt Test Utils、隔离 PostgreSQL 和本地 HTTP 冒烟脚本 |

实际部署以[运行指南](STUDIO.md)为准。切换到共享存储、外部服务账号权限及真实音质验收仍需另外验证。

## MF-04 依赖与版本核验方案

依赖版本由 [package.json](../package.json) 和锁文件确定。升级时运行[完整检查](STUDIO.md#检查命令)，重点回归注册和会话、AI SDK 工具输入、任务恢复、并发扣费、媒体读取和授权撤销。

## 设计路线与系统边界

```mermaid
flowchart LR
    User[创作者或管理员] --> Web[Nuxt 与 TypeScript 页面]
    Web --> API[Nuxt Nitro API 与身份校验]
    API --> Account[账户与权益]
    API --> Agent[Agent 编排]
    API --> Assets[作品与推荐]
    API --> Billing[报价与积分]
    Agent --> Registry[工具和授权校验]
    Registry --> Jobs[任务服务]
    Jobs --> Billing
    Account --> DB[(关系数据库)]
    Assets --> DB
    Billing --> DB
    Jobs --> DB
    Executor[Nitro 任务执行器] --> DB
    Executor --> Provider[文本 音乐 语音服务适配器]
    Provider --> External[外部 AI 服务]
    Executor --> Storage[(私有文件目录)]
    Assets --> Storage
```

外部 AI 服务不直接操作用户钱包或应用数据库。模型只输出工具建议和结构化参数；服务端负责身份、授权、额度、任务写入和产物提交。所有来自模型、上传文件及 Provider 的结果都按外部输入验证。

## 用例图

下图保留课程需求用例的 PlantUML 源码，汇入报告前请先渲染。已实现的动作见[接口契约](API_CONTRACT.md)。

```plantuml
@startuml
left to right direction
actor "访客" as Visitor
actor "创作者" as Creator
actor "管理员" as Admin
actor "AI 服务" as Provider
rectangle "MuseFlow" {
  usecase "注册与登录" as UC1
  usecase "对话创作" as UC2
  usecase "确认工具与报价" as UC3
  usecase "执行生成任务" as UC4
  usecase "查询与取消任务" as UC5
  usecase "管理与下载作品" as UC6
  usecase "查看推荐并反馈" as UC7
  usecase "查看积分与用量" as UC8
  usecase "授权与撤销声音" as UC9
  usecase "管理用户工具及权益" as UC10
  usecase "调整额度与核对异常" as UC11
  usecase "记录管理审计" as UC12
}
Visitor --> UC1
Creator --> UC1
Creator --> UC2
Creator --> UC3
Creator --> UC5
Creator --> UC6
Creator --> UC7
Creator --> UC8
Creator --> UC9
UC3 ..> UC4 : <<include>>
UC4 --> Provider
Admin --> UC10
Admin --> UC11
UC10 ..> UC12 : <<include>>
UC11 ..> UC12 : <<include>>
@enduml
```

确认并不保证执行成功；UC4 内部仍需校验报价有效期、余额和能力可用性。对话可以只做澄清而不调用生成工具，故 UC2 不必然包含收费执行。

## Agent 设计

用户可以自行指定工具，也可以交给模型选择。一次输入对应一个提议。报价、确认、执行和结果归档分别持久化，下一轮创作可引用已交付的歌词或音色。详见[对话消息流与持久化](API_CONTRACT.md#对话消息流与持久化)。

## 可切换供应商

运行时从环境配置读取模式、模型和凭据。后台可以配置工具价格与启用状态。当前不提供在线切换供应商的管理界面。更改环境前先处理在途任务和声音档案，详见[接入说明](AI_SETUP.md)。

## 推荐闭环

[推荐服务](../server/services/studio/library.ts)根据当前用户的可用作品标签、作品收藏和灵感收藏对固定素材排序。关闭个性化后恢复原顺序，具体权重见[实现边界](STUDIO.md#实现边界)。

## 文件存储约定

私有媒体目录必须位于公开静态资源目录之外。数据库记录相对文件标识。预览、下载和分段请求通过服务端校验归属与状态。删除与撤销规则见[声音清理与恢复](STUDIO.md#声音清理与恢复)。

## 部署和恢复提案

部署采用[常驻 Node 进程](STUDIO.md#单机部署)。任务执行器按版本和心跳判断执行权，已有外部编号时恢复查询。结果未知时保留冻结记录，避免重复付费。

## 建议代码布局

| 路径 | 职责 |
| --- | --- |
| `app/` | 登录、工作区、作品库、推荐、钱包及管理后台 |
| `shared/contracts/` | 工作区类型与健康检查契约 |
| `server/api/` | 身份校验、动作分发、文件和快照接口 |
| `server/services/accounts/` | 账户、计费与管理操作 |
| `server/services/ai/` | 真实适配器与本地模拟 |
| `server/services/studio/` | 报价、执行、清理、素材和推荐 |
| `server/database/` | 数据库定义和迁移 |
| `tests/` | 单元、组件、接口测试和独立契约样例 |

客户端与共享模块禁止导入服务端代码。新增依赖需检查 [ESLint 边界](../scripts/eslint-boundaries.mjs)。运行时 HTTP 参数和外部响应仍须经过校验。

## 选型参考

原选型分析参考了 [Nuxt 服务端目录](https://nuxt.com/docs/4.x/directory-structure/server)、[AI SDK Nuxt 指南](https://ai-sdk.dev/docs/getting-started/nuxt)、[ToolLoopAgent](https://ai-sdk.dev/docs/reference/ai-sdk-core/tool-loop-agent)、[PostgreSQL 行锁](https://www.postgresql.org/docs/17/explicit-locking.html)及 [LangGraph 持久化](https://docs.langchain.com/oss/javascript/langgraph/persistence)文档。初始化时按选定版本复核；这些资料不能代替本项目的兼容性和恢复测试。

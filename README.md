# MuseFlow

MuseFlow 是《软件工程课程设计》课题十二「AI音乐创作SaaS平台系统」的协作仓库。项目围绕对话式音乐创作、个性化推荐、生成物管理和用户双积分计费展开。

[启动与验收指南](docs/STUDIO.md) · [账户和管理员](docs/ACCOUNTS.md) · [AI 服务接入](docs/AI_SETUP.md)

应用支持对话创作、双积分结算、声音授权、作品归档、个性化推荐和管理后台。默认使用本地模拟 AI，账户、权限、存储和积分使用真实应用逻辑。外部服务尚待付费联调。

## 快速启动

使用 Node.js 24.11 以上的 24.x 版本、pnpm 12.5.1 和 PostgreSQL 16 或 17。首次运行请按[本机启动](docs/STUDIO.md#本机启动)准备空库、私有媒体目录和 `.env`，保留已有环境的密钥和数据。

```sh
pnpm install --frozen-lockfile
pnpm db:migrate
pnpm dev
```

打开 [MuseFlow](http://127.0.0.1:3000/) 注册即可使用。默认模拟模式不调用云端 AI。完整验证命令及单机部署步骤见[运行与验收](docs/STUDIO.md)。

## 开发与维护

| 需要了解 | 入口 |
| --- | --- |
| 服务端接口、参数及任务状态 | [接口契约](docs/API_CONTRACT.md) · [共享类型](shared/contracts/studio.ts) |
| 数据库、迁移及演示账号 | [数据库说明](docs/DATABASE.md) · [账户和计费](docs/ACCOUNTS.md) |
| 设计、数据与业务流程 | [系统架构](docs/ARCHITECTURE.md) · [数据模型](docs/DATA_MODEL.md) · [工作流](docs/WORKFLOWS.md) |
| 需求、课程材料与验收目标 | [PRD](docs/PRD.md) · [课程要求](docs/COURSE_REQUIREMENTS.md) · [测试计划](docs/TEST_PLAN.md) |
| 分支协作与任务认领 | [协作约定](CONTRIBUTING.md) · [任务索引](docs/ISSUE_BACKLOG.md) · [GitHub Issues](https://github.com/A-Words/museflow/issues) |

`prototype/` 保留独立静态原型，供界面对照使用。原型中的账号、任务和积分均为模拟数据，启动方式见[原型交接说明](docs/UI_PROTOTYPE.md)。

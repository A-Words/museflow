# MuseFlow

MuseFlow 是《软件工程课程设计》课题十二「AI音乐创作SaaS平台系统」的协作仓库。项目围绕对话式音乐创作、个性化推荐、生成物管理和用户双积分计费展开。

[启动与验收指南](docs/STUDIO.md) · [账户和管理员](docs/ACCOUNTS.md) · [AI 服务接入](docs/AI_SETUP.md)

应用支持对话创作、双积分结算、声音授权、作品归档、个性化推荐和管理后台。默认使用本地模拟 AI，账户、权限、存储和积分使用真实应用逻辑。外部服务尚待付费联调。

## 评审页面原型

在仓库根目录执行 `python -m http.server 4173 --bind 127.0.0.1 --directory prototype`，浏览器打开 <http://127.0.0.1:4173/>。无需安装前端依赖，Ctrl+C 停止服务。

当前应用在 app/ 中实现。prototype/ 仅供对照设计，运行正式功能请使用下方 Nuxt 启动步骤。

原型覆盖模拟登录、创作工作区、作品库、灵感、双积分和后台。工作区通过对话、参数提议、报价、任务卡和右侧当前状态呈现完整创作流程；音频样例在结果或详情卡内试听。顶部“演示场景”可切换异常状态。所有生成、账户与积分均为本地模拟。启动、素材、接口映射、实际检查及限制见 [UI 原型交接说明](docs/UI_PROTOTYPE.md)。样例音频元数据、加载和下载已验证，可听播放仍需外部浏览器复核；这些检查不能视为真实 Provider 验收。

MF-02 的本地原型与说明已具备评审条件；完成验收要求包括关联 PR、另一成员评审和合并证据，满足这些要求后方可标记为“已完成”。

## 从这里开始

| 文档 | 解决的问题 |
| --- | --- |
| [产品需求 PRD](docs/PRD.md) | 给谁用，做什么，首轮做多少，如何验收 |
| [系统架构与技术选型](docs/ARCHITECTURE.md) | 已确认与待定选型、Agent 方案、模块职责和部署设计 |
| [数据模型与字典](docs/DATA_MODEL.md) | 核心实体、关系、约束、索引及数据生命周期 |
| [创作与积分流程](docs/WORKFLOWS.md) | Agent 如何调用工具，异步任务和积分怎样保持一致 |
| [接口契约草案](docs/API_CONTRACT.md) | 前后端、Agent、任务服务如何协作 |
| [测试与验收计划](docs/TEST_PLAN.md) | 功能、隔离、故障、推荐和计费需要什么证据 |
| [可认领 Issue 清单](docs/ISSUE_BACKLOG.md) | 推进阶段，每项的范围、依赖、验收条件和完成证据 |
| [协作约定与模板](CONTRIBUTING.md) | 认领、分支、Issue/PR 模板、评审与文档变更规则 |
| [课程要求与交付清单](docs/COURSE_REQUIREMENTS.md) | 原始要求、追踪矩阵和最终材料检查，提交准备时查阅 |

开工先读 PRD、架构和 Issue 清单；开始某个模块前，再查对应的数据模型、接口、流程和验收条目。日常直接维护这些文档，设计讨论和变更理由记录在 Issue/PR。

## 开始协作

协作仓库为公开的 [A-Words/museflow](https://github.com/A-Words/museflow)，文档基线维护在 `main`，已准备忽略规则及文本换行约定。21 项任务已发布到 [GitHub Issues](https://github.com/A-Words/museflow/issues)，成员在那里认领和更新进度；[任务索引](docs/ISSUE_BACKLOG.md#issue-索引)记录实际链接及依赖，`MF-xx` 不代表远端 Issue 编号。

```sh
git clone https://github.com/A-Words/museflow.git
cd museflow
```

运行要求：Node.js 24 LTS（最低 24.11，具体版本见 `.node-version`）、pnpm 12.5.1、PostgreSQL 16 或 17。安装与启动步骤如下。

```sh
pnpm install --frozen-lockfile
```

复制根目录 `.env.example` 为 `.env`，填写 `NUXT_DATABASE_URL`；`NUXT_STORAGE_ROOT` 设置为私有绝对路径（例如仓库根目录下的 `storage`）。不得放在 `public`、静态原型或公开托管目录。配置示例中的数据库用户和密码仅是本地样例，请按自己的数据库修改。生产环境通过进程环境变量或显式 `--env-file` 注入配置；Nuxt 构建产物不会自动读取开发用 `.env`。

按[启动指南](docs/STUDIO.md)填写 BETTER_AUTH_SECRET 和 BETTER_AUTH_URL，迁移数据库后启动开发服务。

```sh
pnpm db:migrate
pnpm dev
```

Web 默认监听 http://127.0.0.1:3000，注册即可进入工作区。后台队列由 Nitro 插件处理，任务持久化到 PostgreSQL。

运行中空闲数据库连接断开时，连接池记录固定的脱敏错误，由 pg 移除损坏连接，后续查询按需重新建连；不会自动重放查询或任务。执行中的查询失败仍由调用方处理。

项目根目录就是 Nuxt 根目录：`app/` 放页面和组件，`server/` 放 Nitro API、服务和数据库连接，`shared/` 放前后端共用的纯代码。没有多包 workspace；`pnpm-workspace.yaml` 仅保留 pnpm 12 的安装策略配置。

```sh
pnpm typecheck
pnpm lint
pnpm test
pnpm test:integration
pnpm build
pnpm start
```

`test` 覆盖单元、SDK 兼容性与 Nuxt 组件，`test:integration` 使用 Nuxt Test Utils 验证真实 SSR/API（无需数据库或浏览器）。`test:db` 必须另行配置：在根目录 `.env` 中填写指向隔离测试数据库的 `TEST_DATABASE_URL`，再运行 `pnpm test:db`。缺少配置或连接失败均返回非零退出码，不静默跳过。构建和常规测试不需要真实 Provider 凭据。

MF-05 已提供 Drizzle schema、首个 SQL 迁移和可重复执行的演示种子。新库与升级运行 `pnpm db:migrate`；迁移、演示账号和数据库验收步骤见[数据库基线与迁移](docs/DATABASE.md)。

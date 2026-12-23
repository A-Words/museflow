# MuseFlow 运行与验收

## 本机启动

使用 Node.js 24.11 以上的 24.x 版本和 pnpm 12.5.1。以下命令从仓库根目录运行。已有 PostgreSQL 的环境可以自行建空库，跳过容器命令。本次在 PostgreSQL 16 验证，原数据库设计基线为 17。

```powershell
pnpm install --frozen-lockfile
docker run -d --name museflow-pg -p 127.0.0.1:5432:5432 -e POSTGRES_USER=museflow -e POSTGRES_PASSWORD=museflow_local -e POSTGRES_DB=museflow -v museflow-data:/var/lib/postgresql/data postgres:16-alpine
# 等待 pg_isready 返回 accepting connections
docker exec museflow-pg pg_isready -U museflow
docker exec museflow-pg createdb -U museflow museflow_test
if (!(Test-Path .env)) { Copy-Item .env.example .env }
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

将最后一条命令生成的值写入本机 `BETTER_AUTH_SECRET`，将 `NUXT_STORAGE_ROOT` 设置成私有目录的绝对路径，例如仓库下的 `.data/media`。示例密码仅用于回环地址下的开发容器。已有配置时保留自己的连接信息和密钥。核对 `BETTER_AUTH_URL` 和浏览器的协议、主机、端口完全一致。

```sh
pnpm db:migrate
pnpm dev
```

访问 [本地工作区](http://127.0.0.1:3000/)，注册后每类积分默认 100。要使用后台，核对自己注册的邮箱后，按[管理员创建步骤](ACCOUNTS.md)运行本地授权脚本。可选演示种子见[数据库说明](DATABASE.md)。所有 AI 工具默认走本地模拟，真实接入参数和逐项验收见 [AI 服务联调](AI_SETUP.md)。

## 验收示例

1. 输入“写一段爵士歌词”，确认 2 分报价。选择交付的歌词继续谱曲，确认 10 分报价。刷新后能找到历史消息、歌词、音频和默认封面。更换封面并分别下载。模拟音频是一段合成旋律。
2. 在作品库按风格、日期、类型、状态、关键词和收藏筛选。收藏爵士作品或灵感后观察爵士素材的排序。关闭个性化后恢复固定顺序。换账号访问上个账号的作品链接应被拒绝。
3. 仅用获准素材测试克隆和翻唱。用克隆档案合成语音，再撤销该档案，原有衍生音频及其下载链接应失效，记录和积分流水保留。已下载的外部副本无法收回。
4. 管理员可在后台启停工具和用户，调整赠额、单价和余额，审查异常任务。改价使未确认的旧报价失效。已确认任务按快照结算。管理员核对未知结果时须先向供应商确认未交付，再填写原因释放冻结积分。

## 实现边界

界面和接口共享 [StudioState 与 Action](../shared/contracts/studio.ts)。Better Auth 处理 `/api/auth/*`。登录后 `GET /api/studio` 返回当前用户的工作区快照，未登录返回 204。`POST /api/studio` 处理创作、确认、收藏、授权和后台操作。会话历史、任务、积分、偏好都保存在 PostgreSQL。当前实现适合课程演示及小规模单机使用，快照随作品数量增长。

- **创作**。Agent 根据历史提议一个工具，用户可直接指定。每一步单独确认。报价保留 15 分钟，确认时检查版本、归属和授权。锁定报价及钱包，创建任务和冻结记录。相同报价并发确认只生成一个任务。
- **执行**。Nitro 插件轮询持久队列，每个实例同时执行一个任务。只领取仍有冻结记录的任务，执行前重新检查账户、素材和工具。心跳中断两分钟后，已有外部编号的任务可恢复查询。无法判断是否已发送的真实请求进入人工核对。撤销会使在途结果无法交付，外部服务可能继续处理。平台不会盲目重发付费请求。
- **文件**。`POST /api/upload` 接收 multipart 的 file 和 kind。支持 5 MB 以内的 PNG、JPEG、WebP 封面和 25 MB 以内的 WAV、MP3、FLAC 音频。默认唱片封面由本地代码生成，上传不接受 SVG。私有文件在 `GET /api/assets/:id` 逐次检查权限，支持 Range 和 `?download=1`。外部声音删除未确认时保留待删除记录，可在作品库重试。
- **推荐**。八段站内合成旋律与灵感描述组成固定候选集。按风格累计创作权重，普通作品计 1，收藏作品计 4，收藏灵感计 3。仅使用当前用户可用的作品，得分相同保留原顺序。关闭个性化时全部按初始顺序。没有跨用户共享私人素材。

## 声音清理与恢复

克隆服务返回的音色编号在试听之前写入数据库。若任务结果未知、失败或取消，且从未交付声音档案，后台每 15 秒从当前模式和模型中领取一项清理任务。删除失败时保留编号，至少五分钟后重试。重启后仍会继续。清理与积分核对独立，管理员释放积分不会取消清理。未收到或未能保存供应商编号时，需要在服务商侧人工核对。

任务被接管后，原执行器只能回收自己的本地临时文件。已交付的音色由用户在作品库删除。多个档案共享样本时，只有删除最后一个档案且没有其他待处理克隆任务时，才会连同原始样本一起删除。

## 检查命令

```powershell
pnpm lint
pnpm typecheck
pnpm test:db
$env:RUN_ACCOUNTS_DB='1'
node --env-file=.env node_modules/vitest/vitest.mjs run --config vitest.config.ts
Remove-Item Env:RUN_ACCOUNTS_DB
pnpm test
pnpm test:integration
```

先迁移隔离测试库再开启数据库测试。应用另开一个终端运行。以下冒烟检查仅用于本地模拟实例，会创建随机验收账号和作品，账户脚本会临时调价并恢复。请依次执行。

```powershell
$env:RUN_ACCOUNTS_SMOKE='1'
pnpm exec tsx --env-file=.env scripts/smoke-accounts.ts
$env:RUN_STUDIO_SMOKE='1'
pnpm exec tsx --env-file=.env scripts/smoke-studio.ts
```

## 单机部署

先备份 PostgreSQL 与私有媒体目录，使用独立密钥和数据库账户，设置实际外部 HTTPS 源为 `BETTER_AUTH_URL`，停用演示种子。运行 `pnpm db:migrate`、`pnpm build`、`pnpm start`。Node 服务需要保持运行以消费队列。反向代理应转发原始 Host、协议和 Range，限制请求体大小，禁止缓存身份接口和私人作品。健康探针 `/api/v1/health` 仅反映 Web 进程，另行检查数据库和存储读写。当前媒体保存在本地，部署多实例前需提供共享存储。服务版本切换前核对在途任务，回滚时保持数据库与文件快照一致。

## 本次本地验证记录

在 Windows、Node 24.22.3、pnpm 12.5.1 和 PostgreSQL 16 下完成迁移、类型检查、Lint、生产构建和数据库约束检查。开启隔离库测试后通过 128 项单元及数据库测试、3 项 Nuxt 组件测试和 3 项 HTTP 集成测试。浏览器完成注册、歌词生成、刷新恢复、配乐和静音播放，另检查了 390 像素宽的工作区。

另在临时空库连续运行两次演示种子，确认三名用户、六个钱包、六条赠送记录和五项工具，供应商配置表为空。

使用生产构建执行五工具模拟验收，覆盖双重确认、余额与流水、推荐顺序、封面替换、分段读取、跨账号隔离、授权撤销及删除。管理员 HTTP 脚本另验证了登录注销、越权拒绝、调价恢复、幂等调额和账户停用。未发起付费调用，真实模型、外部删除和服务商计费尚未实测。

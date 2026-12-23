# 账户、双积分与后台验收

## 启动前

1. 迁移 PostgreSQL 后，在本地 `.env` 设置 `BETTER_AUTH_SECRET` 和 `BETTER_AUTH_URL`。用 `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` 生成独立密钥。URL 填浏览器实际访问的源，例如 `http://127.0.0.1:3000`。生产环境使用 HTTPS。
2. 在工作区注册，密码至少 8 个字符。注册后默认身份为创作者。确认邮箱对应本人后，由数据库操作员运行 `pnpm exec tsx --env-file=.env scripts/admin.ts user@example.com "首次配置管理员"`。刷新页面查看管理后台。账号提升会写审计记录。
3. 演示环境可另用 `pnpm db:seed` 初始创建两位创作者与一位管理员。每个新演示账户获得两类各 100 分，重复执行保留已有账号和余额。不要在公开环境启用演示口令。

## 业务规则

- Better Auth 使用数据库会话。服务端逐次查询账户状态和角色。停用用户会注销其会话，管理员无法停用自己。
- 注册时每类赠送 100 分，管理员可分别调整后续注册赠额。创作积分支付歌词、歌曲和翻唱，默认每次 2、10 和 15 分。语音积分支付语音合成及克隆，默认每次 5 和 20 分。
- 调价会追加新版本。积分调整需要非零整数、原因和唯一请求编号。重放原请求不会重复调账，负数调整不得透支可用积分。后台显示最近 100 条审计记录。
- 冻结、结算或解冻与任务状态在同一事务内更新。未知结果暂时保留冻结。消费成功只减少冻结额，失败解冻时恢复可用余额。积分流水只允许追加。

## 可重复验证

默认单元测试只验证命令结构。以下 PowerShell 命令按需运行数据库与 HTTP 测试。数据库测试使用已迁移、默认赠额为 100 的独立测试库。HTTP 测试使用已启动的本地模拟服务及其本地开发库，运行时暂停其他管理员改价。两项测试都会留下随机测试账户及流水，HTTP 测试结束后停用这两个测试账户，并将歌词价格复原为运行前的值。

```powershell
pnpm test:db
$env:RUN_ACCOUNTS_DB = '1'
node --env-file=.env node_modules/vitest/vitest.mjs run tests/unit/accounts.test.ts
$env:RUN_ACCOUNTS_SMOKE = '1'
pnpm exec tsx --env-file=.env scripts/smoke-accounts.ts
```

数据库测试并发冻结两笔各 80 分，确认只有一笔成功，再验证重复释放和重复结算。HTTP 测试覆盖注册登录、注销、管理员隔离、调价、幂等调整和停用后的访问限制。

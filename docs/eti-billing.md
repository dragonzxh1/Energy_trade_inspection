# ETI Stripe 账户隔离和验收

ETI 只接入自己的 Stripe 账户。新环境默认关闭收款。缺少配置、账户归属不匹配、模式或目录校验失败时，结账不会跳往外部应用。已有授权和未归属的历史 Stripe 编号保持原样。

## 账户与环境

1. 在 [Stripe 账户切换器](https://docs.stripe.com/get-started/account/multiple-accounts) 创建 ETI 独立账户，用 ETI 自己的业务资料完成验证。确认账户主体、收据名称、对账描述及结算银行。在该账户下使用独立的[测试沙盒](https://docs.stripe.com/sandboxes)。若已有其他应用，不能复制其价格、客户、签名密钥或登录配置。
2. 在各自环境分别建立两档按月订阅。Starter 为 USD 99.00，Professional 为 USD 299.00。每个 Price 的 metadata 包含 `eti_app=etiverify`，以及对应的 `eti_plan=starter` 或 `eti_plan=professional`。使用固定单价、每月一次、licensed、每单一份。当前流程没有年付、免费试用、优惠码或自助换档。Stripe 可能显示本地折算价，验收以对应订单、价格及实际美元发票为准。
3. 为 ETI 创建专属 Billing Portal Configuration，metadata 包含 `eti_app=etiverify`。允许查看历史发票、更换支付方式和到期取消。关闭门户自助更换订阅档位。请使用 Stripe Dashboard 或受限 API 凭证设置相关字段，妥善保管凭证。
4. 配置仅当前账户的快照事件。正式回调目标为 `https://etiverify.com/api/stripe/webhook`。本机沙盒可使用只绑定该沙盒的 Stripe CLI 转发到本机，签名密钥取自该监听器。监听器与正式端点的签名密钥不可混用。

```text
checkout.session.completed
checkout.session.async_payment_succeeded
customer.subscription.created
customer.subscription.updated
customer.subscription.deleted
customer.subscription.paused
customer.subscription.resumed
invoice.paid
invoice.payment_failed
```

## 仅在服务端配置

| 变量 | 要求 |
| --- | --- |
| `ETI_STRIPE_MODE` | `disabled` 为默认值。测试选 `sandbox`，独立正式账户启用后才设置 `live`。 |
| `ETI_STRIPE_ACCOUNT_ID` | 对应沙盒或独立正式账户的 ID。应用按密钥查询其所属账户并核对。 |
| `ETI_STRIPE_SECRET_KEY` | 对应模式的服务端凭据。临时沙盒凭证只允许用于沙盒。 |
| `ETI_STRIPE_WEBHOOK_SECRET` | 本次 CLI 监听或该环境独有的签名密钥。 |
| `ETI_STRIPE_PRICE_STARTER`、`ETI_STRIPE_PRICE_PROFESSIONAL` | 两个不同的 Price ID。 |
| `ETI_STRIPE_PORTAL_CONFIGURATION` | 该账户独有的门户配置 ID。 |
| `NEXT_PUBLIC_APP_URL` | 沙盒仅允许本机 HTTP，正式只允许 `https://etiverify.com`。 |
| `DATABASE_URL` | 沙盒仅接受回环地址、无查询参数的 `eti_billing_test` 或 `eti_billing_sandbox`。正式使用生产库。 |

原 `STRIPE_*` 和 `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` 不再作为 ETI 配置来源。托管支付由服务端返回跳转地址。不要把 API 密钥、签名密钥、领取链接、带凭证的结账地址、原始回调或访问令牌写入仓库、终端输出或聊天。

## 可重复的本机验收

在干净的发布检出中使用 Node 22.22 或 24 和本机独立 PostgreSQL 16。无需导入生产数据或真实 Stripe 密钥。将 `DATABASE_URL` 指向仅限测试的 `127.0.0.1` 数据库 `eti_billing_test`，准备临时 `AUTH_SECRET` 和本机构建参数。HTTP 测试启动独立的 Next.js 子进程，拒绝带 `.env*` 运行时配置的检出。

```sh
node scripts/migrate.mjs
npm run type-check
npm run test:billing
npm run build -- --webpack
npm run test:billing:http
```

第一组以官方 SDK 和本机响应测试签名、错账户、错价格、未付款、重复事件、乱序事件、续费、失败、到期和取消。第二组经过真实 HTTP 接口、密码登录与数据库会话，核对用户、管理员套餐和额度。测试适配器只在测试子进程中加载，正式服务不提供更改 Stripe API 地址的配置。

## 接入顺序和发布检查

- [ ] 在 ETI 沙盒中用独立凭据执行只读预检。注入上述变量后执行 `npm run billing:check`。它只核验账户、价格和门户，不创建交易。关闭或缺项时返回非零。
- [ ] 本机沙盒使用 `eti_billing_sandbox`，使用独立的 CLI 配置转发签名回调。按[官方测试卡说明](https://docs.stripe.com/testing)验证两档支付、被拒、取消。核对 Stripe 事件、发票、ETI 套餐和额度，确认未修改手工授权。禁止在真实收款环境使用测试卡。
- [ ] 正式账户验证完成后，单独配置正式商品、价格、门户及正式事件目标。在隔离的运维进程执行只读预检，核对独立账户 ID、支付能力与收款信息。不要把测试配置改名当作正式配置。
- [ ] 经确认后切换 ETI 服务的运行时变量并重启 ETI。首笔经授权的正式交易需核对该账户下的订单、发票、回调、用户权限和对账结果。生产环境不自动发起测试扣款。

## 权限和故障排查

`users.plan` 保留为既有授权。实际权限取既有授权与当前账户、当前模式下未过期已付订阅中的较高档。管理后台能分别查看两者。手工调整不操作 Stripe 订阅。迁移 075 不复制历史客户编号。

回调先校验原始请求签名。当前订阅和最新发票用于确认支付，身份来自服务器创建的客户和订单绑定。重复事件在同一事务去重。失败续费不增加时长，过期自动失效，即时取消仅撤销对应的 ETI 订阅。返回页本身不授予权限。

收到 503 时检查该模式的账户、价格与门户配置，确认签名目标和当前发票状态。解决后可从该 Stripe 账户重发失败的事件。不要为排错改写历史授权。尚未上线收款时保持 `disabled`。正式开始收款后，关闭整个计费模块会同时停止回调并暂停读取已付权限，出现问题时可在反向代理暂时停用新结账入口，保留签名回调和账务核对。

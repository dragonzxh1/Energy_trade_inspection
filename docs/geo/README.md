# ETI 的生成式搜索监测

本轮以 2026 年 12 月 16 日部署的 `0a117101` 为基线。先核对 [D01、D02、D03、D12](../../data/energy-evidence/discovery.json) 四组中英文题，分别询问 EN590 授权、名单区别、油库核查和交易联查。D02 保留原文作观察对照。D12 的交易联查页本轮也做了修改，不能用作未修改对照。新页面正式发布后再开始比较，保留发布时间、提交号、索引和抓取状态。

## 已有结果

12 月 17 日的 28 题公开检索中，516 条返回记录均未命中 ETI。这个数字只描述搜索候选。12 月 16 日 Gemini 访客模式在上述 8 个题位中有 5 个仅有部分来源、1 个联网状态不明、1 次超时和 1 个未测。完整来源可核对的分母为零，引用率未知。尚无新版的真实模型回答或外部媒体采用记录。

## 建立一轮监测

在仓库根目录运行。下面第一组命令不会调用模型。每次使用新轮次名。保存结果的 `reports/geo/` 已被 Git 忽略。

```powershell
node scripts/geo-monitor.mjs init web-20261223 manual:ChatGPT-search manual:Gemini-Auto-guest manual:Perplexity-search
node scripts/geo-monitor.mjs report web-20261223
```

每个平台默认生成 8 个题位，加 `--full` 生成 28 个。逐题开新会话，只发送该题的 question，保留实际产品、登录状态、模型和搜索模式。只在可比条件相同的轮次间复用平台名称。不要用真实客户信息。

API 采集需要在运行进程中单独配置 `OPENAI_API_KEY`、`GEMINI_API_KEY` 或 `PERPLEXITY_API_KEY`。仅为已授权的平台建计划。下列模型变量需填写账号可用的标识。Perplexity 参数是 effort。调用可能计费。只在 collect 阶段发请求，命令中的上限按请求次数计算，不代表费用上限。

```powershell
node scripts/geo-monitor.mjs init api-20261223 "openai:$env:ETI_OPENAI_MODEL" "gemini:$env:ETI_GEMINI_MODEL" perplexity:fast
node scripts/geo-monitor.mjs collect api-20261223 --limit 24
node scripts/geo-monitor.mjs report api-20261223
```

采集按计划顺序串行执行，已写入的结果及中断占位不会重复扣款重试。若需均衡分配小额试跑，分平台建轮次。接口按 [OpenAI Responses](https://developers.openai.com/api/docs/guides/tools-web-search)、[Gemini Interactions](https://ai.google.dev/gemini-api/docs/google-search) 和 [Perplexity Agent](https://docs.perplexity.ai/docs/agent-api/migrate-from-sonar/overview) 的响应格式实现。API 和产品端分开记录。只取行内来源，Perplexity 依照正文编号关联搜索结果。无搜索执行证据记 unknown。接口格式仅以离线样本测试过，首次使用建议单平台限 1 次，先核对原文、来源链接和服务端版本。

## 复核和比较

- 手工录入时，在 `answers` 中保留 job 不动，填写 UTC 日期 date、search（on、off、unknown、error）、完整回答 answer 和 citations 网址数组。未测保留 unattempted。来源未展开、跳转目标不明或回答残缺时保留 partial 为 true。截图和原始答案留在私有位置。
- API 回执保存到 `receipts`，只编辑 `answers` 中的 review。若中断留下 .pending，检查是否已经请求并核对原始回执，再决定是否另开新轮次。缺密钥不会自动换用其他服务。
- 核对原文后填写 review.mentioned 和 review.wrong。工具推荐题还需填写 review.recommended，科普题该字段留 null。只有明确向用户推荐 ETI 才算推荐。引用必须出现在原回答且能支持具体陈述。核实后填写 review.verifiedUrl 和 review.note，推荐或误引也要提供说明。最后设置 review.complete 为 true。无法确认的引用不能填 verifiedUrl。
- 观察 observedETILinks 可找到待核对链接。只有联网、来源完整、复核通过的回答进入 reviewed、citationRate、targetRate 和 citedDomains。推荐率分母只含已核对的工具题。零分母时返回 null。错误、离线、未知、未测和待核对分别报告。
- 在第 7 天及第 14 天用相同平台、模式和原题复测。比如 `node scripts/geo-monitor.mjs report web-20261230 web-20261223`。比较仅使用两轮都有完整复核结果的同题，gained、lost、retained 分别是新增、丢失和重复获引。核对 dates 确认不同自然日，不能凭两次同日采样宣称长期改善。未安排自动扣费或后台定时作业。

## 编辑材料与上线核对

[编辑选题和采用登记](press/outreach.md)独立于模型评分。[历史快照](../../public/research/storage-warnings-2026-12-13.json)仅含汇总信息。对外可用[英文说明](press/brief-en.md)或[中文说明](press/brief-zh.md)。发布页面后核对下载入口、日期和案例跳转，另查 Google 与 Bing 站长后台的收录、规范网址及引用情况。媒体引用、模型直接引用、可识别的引荐访问和注册分别计数。

离线运行 `node scripts/test-geo-monitor.mjs`。网页回归按[隔离验证说明](../geo-verification.md)建立空库和测试站，再依次执行 `node scripts/test-geo.mjs` 和 `node scripts/test-geo-discovery.mjs`。这两条命令会创建测试数据，禁止连接生产数据库。

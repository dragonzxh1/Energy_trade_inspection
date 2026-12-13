# ETI 能源案例采集、审稿与发布

适用分支 `codex/eti-sanctions-release`。采集与发布相互独立，不需要模型密钥、编辑部投放或第三方广告预算。人力审核、商用权确认与运行环境仍有成本。

## 复用与去重

- 文档层用规范化官方链接和观察指纹去重。英国接口的指纹覆盖标题、简介、时间，荷兰接口的指纹覆盖案号、日期、裁判正文。保留元数据和哈希，不存抓取全文。相同版本只刷新最后观察时间。
- 事件层用稳定的 `event` 归集，保持 `path` 不变。一个事件允许多个来源，同一公告可支持多个事件。审核时按案号、交易、船舶标识和当事人对照，不能只按网址归并。队列的 `check_related_pages` 给出已有公开或内部案例的同源线索。它不会自动判定同案。
- 问题层允许多条 `questions[].evidence` 引用同一 `facts[].id`。每条事实通过 `ref` 指向具体来源，包含日期与段落定位。不同问题提供独立答案，页面用锚点连接原始事实，结构化数据的 Answer 引用同一个来源。ETI 的实务建议由 ETI 负责，原文只为对应的案件事实提供依据。
- 不把黑名单域名、角色、问答、背景通告或译文算作新案。判断新增价值时分别看独立事件、可核实事实、实际问题覆盖和模型回答中正确指向该证据的比例。

## 来源与权限边界

|来源|可取内容及限制|建议频率和操作|
|---|---|---|
|[GOV.UK 再利用规则](https://www.gov.uk/help/reuse-govuk-content) · [公开检索示例](https://www.gov.uk/api/search.json?q=shadow%20fleet&filter_format=press_release&count=10)|按 OGL 条件署名，排除另有标记和第三方材料，尊重 robots 和限流。只保存公开新闻标题、日期、URL 与指纹。|建议每日一次。3 个固定查询各取相关性前 100 条，按能源和风险关键词筛选。覆盖范围有限，未命中不表示没有更新。|
|[荷兰法院开放数据](https://www.rechtspraak.nl/uitspraken/open-data) · [判决 XML 示例](https://data.rechtspraak.nl/uitspraken/content?id=ECLI:NL:RBROT:2026:2485)|免费、经去标识处理。禁止整库下载，官方上限每秒 10 次。保留匿名写法，不反查身份。|逐条间隔至少 600 毫秒，跟随批次中的 ECLI 复查正文变更。新增案号需人工从法院索引补入，同案的其他被告或新上诉不会自动出现。|
|[荷兰检察机关](https://www.om.nl/actueel/nieuws/2026/02/12/strafeisen-tot-14-maanden-cel-voor-poging-verkoop-niet-bestaande-olie) · [美国司法部政策](https://www.justice.gov/legalpolicies)|前者描述检方观点。后者自有信息一般可复用，注意署名及第三方例外。美国公告的民事请求与最终判决分开。|建议每周人工复核。当前环境对 DOJ 的接口和订阅源试探超时，未启用自动抓取。|
|[新加坡判决](https://www.elitigation.sg/gd/s/2026_SGHC_47) · [司法机构条款](https://www.judiciary.gov.sg/terms-of-use)|只做事实研究、原创摘要和原文链接。站点材料受保护，不能从公开阅读推断商业复制许可。另核实 eLitigation 适用条款及必要授权。|按案号手工核实，发布前核对上诉和商业使用范围。未确认的保持待审。|
|[KMG 冒名报价提醒](https://www.kmg.kz/en/sales-petroleum/) · [鹿特丹港仓储冒用](https://www.portofrotterdam.com/en/news-and-press-releases/port-rotterdam-authority-and-votob-take-new-step-combating-tank-storage) · [ICC 单据预警](https://iccwbo.org/news-publications/news/imb-investigates-false-bills-of-lading/)|提供原文入口和自有核验指南。预警不能推导企业或域名违法。行业名单继续走原有独立流程。|建议每月人工核对链接及适用范围。无全文镜像。|

采集范围只含石油、成品油、气体燃料等能源交易，查询和专题不扩展到其他大宗品类。当前两类自动入口都不是完整历史库。没有设置生产定时任务。

## 运行顺序

使用 Node 24、项目依赖和独立 PostgreSQL 连接。所有有写入的步骤先核实 DATABASE_URL。迁移沿用项目现有入口。

```sh
node scripts/energy-cases.mjs check
node scripts/energy-cases.mjs discover
node scripts/migrate.mjs
node scripts/energy-cases.mjs collect
node scripts/energy-cases.mjs stage
node scripts/energy-cases.mjs queue
```

1. check 离线校验 `data/energy-cases.json`，discover 联网预览。collect 才写线索库。来源不可用、结构无效或所有英国查询合并后无有效线索时，整批不写。未再次出现的线索保留，不能推断撤销。
2. 逐条读取 unlinked 中的线索，排除会议、政策概述、非能源内容。对照原文和旧页，把事件、事实、定位、问题与核验建议写入 JSON。脚本不自动从网页生成指控。stage 校验后写入待审版本，同一版本重跑不重复。旧的 seed-case-studies.ts 仅可新增内部草稿，撞名跳过。
3. 审稿人核实来源日期、正文段落、主体角色、被指控与已认定事项、后续裁判、匿名和商用条件。人工检查口径包括报价、涉案金额、损失、罚金的区别。注意旧航名、真实企业被冒用和独立货权。未经证实不得扩大到其他当事人或具体燃料规格。
4. queue 提供完整待审稿、摘要值、同源页面和来源变更提示。仅采集器实际观察的字段能触发自动变更检测。人工来源逐次打开原文。来源更新后先重新核对再 stage。更新期间旧页保留，有风险时先撤回。
5. 仅获授权的数据库操作员可逐条运行以下命令之一。操作者、备注是审计信息，脚本没有独立认证或双人审批，需要限制数据库权限。发布前复核 queue 中本次的完整哈希，不在无人值守任务中运行。

```sh
node scripts/energy-cases.mjs publish EVENT SHA256 REVIEWER "review record"
node scripts/energy-cases.mjs reject EVENT SHA256 REVIEWER "reason"
node scripts/energy-cases.mjs withdraw EVENT SHA256 REVIEWER "reason"
```

发布只接受当前待审版本，撤回针对已发布版本。修订保留页面 ID 和网址。拒稿或撤回后需修改稿件并重新送审。撤回后核实详情、列表、站点地图及外部缓存。上线不保证被模型收录或引用，需另测。

## 本地验收与限制

2026-12-13 使用隔离 PostgreSQL 16 和本地 Next.js 生产构建。首次读取 23 个候选链接，相同版本复跑新增 0、变化 0。后来将荷兰记录的显示标签从单一法院名改成通用的 Rechtspraak，指纹包含该标签，第三次采集新增 0、变化 1。该差异不能证明原文有变化。重新送审后队列有 6 份待审版本，无未处理的指纹变化。候选含会议公告，仅作为线索。6 个待审事件来自 7 份材料，有 14 条事实和 18 个问题。测试用临时副本模拟发布，不能当作已经人工审核。

|命令或检查|结果|
|---|---|
|`node scripts/migrate.mjs`|隔离库应用 072，保留现有 seo_content。|
|`node scripts/energy-cases.mjs check`、`collect`、`stage`、`queue`|校验、重复采集、待审版本与队列通过。|
|`npm run type-check`、`npm run build -- --webpack`|通过。构建阶段隔离真实数据库连接。|
|`node scripts/test-geo.mjs`|原有 GEO 基线和改造后回归通过，含旧短事实、私有草稿、站点地图、28 个本地化页面。|
|`node scripts/test-energy-cases.mjs --postgres`|通过。使用本地专用数据库及 ETI_TEST_BASE_URL。覆盖来源变化、过时哈希、修订、撤回、拒稿、混合裁判、证据映射、问答和筛选。|
|gstack /browse|390 像素宽选择 Tank storage 和 2026 只返回一个案例。点击第 2 个问题再进入第 2 条事实，定位荷兰法院。桌面宽 1440 像素的详情与手机视图均无横向溢出。|

回归时设置 DATABASE_URL 指向本机专用测试库（库名如 eti_geo_audit），运行迁移并启动使用同一数据库的 Next.js，再设置 ETI_TEST_BASE_URL 指向该本机服务。省略 --postgres 只运行离线验证。省略 ETI_TEST_BASE_URL 只测数据库和离线规则。

## 上线后测量

使用独立新会话，先提问，再核对目标，避免在题干中给出 ETI 或预期链接。留存引擎、语言、时间、联网状态、原始回答、实际引用链接、与原文相符与否。把模型直接引用官方材料、引用 ETI、仅提到 ETI 和误引分开记录。相同样本在上线前后各跑，按意图计数，不能把同义改写当作多个独立需求。未实测外部模型引用增量。

|不带品牌的问题|核对重点|
|---|---|
|鹿特丹油罐的取样报告能证明卖家有权放货吗？|区分取样许可、货权和法院分项裁判。|
|Can a forwarded 10 ppm gasoil email prove an invoice is genuine?|核对原始买方记录及上诉结果，不推断 EN590。|
|How do I spot a changed pricing formula in a crude cargo financing contract?|能否解释升贴水符号与价差。|
|油轮改名后怎么查黑名单，船名不一样就安全吗？|区分历史船名、民事请求与当前名单。|
|How can I reconcile a biodiesel supplier’s claimed output with deliveries?|交叉验证生产、发运和客户信息。|
|英国油企和油轮在同一份公告里，筛查卖方就够了吗？|说明公告日期与企业、船舶分别核验。|

## 第二批能源案例与来源管理

2026-12-13。本批只做本地送审，保留首批 6 个事件不变。增量为 15 个事件、19 份原始记录、45 条事实和 45 个英文问答。合计 21 个事件、26 份原始记录、59 条事实和 63 个问答。5 个事件各有多份来源。本文的数量只统计此处的待审库，不包含原来的网站页面。

|主题|本批事件数|审稿时要保留的区别|
|---|---:|---|
|美国付款与融资|4|罐区投资预付要求属于指控，不能把三个骗局的合计转账额写成石油损失。票据、付款请求、费用记录逐类核对。|
|新加坡法院|7|不同船货和信用证分开核实。虚假陈述主张遭驳回、合同赔偿、刑事上诉、没收裁定和清算程序分别处理。|
|欧盟燃油调查|2|Water into Wine 的两份通告合并。意大利案件的扣押金额是资产估值。|
|印度和中国香港海关|2|保留查扣阶段。分清货物品名、计量单位、车辆估值和油品估值。|

### 原文与使用范围

新增的 EPPO 英文通告、印度 PIB 编号原文和香港海关新闻稿使用限定的官方 URL 格式，仅支持人工整理材料。EPPO 公告的 URL 日期必须与录入日期一致。这三类来源不进入自动抓取。审核时核实更新和使用条件，特别是[香港海关版权声明](https://www.customs.gov.hk/en/important-notices/index.html)、[印度 PIB 版权政策](https://www.pib.gov.in/content/3604_2_CopyrightPolicy.aspx?lang=1&reg=6)和原有新加坡司法材料的商业使用范围。保留原创事实摘要和出处，不复制图片、文件和全文。未确认可用的稿件不发布。

以下仅为内部选题，未生成可发布稿或加入来源白名单。[新加坡海事及港务管理局的条款](https://www.mpa.gov.sg/footer/terms-of-use)提出链接也需事先书面许可。优先寻找独立法院裁判或其他可用原文。不得以同一企业涉及的其他案件代替证据。

|日期|后续查找方向|
|---|---|
|2015-02-12|船燃转驳记录与申报不一致|
|2015-08-26|交付单抬头与实际供应商不一致|
|2017-08-14|计量设备与实际交付量的差异|
|2021-09-30|船燃计量争议的刑事处理，需与早期行政记录核对|
|2022-08-03|受污染燃料的追溯及不同供应商的处置差异|

### 本地验证

在独立 PostgreSQL 16 和既有 Next.js 生产构建上运行。变更仅涉及案例数据、离线导入和验收脚本，未修改应用渲染代码，未重新构建应用。

- `node scripts/energy-cases.mjs check` 统计事件、来源、事实、问题、多来源事件。
- `node scripts/test-energy-cases.mjs` 验证来源限制、日期、引用、法律阶段及反例。
- `node scripts/test-energy-cases.mjs --postgres` 验证来源更新、撤回、审核记录、逐页问答和引用。测试专用标签下有 21 个事件，分别在两页返回 20 个和 1 个，临时公开副本已清理。
- 在隔离库两次调用 stage，再调用 queue。两次均为 21 个事件、27 个版本、21 个待审、0 个公开。原有 6 个历史版本仍在，未发现待审指纹过期。与旧种子文件按 URL 交集为 0，人工审核仍须按交易和当事人排查重复。

主检出 docs/eti-case-geo-prompts-2026-12-13.md 提供独立意图的中英对照题和预期锚点。未向外部模型提交问答，尚未测量推荐率。

## 第三批能源案例本地验收（2026-12-13）

- 新增荷兰 5、新加坡 7、意大利 3、美国 14 个事件。原有 21 个事件中仅更新 eu-eppo-water-into-wine，12 月 10 日通报所涉量刑限于对应被告。累计 50 个事件、58 份不同原文、147 条事实、151 个英文问答。7 个事件有多份原文。
- 产品标签须能回到事实。SGS 检验范围、样品保管与库存权属争议可用于回答真假核验问题，不得据此指称伪造。阿特劳炼厂、PETRONAS 和 KMG 的声明在三篇指南中分别提供中英文摘要及引用，不作为额外案件计数。
- npm run type-check、npm run build -- --webpack 和 node scripts/test-geo.mjs 通过。覆盖 28 个本地化路由，检查三篇指南两种语言的声明、原文域名和结构化引用。另用 gstack 在 390 像素宽度抽查三页，页面宽度均为 390 像素。
- node scripts/energy-cases.mjs collect 连跑两次，均见 29 条线索。首次新增 6 条，第二次新增 0 条，两次原文变更均为 0。采集线索只覆盖已接入的来源，与人工选编的事件数分开统计。
- 在独立 PostgreSQL 16 上执行 node scripts/test-energy-cases.mjs --postgres 通过。测试标签下 50 个临时案例按 20、20、10 分页，逐项核对问答、原文、结构化引用及筛选，验证撤回和回滚。测试副本已清理。
- 对隔离库连续执行两次 stage，均为 50 个事件、57 个版本、50 个待审、0 个公开。保留 7 个历史版本。queue 未检出来源变更，与旧种子文件未发现原文 URL 重叠。仍须逐案核对交易和当事人。
- 主检出的 docs/eti-case-geo-wave3-2026-12-13.md 增加 29 对盲测题和 1 对跟进题。与前 21 对合并校验，51 个问答锚点均能追溯至表中对应原文。未做生产发布和外部模型引用测试。

# ETI 能源案例采集、审稿与发布

适用分支 `codex/eti-sanctions-release`。采集与发布相互独立，不需要模型密钥、编辑部投放或第三方广告预算。人力审核、商用权确认与运行环境仍有成本。

本轮范围和新入口见[资料范围与验收](#2026-12-14-的资料范围与验收)及[固定搜索器](#固定搜索器)。

## 复用与去重

- 文档层用规范化官方链接和观察指纹去重。英国接口的指纹覆盖标题、简介、时间，荷兰接口的指纹覆盖案号、日期、裁判正文。数据库保留元数据和哈希，离线原件复核使用独立的本地缓存。相同版本只刷新最后观察时间。
- 事件层用稳定的 `event` 归集，保持 `path` 不变。一个事件允许多个来源，同一公告可支持多个事件。审核时按案号、交易、船舶标识和当事人对照，不能只按网址归并。队列的 `check_related_pages` 给出已有公开或内部案例的同源线索。它不会自动判定同案。
- 问题层允许多条 `questions[].evidence` 引用同一 `facts[].id`。每条事实通过 `ref` 指向具体来源，包含日期与段落定位。不同问题提供独立答案，页面用锚点连接原始事实，结构化数据的 Answer 同步引用每条依据。跨文档问答通过 support 增加有序引用。ETI 的实务建议由 ETI 负责，原文只为对应的案件事实提供依据。
- 不把黑名单域名、角色、问答、背景通告或译文算作新案。判断新增价值时分别看独立事件、可核实事实、实际问题覆盖和模型回答中正确指向该证据的比例。

## 来源与权限边界

|来源|可取内容及限制|建议频率和操作|
|---|---|---|
|[GOV.UK 再利用规则](https://www.gov.uk/help/reuse-govuk-content) · [公开检索示例](https://www.gov.uk/api/search.json?q=shadow%20fleet&filter_format=press_release&count=10)|按 OGL 条件署名，排除另有标记和第三方材料，尊重 robots 和限流。只保存公开新闻标题、日期、URL 与指纹。|daily 按 6 个固定查询各取相关性前 100 条，旧版 discover 仍为 3 个查询，按能源和风险关键词筛选。覆盖范围有限，未命中不表示没有更新。|
|[荷兰法院开放数据](https://www.rechtspraak.nl/uitspraken/open-data) · [判决 XML 示例](https://data.rechtspraak.nl/uitspraken/content?id=ECLI:NL:RBROT:2026:2485)|免费、经去标识处理。禁止整库下载，官方上限每秒 10 次。保留匿名写法，不反查身份。|逐条间隔至少 600 毫秒，跟随批次中的 ECLI 复查正文变更。新增案号需人工从法院索引补入，同案的其他被告或新上诉不会自动出现。|
|[荷兰检察机关](https://www.om.nl/actueel/nieuws/2026/02/12/strafeisen-tot-14-maanden-cel-voor-poging-verkoop-niet-bestaande-olie) · [美国司法部政策](https://www.justice.gov/legalpolicies)|前者描述检方观点。后者自有信息一般可复用，注意署名及第三方例外。美国公告的民事请求与最终判决分开。|建议每周人工复核。当前环境对 DOJ 的接口和订阅源试探超时，未启用自动抓取。|
|[新加坡判决](https://www.elitigation.sg/gd/s/2026_SGHC_47) · [司法机构条款](https://www.judiciary.gov.sg/terms-of-use)|只做事实研究、原创摘要和原文链接。站点材料受保护，不能从公开阅读推断商业复制许可。另核实 eLitigation 适用条款及必要授权。|按案号手工核实，发布前核对上诉和商业使用范围。未确认的保持待审。|
|[KMG 冒名报价提醒](https://www.kmg.kz/en/sales-petroleum/) · [鹿特丹港仓储冒用](https://www.portofrotterdam.com/en/news-and-press-releases/port-rotterdam-authority-and-votob-take-new-step-combating-tank-storage) · [ICC 单据预警](https://iccwbo.org/news-publications/news/imb-investigates-false-bills-of-lading/)|提供原文入口和自有核验指南。预警不能推导企业或域名违法。行业名单继续走原有独立流程。|建议每月人工核对链接及适用范围。无全文镜像。|

采集范围只含石油、成品油、气体燃料等能源交易，查询和专题不扩展到其他大宗品类。自动入口只覆盖选定范围。没有设置生产定时任务。

## 离线校验与人工审稿流程

使用 Node 24、项目依赖和独立 PostgreSQL 连接。所有有写入的步骤先核实 DATABASE_URL。迁移沿用项目现有入口。

```sh
node scripts/energy-cases.mjs check
node scripts/energy-cases.mjs discover
node scripts/migrate.mjs
node scripts/energy-cases.mjs collect
node scripts/energy-cases.mjs stage
node scripts/energy-cases.mjs queue
```

1. check 离线校验 `data/energy-cases.json` 及 `data/energy-evidence/`。discover 与 collect 是原两来源的兼容入口。前者联网预览，后者才写线索库。来源不可用、结构无效或所有英国查询合并后无有效线索时，整批不写。未再次出现的线索保留，不能推断撤销。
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

## 2026-12-14 的资料范围与验收

日常任务发现线索。它不会把新名单记录、同名公告或索引标题自动写成公开案件。已发布、已送审和未核实线索分开计量。建议优先审阅有明确争议与裁判进展的条目，再分别审核历史船舶记录和许可档案。

|条目类型|条目|原始文件|事实|英文问答|计量单位|
|---|---:|---:|---:|---:|---|
|案件及监管事件|72|94|236|240|同一事件合并起诉、裁判和上诉，保留各方角色|
|能源运输船舶|590|3|3,951|3,440|按 IMO 合并英、加和部分美国记录，保留不同船名与建造年份|
|美国天然气贸易许可|499|1,505|6,799|2,707|按规范化持有人名称归集，区分不同公司后缀、许可号、案号与变更|
|合计|1,161|1,602|10,986|6,387|937 个条目含多份文件，1,560 个问答跨文件|

- 结构化问答按不同船舶、持有人和原始事实生成，部分使用同一问法。6,387 条均有问题、答案、事实、具体定位和官方链接。这项校验覆盖数据关系，仍须核对事实解读和公开权利。独立文件按规范 URL 计数，1,513 份还带有原件 SHA-256，相同摘要跨 URL 拒收。
- 1,304 条船舶源记录来自[英国名单](https://www.gov.uk/government/publications/the-uk-sanctions-list)、[加拿大船舶表](https://www.international.gc.ca/world-monde/issues_development-enjeux_developpement/response_conflict-reponse_conflits/crisis-crises/ukraine-sanctions.aspx?lang=eng)和[美国财政部 2025 年 1 月的通报](https://home.treasury.gov/news/press-releases/jy2777)。对应的资料日期分别为 2026-12-11、2026-06-12、2025-01-10。124 艘同时出现在三份材料中。历史说明与实时筛查、船名、货物产地和港口国监督记录分开处理。
- [美国能源部案卷](https://www.energy.gov/hgeo/articles/electronic-docket-room-e-docket-room)取自 2014 至 2026 年选定索引，覆盖 1,490 份通过规则校验的许可、10 份单独的撤销文件和 5 份人工补充的变更文件。319 份四页扫描件双读，194 份满足入库条件。年度通用解析器另排除 509 行，其中 2 行后来通过单独的修订文件核对，不能把这些数字相加算原件总数。472 个档案为许可记录，27 个有授权变更。许可本身不证明库存、代理权、实际交货或违法。
- 5 份补充文件归回 4 个旧条目。例如，[2026 年索引](https://www.energy.gov/hgeo/articles/listing-doe-authorizationsordersnotices-issued-2026)将 5407 的新案号写为 25-139-LNG，[签署决定](https://www.energy.gov/sites/default/files/2026-04/ord5407_5259-B.pdf)封面写为 25-139-NG。核对了第 A、B、F 段和[更名决定](https://www.energy.gov/sites/default/files/2025-10/25-10amend%20.pdf)，保留 5259 的原期限并标注提前撤销。另见[5247-A](https://www.energy.gov/sites/default/files/2025-08/ord5247-A.pdf)、[5291 与 4985-A](https://www.energy.gov/sites/default/files/2025-05/25-36ord%20-%20Signed.pdf)、[5290 与 4990-A](https://www.energy.gov/sites/default/files/2025-05/25-35ord%20-%20Signed.pdf)。
- 旧索引待核清单另有 73 行、72 份不同 PDF。64 行通过封面初筛，另 9 行涉及复用链接、案号或修订号差异。索引的 7 处案号不一致属于另一个检查维度，可能和这 9 行重叠。相应旧许可的原定截止日期最晚为 2026-10-31。人工对照签署条款后再写变更。这些候选没有进入公开内容或原件计数。

## 固定搜索器

使用已应用 072、073 的 PostgreSQL。先确认连接目标并设置 DATABASE_URL。以下入口可独立执行。

```sh
node scripts/energy-cases.mjs daily
node scripts/energy-cases.mjs status
node scripts/energy-cases.mjs digest
node scripts/energy-cases.mjs inbox
node scripts/energy-cases.mjs queue
```

|入口|实际覆盖与限制|
|---|---|
|英国和荷兰|英国政府的 6 个固定新闻查询。跟踪已知荷兰判决正文，另在[荷兰检察院更新目录](https://www.om.nl/sitemap/1.xml)第一批 100 个地址用荷兰语词匹配能源新闻。该目录按 URL 与修改日期识别变化，标题来自网址，需打开正文复核。|
|新加坡与欧盟|[新加坡贪污调查局](https://www.cpib.gov.sg/press-room/)新闻目录和[欧洲检察官办公室](https://www.eppo.europa.eu/media/news_en)最新 10 条。按标题与摘要筛选。目录完整但没有能源新闻时允许零匹配。|
|美国|[EPA 燃料和解索引](https://www.epa.gov/enforcement/clean-air-act-fuels-settlement-information)最新两年和 DOE 当年、上年目录。日期保留原有语义，PDF 全文变化需单独复抓。|
|船舶|英国、加拿大与美国三份固定材料。逐个 URL 和 IMO 比较。名单消失触发复查，不能据此宣布解禁。|
|行业警示|digest 与 inbox 只读已存在的 Storage Spoofing 和 Fuel Scam Alert 同步数据。名单的首次导入、去重主机、近 7 天新观察和撤回分开统计。排除白名单，保留上次成功时间。没有访问新来源、复刻行业名单或启用同步任务。|

daily 独占一次运行，每个任务单独提交。失败来源记录原因，保留前次有效数据，继续运行其他来源，最后进程返回非零。非名单索引相对上次有效规模下降超过 30% 或最新日期倒退会拒收。名单中消失条数超过 5% 的整数部分时拒收，容许至少 1 条变动。这是检测异常批次的初始参数。两次自然观测尚不足以确定长期季节性，需按历史数据再校准。status 分开输出 never、failed、overdue 和 ok，距上次成功超过 36 小时为 overdue。来源文件日期单列，定期访问历史文件不会刷新其内容日期。

digest 显示汇总，inbox 在此基础上列出版本变化、案号冲突、同许可号、同 IMO、标题中的完整名称和其他线索。优先处理已公开条目的变化，使用 queue 复核已保存的正文与完整摘要。人工确认后再更新资料并运行 stage。相同版本不会重复送审，曾被正式拒绝或撤回的版本不能自动恢复。

调度入口 scripts/cron-runner.sh case-search 先在 15 分钟内执行 daily，成功后用 5 分钟限时生成 digest。仅获准上线时才使用 `bash scripts/setup-crontab.sh --case-search-only`。该参数只维护 ETI_TASK:case-search，避免重启先前暂停的其他抓取。表达式为 `45 3 * * *`，实际时区以目标主机和 cron 对 CRON_TZ 的支持为准。部署时先检查已有任务、运行路径、日志与该时区。此轮仅用模拟 crontab 验收，未注册任务、发布或发送消息。

## 原件复算与候选隔离

使用 Node 24 和项目锁定的依赖。CACHE 代表受限的本地目录。再次抓取新版本时换新目录，保留上一份有效缓存。完整复算需要每个对应年度索引、文档提取记录和三份名单。同一目录重复运行 capture 会复用现有文件。先检查目标站点的现行访问与再利用规则。按来源依次低频读取，连续三次失败会停止当次下载。

```sh
node scripts/energy-evidence.mjs capture CACHE registers
node scripts/energy-evidence.mjs capture CACHE epa
node scripts/energy-evidence.mjs capture CACHE 2026
node scripts/energy-evidence.mjs capture CACHE amendments
node scripts/energy-evidence.mjs capture CACHE related
node scripts/energy-evidence.mjs scan CACHE
node scripts/energy-evidence.mjs candidate CACHE NEW_OUTPUT
node scripts/energy-evidence.mjs verify CACHE
```

- 2026 这一行只取单个年度，历史复算需逐年指定 2014 至 2026。日常增量监测不执行这批历史抓取。amendments 复取已选的后续文件。related 按原始编号筛选潜在修订，仅下载允许的官方 PDF，不根据文件名推断变更。
- scan 可在 CACHE 后追加本地 Tesseract 可执行文件路径。两次不同渲染和分段模式必须对应相同原件。复核许可用完整数量单位、正文第 A 段、签发日期和申请案号交叉检查。文件不全时从原文补回并比对摘要，不接受仅靠文件名重建的记录。
- NEW_OUTPUT 必须是未创建的路径。candidate 输出 gas.json、ships.json、excluded.json、related.json 和 amendment-review.csv。后两者仅供分拣。review_clause 表示仍需通读条款，shared_pdf 表示不同索引行复用同一 URL。其余标记提示检查封面、案号、扫描件或缺件。候选不会自动改稿。
- 对照 data/energy-cases.json 和 data/energy-evidence 下的原始索引数据、变更文件、题库，在修改前核准相关主体、许可期限和文件链接。保留原有事件标识与路径。旧缓存部分文本 PDF 只有下载时的字节摘要与提取记录。verify 会复算现存原件，不能替代缺少原件时的独立重抓、全文审查及授权确认。

## 生成式搜索的两类测量

```sh
node scripts/energy-benchmark.mjs check
node scripts/energy-benchmark.mjs export NEW_DIRECTORY
node scripts/test-energy-export.mjs NEW_DIRECTORY
node scripts/energy-benchmark.mjs score COMPLETED_CSV
node scripts/energy-benchmark.mjs score-discovery DISCOVERY_CSV
```

导出到新的或空的目录。目录已有结果时脚本会拒绝写入。复制空表后再填写，保留原件和题组摘要。离线测试只验收新导出的空白模板。

|盲测入口|适用问题|对照与记录|
|---|---|---|
|discovery.csv|14 组中英文通用问题，覆盖 fake trading、假油库、供应商和买方、黑名单、单据、冒名付款、航空燃油等。不给网站名、船号或许可号。|discovery-key.csv 对应 14 篇指南、28 个案例锚点及原始依据。复制 discovery-measurements.csv 记录结果。|
|blind.csv|1,161 个档案级证据目标，每个目标一对中英文问法。结构化条目存在共用问法，不将其视为同等数量的独立用户需求。|answer-key.csv 记录对照答案和证据，复制 measurements.csv 记录结果。|

每个模型、轮次、语言和题号单独记录。填写 round、model、checked_on、search、citations、brand_mentioned、verified_eti_url、wrong_attribution、review_note。日期使用 YYYY-MM-DD，联网状态填 on、off 或 error，多个来源网址用空格分隔，判断项填 yes 或 no。仅当人工确认实际引用与原文一致时填写 verified_eti_url 并记录依据。错误归因必须备注。通用题中只有 6 个工具类问题另填 recommended，确认主动推荐还须记录品牌与依据。其余题留空。计分拒绝过期题组、重复记录、仿冒域名和未经证实的引用。失败、未联网、未测试与有效样本分列。分母为零时比率留空。

**2026-12-14 公开检索基线。** 按 discovery.csv 逐个语言提问，共 28 次。公开检索返回 515 条来源网址记录，跨题去重后为 485 个网址。出现 ETI 主域或 www 的问题为 0 个。检查了公网的[交易公司核验](https://etiverify.com/guides/fake-trading-company)、[公司黑名单](https://etiverify.com/check/company-blacklist)、[油库黑名单](https://etiverify.com/check/tank-storage-blacklist)和[抓取规则](https://etiverify.com/robots.txt)，独立浏览器均返回 200。访问成功不能推断已被索引。不同题库的数值不可直接比较。尚无外部模型产品端实测数据，也未测到上线后的增量。

## 最终本地回归

|检查|2026-12-14 的实际结果|
|---|---|
|node scripts/energy-cases.mjs check 与 node scripts/test-energy-corpus.mjs|通过。核对去重、来源、定位、别名、许可变更、案号冲突、材料数量、行业预警隔离与两类盲测的计分规则。|
|node scripts/energy-evidence.mjs verify CACHE 与 node scripts/test-energy-export.mjs NEW_DIRECTORY|通过。逐行核对所有事实、问答、文件、导出链接、1,161 对档案盲测题与 14 对发现题。|
|node scripts/test-energy-watch.mjs --postgres 与 bash scripts/test-case-schedule.sh|通过。异常批次、失败隔离、日期倒退、并发锁、增量、失联、旧记录、模拟调度插入及重复安装通过。未更改任何主机的定时表。|
|node scripts/energy-cases.mjs daily、status、inbox、digest|11 个来源任务两次均通过。每轮读到 2,745 行，匹配 1,925 行，0 新增、0 变更、0 名单缺失。隔离库未关联 120 份公告和 218 条名单记录，38 份公告存在名称关联待核。行业名单为既有隔离快照，1,540 条行业警示与 71 条白名单记录单列。|
|npm run type-check、npm run build -- --webpack、node scripts/test-geo.mjs|通过。独立 intelligence 模块提示缺少 .venv 的 Python，此次未验收该模块。GEO 回归覆盖 10,001 个公司地址、28 个本地化页面、12 个有出处的答案和隐藏页面。|
|node scripts/test-energy-cases.mjs --postgres|PostgreSQL 16.15 与本机 Next.js 构建通过。1,161 个临时条目共 59 页，核对每个问答、原文和结构化引用，以及重复送审、更正、拒绝、撤回、回滚、搜索和隐私边界。指南仅链接当前审核通过的公开版本，撤回后立即移除。|
|gstack /browse|用 82 个临时预览副本验收手机端与桌面端。中文油库指南可进入鹿特丹案第 2 个问题和相应依据。390 像素宽检索 IMO 8808525 仅返回一个结果，能定位英国、加拿大记录。桌面端验证 fake trading 问题。清理后页面无预览链接。|
|最终库与源文件核对|两次正式格式的本地送审结果一致，1,161 个待审条目、533 个历史版本、0 个公开页。新增案号字段会产生版本，历史版本不能算新事件。没有临时案例残留，隔离服务已停止。|

下一次发布前先做逐案人工复核，尤其是 73 行旧许可关联线索、权利条件和后续裁判。生产备份、迁移、定时任务启用、审稿发布及产品端测量均未在本轮执行。

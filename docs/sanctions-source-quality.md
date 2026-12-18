# 制裁来源校验依据

聚合 CSV 用版本固定的资源地址和清单 SHA-1 验证，成功版本、摘要、源导出时间和接受时间一起持久化。四个子来源的独立索引能说明上游观察到了什么。当前聚合清单只列成员名称，无法证明精确子版本，故 `source_checks[key].version` 为 null，另记 `observedVersion` 和 `observedExportedAt`。`exportedAt` 取聚合导出和来源观察时间中的较早者。同版本重新检查不能延长有效期。

## 固定版本阳性对照

下列记录来自 2026-12-10 聚合版本 `20261210185437-mwa`，CSV 大小 484689563 字节，SHA-1 为 `d7f67722f6fa1615cc93b7e9eb39ba06f5fac95d`。每条对照均要求包含指定来源且制裁字段有内容。船舶按 IMO 查找，显示船名可变化。同一主体也可能在其他来源出现。[聚合发布清单](https://data.opensanctions.org/artifacts/default/20261210185437-mwa/index.json)

| 来源 | 对照主体 | 稳定标识 |
|---|---|---|
| US OFAC SDN | INFINITY（DINO I），MS Enola | IMO 9569671、9251951 |
| US OFAC Consolidated | GAZPROMBANK LEASING ZAO | NK-28ZcFDmHBF9L3WkDBBwH6H |
| EU FSF | OJSC EHMZ named after N. D. Zelinsky | NK-226GXBdQ5p6NjgrTpTQNVW |
| UN | Korea United Development Bank | NK-2Qo8ydZ5zPR5Se5GidfVsG |

样本正式撤销或标识变动会使新批次暂停。核对发布方的撤销和稳定标识后更新该来源对照，在隔离环境重跑同一候选。独立验收包含每个来源对普通样本的正常撤销及阳性对照为零时的拒绝。

## 数量、删除量和时效

从每份独立来源索引的 `delta.json` 取最近四个变更版本，加上表中固定版本，分别解析五份 `targets.simple.csv`。以源内稳定 ID 集合比较相邻导出。表中的移出包括撤销和 ID 合并，不能解读成法律撤销次数。阈值是单批次进入人工核对的界限，反映短期样本，后续用实际接受日志继续检验。

| 来源与固定索引 | 五版本目标数量范围 | 相邻导出最多移出 | 单批来源数量变化 / 移出上限 |
|---|---|---|---|
| [SDN](https://data.opensanctions.org/artifacts/us_ofac_sdn/20261210201005-bnr/index.json) | 20581–20616 | 3 | 5% / 1% |
| [Consolidated](https://data.opensanctions.org/artifacts/us_ofac_cons/20261210203505-epn/index.json) | 716 | 1 | 5% / 1% |
| [EU FSF](https://data.opensanctions.org/artifacts/eu_fsf/20261210205705-eel/index.json) | 6333–6339 | 152（约 2.4%） | 30% / 5% |
| [UN](https://data.opensanctions.org/artifacts/un_sc_sanctions/20261210200105-cpq/index.json) | 1002 | 2 | 5% / 1% |

来源数量变化、来源移出分别保留 5 条和 2 条的小样本容差。仍校验候选与聚合清单总数（1% 或 2 条容差）、各来源覆盖（至少独立索引目标数的 80%）及整表拟删除比例（5% 或 2 条容差）。80% 为合并去重与独立导出时间差预留的覆盖下限，现有五版本统计不足以量化长期误拒率。首次升级从正式表读实际成员和数量。空库首装仍须通过全部来源和阳性对照检查。

2026-12-18 复核：EU FSF 的 `20261216185840-knx` 版一次新增 Council Implementing Regulation (EU) 2026/2281（2026-10-12）的 1,569 条（826 企业、743 个人），使该来源计数从 6,332 增至 7,881（+24.5%），超过当时的 5% 上限而被拒绝。核对 OJ L 2026/02281 与本条引用后，把 EU FSF 的单批数量变化上限调到 30%，移出上限保持 5%。

每个来源还分别统计可筛查成员数和上批可筛查成员的退出量。成员需要归属于该来源，名称和制裁内容都包含非空白字符，主体类型在交易查询支持范围内。条目仍在原来源但制裁内容清空、或类型变为不可查，也计入退出。按 ID 和来源对比能够检测到新增命中掩盖旧成员失效的情况。首次升级从正式表获取基线，拒绝后保留上次有效数据，后续接受日志储存 `screenableCount` 和 `screenableRemoved`。

空库缺少历史基线时按来源估计覆盖下限。上述五版独立 CSV 实测最低可筛比例向下取整后，SDN 为 93.0%、Consolidated 为 67.5%、EU 及 UN 各为 100%。聚合样本的实际可筛/总成员数依次为 19185/20616、484/716、6334/6334、1002/1002。以独立索引目标数乘该来源比例，再使用相同的 80% 合并覆盖容差。正常证券等未参与交易查询的记录仍参与原始来源数量检查，无须具有制裁内容。

四份固定来源清单均声明每日更新，SDN、Consolidated 和 EU FSF 的调度为每两小时，UN 为每四小时。沿用每日周期加 12 小时宽限，累计 36 小时后转复核。有效期从数据时间计算，即使同步任务刚成功，旧快照也会过期。

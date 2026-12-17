# 查到油库官网后，为什么还要核对完整网址？

**能源贸易编辑核查材料 · ETI Verify · 2026 年 12 月 17 日**

ETI Verify 比对了 2026 年 12 月 13 日 04:45 UTC 导入的 Storage Spoofing [仓储警示](https://storagespoofing.nl/en/blacklist/)和[运营商目录](https://storagespoofing.nl/en/whitelist/)。有一个主机名同时出现在两处，但网址路径不同。只核对主机名，可能漏掉这处差异。

## 数字如何复核

1. 1,504 条有效警示中，1,480 条可提取主机名，24 条没有可提取的主机名。按主机名去重后得到 1,422 个，减少了 58 次重复出现。
2. 同一条原始警示可拆出多条记录。ETI 排除归档及已换键的旧记录，统一主机名大小写，去掉开头的 www. 和网址路径，保留其他子域名。两组主机名取交集后，再对照原网址路径。
3. 12 月 16 日 ETI 已更正目录说明。原目录导入包含网页说明和页脚链接，不能用来计算运营商数量。统计覆盖各地，无法推算鹿特丹案件数、损失额或涉诈企业数。实时名单会更新，完整复算历史结果需取得当日原始记录。汇总文件可用于核对加减关系。

## 两个可独立核验的问题

- 查看 [Alpha](https://etiverify.com/zh/blacklist/storage/alpha-terminals.com) 和 [Alpheus Shipping bv](https://etiverify.com/zh/blacklist/storage/alpheusshippingbv.com) 的警示原文，分清被报告网站和被冒用运营商。这两个示例用于说明冒名，不能据此推断哪个主机名在两份名单中重合。请勿直接访问警示域名。
- 可采访码头运营商，询问如何核对储罐编号、预订日期、发票和代收授权。查到真实官网后，仍需独立联系运营商确认具体订单。

**建议署名**　ETI Verify《[2026 年 12 月仓储警示快照](https://etiverify.com/zh/guides/tank-storage-spoofing-2026-12)》。原始警示及目录来自 Storage Spoofing，ETI Verify 负责主机名去重及交叉比对。

ETI Verify 提供商业贸易筛查服务。方法咨询及勘误可联系 support@etiverify.com，请勿发送客户合同和个人信息。

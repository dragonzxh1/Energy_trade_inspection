# When a storage warning and a terminal directory share a host

**Research note for energy trade editors · ETI Verify · 17 December 2026**

Two addresses can point to different pages on the same host. If a buyer checks only the host on a tank extension invoice, a directory match can hide a conflicting warning.

ETI Verify compared the [Storage Spoofing warnings](https://storagespoofing.nl/en/blacklist/) and [operator directory](https://storagespoofing.nl/en/whitelist/) imported at 04:45 UTC on 13 December 2026. One host appeared in both sets. The paths differed. The comparison alone cannot determine which page issued an invoice or whether a booking exists.

| What ETI counted | Result |
|---|---:|
| Active imported warning entries | 1,504 |
| Entries with a suspect host | 1,480 |
| Entries without an extractable host | 24 |
| Distinct suspect hosts | 1,422 |
| Hosts also in the directory import | 1 |

## How to check the finding

1. Reconcile the units. The 1,480 entries with a host plus the 24 without one account for all 1,504 entries. Counting each host once removes 58 repeated appearances. A single notice can yield multiple entries.
2. Compare the full addresses before grouping. ETI removed paths and an initial www., lowercased the host and kept other subdomains. The count excludes archived and replaced records. On 16 December, ETI corrected its directory description because the initial import included page text and footer links. No operator total is inferred here.
3. Inspect two **separate** examples, [Alpha](https://etiverify.com/blacklist/storage/alpha-terminals.com) and [Alpheus Shipping bv](https://etiverify.com/blacklist/storage/alpheusshippingbv.com). Check the original warning and the operator identified as the impersonated party. Neither example identifies the shared host. Avoid visiting the reported domains.
4. Ask an operator how it independently confirms the tank reference, booking dates and authority to collect a fee. A domain match cannot settle these questions.

This is an import snapshot with global coverage. It does not measure victim counts, fraud prevalence, losses or Rotterdam incidents. The live lists change. Exact historical reproduction would require the original dated records. The attached aggregate supports arithmetic checks only.

**Suggested credit** · ETI Verify, [December 2026 storage warning snapshot](https://etiverify.com/guides/tank-storage-spoofing-2026-12), analysis of Storage Spoofing data imported 13 December 2026.

ETI Verify provides commercial trade screening. Corrections and methodology enquiries can go to support@etiverify.com. Please omit trade documents and personal information.

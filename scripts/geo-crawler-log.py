"""Run on the ETI host. Only export counts, never log lines, IPs, queries or referrers."""
import collections
import datetime as dt
import functools
import gzip
import ipaddress
import json
from pathlib import Path
import re
import sys

# No Host in legacy combined logs. Keep unverified agents and shared paths separate.
line_re = re.compile(r'^(\S+) \S+ \S+ \[([^\]]+)\] "GET (/[^ ?]*)(?:\?[^ ]*)? HTTP/[^"]+" (\d+) \S+ "[^"]*" "([^"]*)"')
topics = re.compile(r"^/(?:zh/)?(guides|check|blacklist)(?:/|$)")
extra = ["Claude-SearchBot", "Claude-User", "ClaudeBot", "ExaSearchBot", "AzureAI-SearchBot"]


def category(path):
    match = topics.match(path)
    if match:
        return ("zh-" if path.startswith("/zh/") else "en-") + match[1]
    if path in ["/", "/robots.txt", "/sitemap.xml", "/llms.txt"]:
        return path[1:] or "home"
    for part in ["case", "sitemaps", "company", "vessel", "terminal", "intelligence"]:
        if path.startswith("/" + part + "/"):
            return part
    return None


def aggregate(logs, ranges, start, end):
    networks = {k: [ipaddress.ip_network(n) for n in prefixes] for k, prefixes in ranges.items()}
    agents = {name.lower(): name for name in list(networks) + extra}
    token = re.compile("|".join(map(re.escape, agents)), re.I)

    @functools.lru_cache(maxsize=8192)
    def verified(agent, ip):
        try:
            address = ipaddress.ip_address(ip)
        except ValueError:
            return False
        return any(address in prefix for prefix in networks.get(agent, []))

    requests = collections.Counter()
    paths = collections.defaultdict(set)
    oldest = newest = None
    for line in logs:
        m = line_re.match(line)
        if not m:
            continue
        ip, stamp, path, status, ua = m.groups()
        when = dt.datetime.strptime(stamp, "%d/%b/%Y:%H:%M:%S %z")
        oldest = min(oldest or when, when)
        newest = max(newest or when, when)
        if not start <= when < end or "ETI-GEO-Verification" in ua:
            continue
        group = category(path)
        found = token.search(ua)
        if not found or not group:
            continue
        name = agents[found[0].lower()]
        key = (name, "matched" if verified(name, ip) else "ua-only", group, int(status))
        requests[key] += 1
        paths[key].add(path)
    if not oldest:
        raise RuntimeError("No readable combined logs")
    return dict(start=start.isoformat(), endExclusive=end.isoformat(), sharedHostLog=True,
                firstLog=oldest.isoformat(), lastLog=newest.isoformat(),
                rows=[dict(bot=k[0], confidence=k[1], category=k[2], status=k[3],
                           requests=n, paths=len(paths[k])) for k, n in sorted(requests.items())])


def lines():
    for suffix in (".2.gz", ".1", ""):
        file = Path("/var/log/nginx/access.log" + suffix)
        if file.is_file():
            with (gzip.open if suffix.endswith("gz") else open)(file, "rt", errors="replace") as log:
                yield from log


if __name__ == "__main__":
    cfg = json.loads(sys.stdin.readline())
    print(json.dumps(aggregate(lines(), cfg["ranges"], dt.datetime.fromisoformat(cfg["start"]),
                               dt.datetime.fromisoformat(cfg["end"]))))

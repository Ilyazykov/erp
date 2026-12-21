"""Company quality rating (the Quality tab): ROCE, debt, management, moat.

The lecture's criteria of a high-quality company (03.12.2026): ROCE > 20%, no need
for big debts, management that thinks like an owner, a strong moat. Each is scored
0..10, the total is their weighted sum x 10 (0..100). Price is not in it: that's the
Z-score's job.

Inputs:
  - data/quality_inputs.json: the hand-set part -- weights, the management table's
    colours (RU), the moat, the fall-back scores where the reports give no number;
  - the last annual report: smart-lab.ru IFRS (RU), Yahoo fundamentals-timeseries (US,
    and Kaspi -- not on smart-lab).
Output: data/quality_rating.json, read by js/app/quality.js.

The numbers:
  - ROCE = EBIT / capital employed. Capital employed by the lecture's formula: US --
    total assets - current liabilities - goodwill and acquired intangibles (as Greenblatt's tangible
    capital: an acquisition's price is not capital the business runs on; pharma (goodwill_only in the
    inputs) goodwill only -- the drug rights it bought earn the revenue; smart-lab has no goodwill); RU -- equity + debt (smart-lab has no long-term
    liabilities, all borrowings stand in for them). The rating takes it without the cash
    on the accounts (Greenblatt: cash earns nothing in the business), except
      * a company with its own bank (Ozon, Yandex, MTS): its cash is largely the clients' -- the plain
        one, with the bank's client funds (bank_client_funds in the inputs, from the reports) out of
        the debt: the ROCE of the business itself;
      * capital without the cash <= 0 (HeadHunter, Cian, Booking): the plain one.
    Banks and exchanges: ROE instead (no EBIT or capital employed in the usual sense), on a scale of its
    own -- a good bank's ROE scores close to 10, with little between them: Russia centre 17.7%, 0.9 wide
    (20%+ about 9.3-10, 18% about 6.6: a bit under the ~20% cost of equity, not a failure), the US centre 10%, 2 wide (15-20% about 9.5-10).
  - REITs and utilities (roce_substitute in the inputs): ROCE is low by design for them (capital-heavy,
    returns set by the regulator or long leases) -- their industry's measure instead, against its own
    centre near their cost of capital: utilities the earned ROE vs the ~9.5% regulators allow, REITs
    EBITDA / total assets (a rough yield on the properties: Yahoo has no FFO) vs ~7%; 1 point wide.
  - Score: a sigmoid for the lecture's "ROCE > 20%", centre 17.5%, 1.2 wide -- 20% and up close to
    the top (20% -> 8.9, 22% -> 9.8), just under it 6-7 (18% -> 6), 15% -> 1.1; as the banks' ROE
    (a cliff at 20% made 19% and 21% 30 points of the total apart; a straight line made the
    threshold nothing).
  - Net debt / EBITDA, a sigmoid around 2, 0.5 wide: a small debt is harmless, the risk
    comes past 2-2.5x (0 -> 9.8, 1 -> 8.8, 2 -> 5, 3 -> 1.2). The exchange, brokers and
    Berkshire the same way (their own borrowings and cash). REITs and utilities: income
    regulated or locked in long leases, a high debt is their norm -- the centre at 6.5x, where
    their risk starts as 2x is for the others, 0.75 wide (5 -> 8.8, 6.5 -> 5, 8 -> 1.2).
    Banks: debt is their raw material -- the capital adequacy ratio's headroom over its
    minimum with buffers instead: Russian banks' own N1.0 fetched from the Bank of Russia (form 135,
    monthly), the rest from their reports by hand (quality_inputs.json; a signal once over 6 months old), a
    sigmoid around 1.5 pp, 0.75 wide (0.4 pp -> 1.9, 2 pp -> 6.6, 3 pp -> 8.8); US G-SIBs
    around 0.5 pp (the Fed's stress buffer is in their minimum, they keep 0.5-1 pp over it).
    Telecoms: centre 3.5x, 0.6 wide (steady subscriptions). Caterpillar and IBM: the debt
    without their lending arms (finance_arm in the inputs).
  - Management: the lecture's table (RU), the same four questions answered for the US; a hired CEO in
    office 8+ years with a ROCE / ROE score 8+ (long_ceo in the inputs) gets yellow, not red, for "who runs it";
    one who rebuilt the company and runs it like an owner (owner_like_ceo: Gref, Nadella, Narayen, Shekhterman) green;
    each cell by its colour (blue 1 .. red 0), columns weighted 15/35/35/15 (who runs it
    and who controls it now weigh most).
  - Politics (Russia only, 25%): the end of the war and of the sanctions -- a scenario bet, not quality.
    Four questions by hand, a colour each: the end of the fighting directly (40%: routes reopening,
    rebuilding, the labour shortage easing; a stronger rouble for exporters), the key rate and the risk
    premium falling (35%), the sanctions lifted (15%), Western competitors coming back (10%; red: lives on
    import substitution) -- the last two much less likely than the fighting stopping.
  - Moat: four questions by hand, a colour each like the management's -- the source of the
    edge (network effect / monopoly best .. none), how long it holds, competitors (monopoly ..
    commodity market), pricing power (raises prices above inflation .. commodity), weighted
    30/25/20/25. "Not a commodity" is part of it.

A ticker whose fetch fails keeps its numbers from the previous run.
"""
from __future__ import annotations

import copy
import json
import math
import re
import sys
import time
import urllib.request
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from russian_ca import open_url  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
INPUTS = ROOT / "data" / "quality_inputs.json"
OUT = ROOT / "data" / "quality_rating.json"
UA = {
    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36",
    "Accept-Language": "ru-RU,ru;q=0.9",
    "Referer": "https://smart-lab.ru/",
}
INF = float("inf")


def fetch(url: str) -> str:
    for attempt in range(3):
        try:
            with open_url(urllib.request.Request(url, headers=UA), timeout=30) as r:
                return r.read().decode("utf-8", errors="replace")
        except Exception:
            if attempt == 2:
                raise
            time.sleep(3)


def num(s: str):
    s = re.sub(r"<[^>]+>", "", s).replace("\xa0", "").replace("&nbsp;", "").replace(" ", "").replace(",", ".").replace("%", "").strip()
    try:
        return float(s)
    except ValueError:
        return None


def smartlab(ticker: str) -> dict | None:
    """The last year with a net income in smart-lab's annual IFRS table, bn RUB."""
    html = fetch(f"https://smart-lab.ru/q/{ticker}/f/y/MSFO/")
    head = re.search(r'<tr class="header_row">(.*?)</tr>', html, re.S)
    if not head:
        return None
    cols = [re.sub(r"<[^>]+>", "", c).strip() for c in re.findall(r"<t[hd][^>]*>(.*?)</t[hd]>", head.group(1), re.S)]
    years: dict[str, dict] = {}
    for field in ("operating_income", "net_assets", "debt", "net_debt", "ebitda", "roe", "net_income", "revenue"):
        m = re.search(rf'<tr[^>]*field="{field}"[^>]*>(.*?)</tr>', html, re.S)
        if not m:
            continue
        cells = re.findall(r"<t[hd][^>]*>(.*?)</t[hd]>", m.group(1), re.S)
        # the row's cells line up with the header's from the right (checked against the report dates)
        for c, v in zip(cols[::-1], cells[::-1]):
            if re.fullmatch(r"\d{4}", c):
                years.setdefault(c, {})[field] = num(v)
    full = sorted(y for y, r in years.items() if r.get("net_income") is not None)
    if not full:
        return None
    # the years before, for the moat's signals (margin and ROCE over time)
    hist = {y: {"revenue": r.get("revenue"), "net_income": r.get("net_income"), "ebit": r.get("operating_income"), "capital": (r.get("net_assets") or 0) + (r.get("debt") or 0),
                "capital_nocash": (r.get("net_assets") or 0) + (r.get("net_debt") if r.get("net_debt") is not None else (r.get("debt") or 0))}
            for y, r in years.items() if r.get("net_income") is not None}
    return {"year": full[-1], **years[full[-1]], "hist": hist}


def yahoo(ticker: str) -> dict | None:
    """The last annual report from Yahoo, bn of the reporting currency."""
    types = ",".join("annual" + t for t in ("EBIT", "TotalAssets", "CurrentLiabilities", "StockholdersEquity", "TotalDebt",
                                            "CashCashEquivalentsAndShortTermInvestments", "EBITDA", "NetIncome",
                                            "LongTermDebtAndCapitalLeaseObligation", "CurrentDebtAndCapitalLeaseObligation",
                                            "TotalRevenue", "GrossProfit", "GoodwillAndOtherIntangibleAssets", "Goodwill"))
    p2 = int(time.time())
    p1 = p2 - 6 * 365 * 86400
    data = json.loads(fetch(f"https://query2.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/{ticker}"
                            f"?symbol={ticker}&type={types}&period1={p1}&period2={p2}"))
    by: dict[str, dict] = {}
    ccy = None
    for s in data.get("timeseries", {}).get("result", []):
        t = s["meta"]["type"][0]
        for it in s.get(t) or []:
            if it:
                by.setdefault(it["asOfDate"], {})[t[6:]] = it["reportedValue"]["raw"] / 1e9
                ccy = ccy or it.get("currencyCode")
    dates = sorted(d for d, r in by.items() if r.get("NetIncome") is not None and r.get("TotalAssets") is not None)
    if not dates:
        return None
    # the capital before goodwill: which part of it comes out depends on the company (signals())
    hist = {d[:4]: {"revenue": r.get("TotalRevenue"), "net_income": r.get("NetIncome"), "gross": r.get("GrossProfit"), "ebit": r.get("EBIT"),
                    "capital": r["TotalAssets"] - (r.get("CurrentLiabilities") or 0) if r.get("TotalAssets") is not None else None,
                    "capital_nocash": r["TotalAssets"] - (r.get("CurrentLiabilities") or 0) - (r.get("CashCashEquivalentsAndShortTermInvestments") or 0)
                    if r.get("TotalAssets") is not None else None,
                    "gw_all": r.get("GoodwillAndOtherIntangibleAssets") or r.get("Goodwill") or 0, "gw": r.get("Goodwill") or 0}
            for d, r in by.items()}
    # the reporting currency (TSMC in TWD, ASML in EUR, Kaspi in KZT): the ratios don't depend on it, the sums do
    return {"end": dates[-1], **by[dates[-1]], "hist": hist, "currency": ccy}


def profit_smartlab(ticker: str) -> dict | None:
    """The S&P 500's earnings rule's numbers from smart-lab's quarterly IFRS table: the last twelve months' net
    income (its LTM column) and the last period's (a quarter, or a half year where the company reports twice a
    year: Mother & Child, EMC), bn RUB. As reported: the one-off items stay in, as in the S&P's GAAP rule."""
    html = fetch(f"https://smart-lab.ru/q/{ticker}/f/q/MSFO/")
    head = re.search(r'<tr class="header_row">(.*?)</tr>', html, re.S)
    m = re.search(r'<tr[^>]*field="net_income"[^>]*>(.*?)</tr>', html, re.S)
    if not head or not m:
        return None
    cols = [re.sub(r"<[^>]+>", "", c).strip() for c in re.findall(r"<t[hd][^>]*>(.*?)</t[hd]>", head.group(1), re.S)]
    cells = re.findall(r"<t[hd][^>]*>(.*?)</t[hd]>", m.group(1), re.S)
    ltm, last, period = None, None, None
    for c, v in zip(cols[::-1], cells[::-1]):   # lined up from the right, as the annual table
        if c.startswith("LTM"):
            ltm = num(v)
        elif re.fullmatch(r"\d{4}Q\d", c) and last is None and num(v) is not None:
            last, period = num(v), c
    if ltm is None and last is None:
        return None
    return {"ltm": ltm, "last": last, "period": period, "src": "smart-lab"}


def profit_yahoo(ticker: str) -> dict | None:
    """The same from Yahoo: the trailing twelve months' net income and the last quarter's. A company reporting
    twice a year (Nestle, Rolls-Royce) has no quarters there: the twelve months alone."""
    p2 = int(time.time())
    p1 = p2 - 2 * 365 * 86400
    data = json.loads(fetch(f"https://query2.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/{ticker}"
                            f"?symbol={ticker}&type=trailingNetIncome,quarterlyNetIncome&period1={p1}&period2={p2}"))
    got = {}
    for s_ in data.get("timeseries", {}).get("result", []):
        t = s_["meta"]["type"][0]
        items = [it for it in (s_.get(t) or []) if it and it.get("reportedValue")]
        if items:
            got[t] = max(items, key=lambda it: it["asOfDate"])
    if not got:
        return None
    tr, q = got.get("trailingNetIncome"), got.get("quarterlyNetIncome")
    return {"ltm": tr["reportedValue"]["raw"] / 1e9 if tr else None, "last": q["reportedValue"]["raw"] / 1e9 if q else None,
            "period": q["asOfDate"] if q else None, "src": "yahoo"}


def profit_score(p):   # 10 or 0: the S&P 500's rule -- the last four quarters' sum and the last quarter both above zero
    if not p or p.get("ltm") is None:
        return None
    return 10.0 if p["ltm"] > 0 and (p.get("last") is None or p["last"] > 0) else 0.0


_crumb = None
_opener = None


def yahoo_summary(ticker: str, modules: str) -> dict:
    """Yahoo's quote summary (needs a cookie and a crumb, got once)."""
    global _crumb, _opener
    import http.cookiejar
    if _opener is None:
        _opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
        try:
            _opener.open(urllib.request.Request("https://fc.yahoo.com", headers=UA), timeout=30)
        except Exception:
            pass   # a 404 that still sets the cookie
        _crumb = _opener.open(urllib.request.Request("https://query1.finance.yahoo.com/v1/test/getcrumb", headers=UA), timeout=30).read().decode()
    url = f"https://query2.finance.yahoo.com/v10/finance/quoteSummary/{ticker}?modules={modules}&crumb={_crumb}"
    return json.loads(_opener.open(urllib.request.Request(url, headers=UA), timeout=30).read())["quoteSummary"]["result"][0]


def yahoo_price(ticker: str) -> dict | None:
    """The market cap now, bn, in its quote currency (an ADR's in USD while its report is in TWD)."""
    pr = yahoo_summary(ticker, "price").get("price", {})
    mcap, ccy = (pr.get("marketCap") or {}).get("raw"), pr.get("currency")
    if not mcap or not ccy:
        return None
    # London quotes in pence, but Yahoo's market cap there is in pounds already (Rolls-Royce: 116 bn)
    ccy = {"GBp": "GBP", "GBX": "GBP", "ZAc": "ZAR", "ILA": "ILS"}.get(ccy, ccy)
    return {"mcap": mcap / 1e9, "ccy": ccy, "date": date.today().isoformat()}


def moex_caps() -> dict:
    """Every share's market cap on MOEX's main board now, bn RUB (MOEX ISS: the Russian root, russian_ca.py)."""
    from russian_ca import open_url
    url = ("https://iss.moex.com/iss/engines/stock/markets/shares/boards/TQBR/securities.json"
           "?iss.meta=off&iss.only=marketdata&marketdata.columns=SECID,ISSUECAPITALIZATION")
    with open_url(urllib.request.Request(url, headers=UA), timeout=30) as r:
        data = json.loads(r.read())
    return {sec: cap / 1e9 for sec, cap in data["marketdata"]["data"] if cap}


def ru_cap(t, caps, cfg):
    """A company's market cap: its share classes summed (Sberbank's ordinary and pref); a class not traded
    (Transneft's ordinary) by a scale on the traded one."""
    m = cfg["moex_classes"].get(t, t)
    secids, scale = (m["secids"], m["scale"]) if isinstance(m, dict) else ([m] if isinstance(m, str) else m, 1)
    if not all(caps.get(x) for x in secids):
        return None
    return scale * sum(caps[x] for x in secids)


def fx_rate(a: str, b: str) -> float:
    """How many b one a buys, Yahoo's last close."""
    if a == b:
        return 1.0
    d = json.loads(fetch(f"https://query1.finance.yahoo.com/v8/finance/chart/{a}{b}=X?range=5d&interval=1d"))
    return d["chart"]["result"][0]["meta"]["regularMarketPrice"]


def yahoo_people(ticker: str) -> dict | None:
    """The CEO's name and the insiders' share, from Yahoo's quote summary."""
    r = yahoo_summary(ticker, "assetProfile,majorHoldersBreakdown")
    officers = r.get("assetProfile", {}).get("companyOfficers", [])
    ceo = next((o.get("name") for o in officers if re.search(r"\bCEO\b|Chief Executive", o.get("title", ""))), None)
    ins = r.get("majorHoldersBreakdown", {}).get("insidersPercentHeld", {}).get("raw")
    return {"ceo": " ".join(ceo.split()) if ceo else None, "insiders": None if ins is None else round(100 * ins, 2)}


def cbr_n10(regnum: int) -> dict | None:
    """A Russian bank's own N1.0 (total capital adequacy) from the Bank of Russia's form 135, the latest
    month published (it comes out with a ~1 month lag): {"ratio", "date"}."""
    today = date.today()
    for back in range(0, 4):
        y, m = today.year, today.month - back
        while m <= 0:
            y, m = y - 1, m + 12
        dt = f"{y}-{m:02d}-01"
        html = fetch(f"https://www.cbr.ru/banking_sector/credit/coinfo/f135/?regnum={regnum}&dt={dt}")
        text = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", html))
        hit = re.search(r"Н1\.0 ([\d]+,[\d]+)", text)
        if hit:
            return {"ratio": float(hit.group(1).replace(",", ".")), "date": dt}
    return None


# ---- events: what may have changed a hand grade (management, owners) -- shown to check by hand ----
EVENT_DAYS = 30
SEC_UA = {"User-Agent": "erp-quality-rating research-script contact@example.com"}   # SEC asks for a contact
# a change at the top or in the owners -- not any headline quoting the CEO
_ROLE = r"(?:гендиректор\w*|генеральн\w+ директор\w*|председател\w+ (?:правления|совета)|президент\w* компании|CEO)"
RU_EVENT_WORDS = re.compile(
    r"(?:назнач\w*|покин\w*|покида\w*|уход\w*|уйд\w*|ушел|ушёл|отставк\w*|освобо\w*|избра\w*|сменит\w*|смена|новы\w+|нового)"
    r"\W+(?:\w+\W+){0,3}" + _ROLE + r"|" + _ROLE + r"\W+(?:\w+\W+){0,3}(?:покида\w*|уход\w*|уйд\w*|ушел|ушёл|отставк\w*|назнач\w*|сменил\w*)|"
    r"(?:купил\w*|приобр\w*|продал\w*|продаж\w*|увеличил\w*|сократил\w*|снизил\w*|нарастил\w*)\W+(?:\w+\W+){0,4}(?:дол\w+|пакет\w*|\d+[,.]?\d*\s*% акций)|"
    r"оферт\w*|выкуп\w* (?:до|акций у)|допэмисси\w*|\bSPO\b|делистинг\w*|национализ\w*|смена (?:собственник|акционер|владельц)\w*|сменил\w* (?:собственник|акционер|владельц)\w*",
    re.I)


# headlines that match the words above but change nothing about the owners or the management
RU_EVENT_NOISE = re.compile(
    r"облигац|купон|"                                                        # bonds
    r"(?:увеличил|нарастил|приобр[её]л|купил|довел|довёл)\w*\s+(?:\w+\s+){0,2}дол\w*\s+в\b|"      # buying into a subsidiary
    r"—\s*(?:ген|фин)?директор|^(?:ген|фин)директор[^:]{0,60}:|—\s*пресс-служб|"      # a quote, not an event
    r"акци\w+ [\w-]+ (?:упали|выросли|подорожали|подешевели|растут|падают)|"         # the price moving
    r"мотивац|допэмисси|обратн\w+ выкуп|выкуплено|"         # new shares (the capital is fetched; the owners stay), buybacks
    r"не получал|ничего неизвестно",
    re.I)

# the company's names in Russian headlines: smart-lab's feed of a ticker carries the market's news too
RU_STEMS = {
    "SBER": r"Сбер", "VTBR": r"ВТБ", "T": r"Т-Технолог|Т-Банк|ТБанк|Тинькофф", "DOMRF": r"ДОМ\.?РФ", "MOEX": r"Мосбирж|Московск\w+ бирж",
    "YDEX": r"Яндекс", "OZON": r"Озон|Ozon", "MTSS": r"МТС", "MGNT": r"Магнит", "X5": r"X5|Икс 5|ИКС 5|Пятёрочк|Пятерочк",
    "HEAD": r"HeadHunter|Хедхантер|hh\.ru", "CNRU": r"Циан|ЦИАН", "POSI": r"Positive|Позитив", "ASTR": r"Астра",
    "MDMG": r"Мать и дитя|МД Медикал|MD Medical", "PLZL": r"Полюс", "GMKN": r"Норникел|Норильск", "PHOR": r"ФосАгро",
    "CHMF": r"Северстал", "NLMK": r"НЛМК", "LKOH": r"Лукойл|ЛУКОЙЛ", "ROSN": r"Роснефт", "GAZP": r"Газпром(?!\s*нефт)",
    "NVTK": r"Новатэк|НОВАТЭК", "SNGSP": r"Сургут", "IRAO": r"Интер РАО", "VKCO": r"\bVK\b|ВКонтакте",
    "TRNFP": r"Транснефт", "SMLT": r"Самол[её]т", "AFKS": r"АФК|Систем[аы]\b", "RUAL": r"Русал|РУСАЛ", "MTLR": r"Мечел",
    "SGZH": r"Сегеж", "ETLN": r"Эталон", "RTKM": r"Ростелеком", "LSRG": r"\bЛСР\b|\bLSR\b", "AFLT": r"Аэрофлот",
    "NMTP": r"НМТП|Новороссийск\w* морск", "ELFV": r"ЭЛ5|Энел", "LSNGP": r"Ленэнерго", "MRKC": r"Россети Центр",
    "GEMC": r"\bЕМС\b|Юнайтед Медикал|\bEMC\b", "PRMD": r"Промомед", "OZPH": r"Озон Фарм", "APTK": r"36[,.]6",
}


def sec_get(url: str) -> str:
    for attempt in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=SEC_UA), timeout=60) as r:
                return r.read().decode("utf-8", errors="replace")
        except Exception:
            if attempt == 2:
                raise
            time.sleep(2)


def sec_events(cik: int, since: date, name: str = "") -> list[dict]:
    """A US company's filings since `since` that touch the management or the owners: an 8-K item 5.02
    naming the CEO (a change of the chief executive), an 8-K item 2.01 (an acquisition done), a Schedule
    13D (a holder of 5%+ who means to influence the company)."""
    sub = json.loads(sec_get(f"https://data.sec.gov/submissions/CIK{cik:010d}.json"))["filings"]["recent"]
    out = []
    for form, day, items, acc, doc in zip(sub["form"], sub["filingDate"], sub["items"], sub["accessionNumber"], sub["primaryDocument"]):
        if date.fromisoformat(day) < since:
            break
        url = f"https://www.sec.gov/Archives/edgar/data/{cik}/{acc.replace('-', '')}/{doc}"
        if form == "8-K" and "5.02" in (items or ""):
            # 5.02 is also every director and pay plan: only the ones about the chief executive
            text = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", sec_get(url))).replace("&#8217;", "'").replace("&#160;", " ")
            # "Chief Executive Officer" next to a change of the person (not a pay plan naming the CEO); the
            # sentence itself goes into the signal: a departure and a return read differently
            hit = re.search(r"(?:appoint|reappoint|reinstat|return|resign|retire|succe(?:ed|ssor)|step(?:ped|s)? down|depart|named|elect|promot)\w*\W+(?:\w+\W+){0,12}(?:as\s+)?(?:the\s+)?(?:Company's\s+)?(?:\w+'s\s+)?(?:President and\s+|President,\s+)?Chief Executive Officer"
                            r"|Chief Executive Officer\W+(?:\w+\W+){0,8}(?:will\s+)?(?:resign|retire|step(?:ped|s)? down|depart)", text, re.I)
            if hit:
                start = max(text.rfind(". ", 0, hit.start()) + 2, hit.start() - 250)
                end = text.find(". ", hit.end())
                sentence = text[start:end + 1 if end > 0 else hit.end() + 150].strip()
                out.append({"kind": "mgmt", "date": day, "text": "8-K 5.02: " + sentence[:300], "url": url})
            time.sleep(0.15)
        elif form == "8-K" and "2.01" in (items or ""):
            out.append({"kind": "moat", "date": day, "text": "8-K 2.01: an acquisition or a sale completed", "url": url})
        elif form in ("SC 13D", "SCHEDULE 13D"):
            # a new 5%+ holder who means to influence -- only if this company is the issuer, not the filer
            # (a bank or Berkshire files 13Ds about the companies it holds); amendments are left out
            head = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", sec_get(url)))[:6000]
            if name and re.search(re.escape(name.split()[0]), head, re.I) and re.search(r"Name of Issuer|issuer", head, re.I):
                out.append({"kind": "mgmt", "date": day, "text": f"{form}: a new 5%+ holder who means to influence the company", "url": url})
            time.sleep(0.15)
    return out


# The stocks watched for a good report (table price_watch, the banner over the tabs), from the SEC's own
# data (Yahoo is left out: 21.12.2026). cik; base: the year's first nine months, bn, where no 10-Q gave them --
# Anthropic went public after its third quarter, they are in its prospectus (S-1/A, 11.2026).
REPORT_WATCH = {
    "ANT": {"cik": 2130357, "base": {"start": "2026-01-01", "end": "2026-09-30", "revenue": 33.242,
                                     "operating_income": -1.260, "cfo": 6.569, "capex": 0.925}},
}
REPORT_TAGS = {
    "revenue": ["RevenueFromContractWithCustomerExcludingAssessedTax", "Revenues", "RevenueFromContractWithCustomerIncludingAssessedTax"],
    "operating_income": ["OperatingIncomeLoss"],
    "cfo": ["NetCashProvidedByUsedInOperatingActivities"],
    "capex": ["PaymentsToAcquirePropertyPlantAndEquipment", "PaymentsToAcquireProductiveAssets"],
}


def quarter_of(spans: dict, end: str):
    """The figure of the quarter ending on `end` from {(start, end): value}: as reported, or the year to date
    less the year to date a quarter earlier (an annual report has no fourth quarter, a cash flow only the
    year to date)."""
    days = lambda x, y: (date.fromisoformat(y) - date.fromisoformat(x)).days
    for (s, e), v in spans.items():
        if e == end and 80 <= days(s, e) <= 100:
            return v
    for (s, e), v in spans.items():
        if e != end:
            continue
        for (s2, e2), v2 in spans.items():
            if s2 == s and 80 <= days(e2, end) <= 100:
                return v - v2
    return None


def report_from_facts(facts: dict, base: dict | None = None) -> dict | None:
    """The last reported quarter's revenue, operating income and free cash flow (operating cash flow less the
    purchases of property and equipment), bn, from the SEC's companyfacts; what isn't there is None."""
    gaap = facts.get("facts", {}).get("us-gaap", {})
    spans = {}
    for k, tags in REPORT_TAGS.items():
        best = {}
        for tag in tags:   # a company changes tags over the years: the one with the latest figures
            got = {(x["start"], x["end"]): x["val"] / 1e9 for x in gaap.get(tag, {}).get("units", {}).get("USD", [])
                   if x.get("start") and x.get("form", "").split("/")[0] in ("10-K", "10-Q")}
            if got and (not best or max(e for _, e in got) > max(e for _, e in best)):
                best = got
        spans[k] = best
    ends = [e for v in spans.values() for _, e in v]
    if not ends:
        return None
    if base:
        for k in spans:
            spans[k].setdefault((base["start"], base["end"]), base[k])
    period = max(ends)
    q = {k: quarter_of(v, period) for k, v in spans.items()}
    fcf = q["cfo"] - q["capex"] if q["cfo"] is not None and q["capex"] is not None else None
    r = lambda x: None if x is None else round(x, 3)
    return {"period": period, "revenue": r(q["revenue"]), "operating_income": r(q["operating_income"]), "fcf": r(fcf), "src": "sec"}


def report_sec(w: dict) -> dict | None:
    return report_from_facts(json.loads(sec_get(f"https://data.sec.gov/api/xbrl/companyfacts/CIK{w['cik']:010d}.json")), w.get("base"))


def smartlab_events(ticker: str, since: date, stems: str = "") -> list[dict]:
    """A Russian company's news on smart-lab since `since` whose headline is about the management or the
    owners (a new CEO or chairman, a stake bought or sold, an offer, an SPO, sanctions)."""
    html = fetch(f"https://smart-lab.ru/forum/news/{ticker}/")
    out, today = [], date.today()
    for d, m, href, title in re.findall(r'(\d{2})/(\d{2})\s*<a href="(/blog/[^"]+)" title="([^"]+)"', html):
        day = date(today.year, int(m), int(d))
        if day > today:   # the list shows day/month only: a later date is last year's
            day = date(today.year - 1, int(m), int(d))
        if day < since:
            continue
        title = title.replace("&quot;", '"').replace("&laquo;", "«").replace("&raquo;", "»")
        own = re.search(stems, title, re.I) if stems else None
        # another rated company named after this one: this one is acting on it (T-Technologies' offer for
        # Cian is Cian's news, not T's)
        acted_on = own and any(re.search(s, title[own.end():], re.I) for k, s in RU_STEMS.items() if s != stems)
        if RU_EVENT_WORDS.search(title) and not RU_EVENT_NOISE.search(title) and (not stems or own) and not acted_on:
            out.append({"kind": "mgmt", "date": day.isoformat(), "text": title[:200], "url": "https://smart-lab.ru" + href})
    return out


def roce_score(r):   # 0..10
    return 10.0 if r == INF else 10 / (1 + math.exp(-(r - 17.5) / 1.2))


def debt_score(x, center=2.0, width=0.5):   # 0..10
    return 10 / (1 + math.exp((x - center) / width))


def pct(ebit, cap):
    if ebit is None:
        return None
    return 100 * ebit / cap if cap > 0 else (INF if ebit > 0 else None)


def without_one_off(r, items):
    """smart-lab's figures less a year's one-off items (quality_inputs.json one_off: ELFV's 2025 impairment
    reversal made its EBIT 18.7 bn, 12.6 from ordinary activities): a copy, the stored raw stays as reported."""
    r = copy.deepcopy(r)
    for y, it in items.items():
        # EBITDA less the same as EBIT unless given apart (Aeroflot's on smart-lab is its adjusted one already: 0)
        cut = {"operating_income": it.get("ebit", 0), "ebitda": it.get("ebitda", it.get("ebit", 0)), "net_income": it.get("net_income", 0)}
        if str(r.get("year")) == y:
            for f, v in cut.items():
                if r.get(f) is not None:
                    r[f] -= v
        h = (r.get("hist") or {}).get(y)
        if h:
            if h.get("ebit") is not None:
                h["ebit"] -= cut["operating_income"]
            if h.get("net_income") is not None:
                h["net_income"] -= cut["net_income"]
    return r


def ru_numbers(t, r, cfg):
    debt, nd, note = r.get("debt"), r.get("net_debt"), None
    # only while smart-lab has no debt for the year: once it does, the report's own
    if t in cfg["debt_fix"] and debt is None:
        fx = cfg["debt_fix"][t]
        debt, nd, note = fx["debt"], fx["net_debt"], fx["note"]
    debt_part = {"debt": debt, "cash": None if debt is None or nd is None else debt - nd, "net_debt": nd, "ebitda": r.get("ebitda"),
                 "nd_ebitda": nd / r["ebitda"] if nd is not None and r.get("ebitda") else None, "year": r["year"], "debt_note": note}
    if t in cfg["financials"]["ru"]:
        return {"kind": "ROE", "ret": r.get("roe"), **debt_part}
    ebit = r.get("operating_income")
    cap = (r.get("net_assets") or 0) + (debt or 0)
    cap_nc = (r.get("net_assets") or 0) + (nd if nd is not None else (debt or 0))
    out = {"kind": "ROCE", "ebit": ebit, "cap": cap, "cap_nocash": cap_nc, "roce": pct(ebit, cap), "roce_nocash": pct(ebit, cap_nc),
           **debt_part}
    bank = cfg["bank_client_funds"].get(t)
    if bank:
        # an own bank: its clients' money out of the debt -- the business' own capital; the cash stays in
        # (a marketplace's cash is largely the sellers' money too)
        out["cap_exbank"] = cap - bank["value"]
        out["roce_exbank"] = pct(ebit, out["cap_exbank"])
        out["bank_funds"] = bank
        if bank.get("net_debt_ex_bank") is not None and out.get("ebitda"):
            # the company's own net debt without its bank (MTS reports it): the bank's deposits and cash both out
            out["net_debt"] = bank["net_debt_ex_bank"]
            out["nd_ebitda"] = bank["net_debt_ex_bank"] / out["ebitda"]
            out["debt_note"] = "net debt without the bank, as the company reports it"
    return out


def us_numbers(t, r, fin, cfg):
    ebit = r.get("EBIT")
    cash = r.get("CashCashEquivalentsAndShortTermInvestments") or 0
    debt = r.get("TotalDebt")
    note = None
    if debt is None and (r.get("LongTermDebtAndCapitalLeaseObligation") is not None or r.get("CurrentDebtAndCapitalLeaseObligation") is not None):
        # no total in Yahoo (Exxon 2025): long-term + current borrowings, leases included
        debt = (r.get("LongTermDebtAndCapitalLeaseObligation") or 0) + (r.get("CurrentDebtAndCapitalLeaseObligation") or 0)
        note = "long-term + current borrowings (no total in Yahoo)"
    if debt is None and t in cfg["no_debt"]:   # no borrowings at all: Yahoo shows none
        debt = 0.0
    e = r.get("EBITDA") or ebit
    dcash = cash
    fa = cfg["finance_arm"].get(t)
    if fa:
        # a lending arm's debt funds its loans to clients: the company's own debt and cash without it
        debt, dcash = fa["debt"], fa.get("cash", cash)
        note = fa["what"]
    nd = None if debt is None else debt - dcash
    debt_part = {"debt": debt, "cash": dcash, "net_debt": nd, "ebitda": e,
                 "nd_ebitda": nd / e if nd is not None and e and e > 0 else None, "year": r["end"][:7], "debt_note": note}
    if t in fin:
        eq = r.get("StockholdersEquity")
        return {"kind": "ROE", "ret": 100 * r["NetIncome"] / eq if eq else None, **debt_part}
    # goodwill and acquired intangibles out, as Greenblatt's tangible capital: a big acquisition's price
    # (Linde-Praxair, S&P-IHS Markit, AbbVie-Allergan) isn't capital the business runs on
    # pharma: goodwill only -- the drug rights bought with a company are what earns the revenue
    goodwill = (r.get("Goodwill") or 0) if t in cfg["goodwill_only"] else (r.get("GoodwillAndOtherIntangibleAssets") or r.get("Goodwill") or 0)
    cap = r["TotalAssets"] - (r.get("CurrentLiabilities") or 0) - goodwill
    return {"kind": "ROCE", "goodwill": goodwill, "ebit": ebit, "cap": cap, "cap_nocash": cap - cash, "roce": pct(ebit, cap), "roce_nocash": pct(ebit, cap - cash),
            **debt_part}


def capital_score(headroom, center=1.5, width=0.75):   # 0..10: a bank's capital ratio above its minimum with buffers, pp
    return 10 / (1 + math.exp(-(headroom - center) / width))


def pick(t, n, cfg):
    """The ROCE the rating takes, and why."""
    if n.get("roce_exbank") is not None:
        return n["roce_exbank"], "without the bank's client funds"
    if t in cfg["own_bank"]:
        return n["roce"], "plain: own bank"
    if n["cap_nocash"] <= 0:
        return n["roce"], "plain: capital without cash <= 0"
    return n["roce_nocash"], "without cash"


def signals(t, c, raw_r, people, cfg):
    """What may have made a hand grade stale -- shown on the tab to check by hand, never changes a score.
    Moat: the operating margin (EBIT / revenue) falling three years running, by 3 pp and a fifth of it at
    least (not for commodity producers: their margin follows the prices); the ROCE (as the rating takes it)
    under 15% in most of the last four years while the moat is graded 8+ (a moat keeps returns high) -- not
    for an own bank (deposits in the history) or a REIT / utility (scored by another measure).
    Management (US, Yahoo): the CEO is not the one the grade was made with; the insiders' share fell by a
    quarter or more."""
    out = []
    hist = (raw_r or {}).get("hist") or {}
    ys = sorted(y for y, h in hist.items() if h.get("revenue") and h.get("ebit") is not None)[-5:]
    m = [100 * hist[y]["ebit"] / hist[y]["revenue"] for y in ys]
    commodity = (c.get("moat_cells") or "")[3:4] == "R"   # price set by the commodity market: a falling margin is the cycle
    if t in cfg["state_tariff"]:
        # the state sets the price (Transneft): the margin and the ROCE are the regulator's choice, not the moat's
        # strength -- the ROCE and growth scores already take them in
        return []
    # a real slide, not a drift: at least 3 pp and a fifth of the margin over the three years
    if len(m) >= 4 and m[-1] < m[-2] < m[-3] < m[-4] and not commodity and m[-4] - m[-1] >= 3 and m[-1] <= 0.8 * m[-4]:
        out.append({"kind": "moat", "text": f"operating margin falling 3 years running: {' → '.join(f'{x:.0f}%' for x in m[-4:])}"})
    cells = c.get("moat_cells")
    if cells:
        moat = 10 * sum(w * cfg["mgmt_cell_values"][ch] for w, ch in zip(cfg["moat_column_weights"], cells))
        # the ROCE the rating takes: without the cash, but the plain one for an own bank or no capital without the cash
        def roce_y(h):
            g = h.get("gw", 0) if t in cfg["goodwill_only"] else h.get("gw_all", 0)
            nc = h["capital_nocash"] - g if h.get("capital_nocash") is not None else None
            cap = (h["capital"] - g if h.get("capital") is not None else None) if t in cfg["own_bank"] or not nc or nc <= 0 else nc
            return 100 * h["ebit"] / cap if h.get("ebit") is not None and cap and cap > 0 else None
        rs = [x for x in (roce_y(hist[y]) for y in sorted(hist)[-4:]) if x is not None]
        # not where the ROCE history misleads: an own bank's deposits in it, or a REIT / utility scored by another measure
        skip = t in cfg["own_bank"] or any(t in g["tickers"] for g in cfg["roce_substitute"].values())
        if moat >= 8 and not skip and len(rs) >= 3 and sum(r < 15 for r in rs) > len(rs) / 2:
            out.append({"kind": "moat", "text": f"moat graded {moat:.1f}, but ROCE under 15% in {sum(r < 15 for r in rs)} of {len(rs)} years"})
    base = cfg.get("people_baseline", {}).get(t)
    if people and base:
        if base.get("ceo") and people.get("ceo") and people["ceo"] != base["ceo"]:
            out.append({"kind": "mgmt", "text": f"new CEO: {people['ceo']} (graded with {base['ceo']})"})
        bi, ni = base.get("insiders"), people.get("insiders")
        if bi and ni is not None and bi - ni >= 1 and ni <= 0.75 * bi:
            out.append({"kind": "mgmt", "text": f"insiders' share fell: {bi:.1f}% → {ni:.1f}%"})
    return out


def value(t, r, row, pr, cfg, fx):
    """The earnings yield at today's price, %: what the business earns per unit of what it costs.
    EBIT / EV (EV = market cap + debt - cash, in the report's currency); a bank or insurer: net income /
    market cap (its debt is its raw material); a REIT or utility: EBITDA / EV (depreciation is their big cost
    that isn't a cash one)."""
    k = (pr["ccy"], row["ccy"])
    if k not in fx:
        fx[k] = fx_rate(*k)
    mcap = pr["mcap"] * fx[k]
    debt, cash = row.get("debt") or 0, row.get("cash") or 0
    ev = mcap + debt - cash
    if row.get("kind") == "ROE":
        metric, earn, base = "E/P", r.get("NetIncome"), mcap
    elif any(t in g["tickers"] for g in cfg["roce_substitute"].values()):
        metric, earn, base = "EBITDA/EV", r.get("EBITDA"), ev
    else:
        metric, earn, base = "EBIT/EV", r.get("EBIT"), ev
    return {"metric": metric, "mcap": mcap, "ev": ev, "price_date": pr["date"],
            "yield": 100 * earn / base if earn is not None and base and base > 0 else None}


def mgmt_from_cells(cells, cfg):   # 0..10
    v = cfg["mgmt_cell_values"]
    return 10 * sum(w * v[c] for w, (c, _) in zip(cfg["mgmt_column_weights"], cells))


def clean(x):
    """JSON has no Infinity."""
    if isinstance(x, float):
        return None if math.isnan(x) else ("inf" if x == INF else round(x, 4))
    if isinstance(x, dict):
        return {k: clean(v) for k, v in x.items()}
    if isinstance(x, list):
        return [clean(v) for v in x]
    return x


_cfg = None


def sect(t, market, cfg=None):
    """The section a company is shown and weighted in: ru, us, eu (Europe), asia (Asia and CIS)."""
    global _cfg
    cfg = cfg or _cfg or json.loads(INPUTS.read_text())
    _cfg = cfg
    if market == "ru":
        return "ru"
    return next((k for k, v in cfg["region"].items() if t in v), "us")


def main():
    """--offline: the scores recomputed from the last run's reports (after editing quality_inputs.json)."""
    cfg = json.loads(INPUTS.read_text())
    old = json.loads(OUT.read_text()) if OUT.exists() else {}
    old_raw = old.get("raw", {})
    raw = {"ru": {}, "us": {}}
    offline = "--offline" in sys.argv
    if offline:
        raw = old_raw
    for market, fn in (() if offline else (("ru", smartlab), ("us", yahoo))):
        # Kaspi isn't on smart-lab: its Nasdaq report, from Yahoo
        tickers = ([t for t in cfg["ru"] if t not in cfg["yahoo_for_ru"]] if market == "ru"
                   else list(cfg["us"]) + cfg["yahoo_for_ru"])
        for t in tickers:
            try:
                r = fn(cfg[market][t].get("smartlab", t) if market == "ru" else cfg["us"].get(t, {}).get("yahoo", t))
            except Exception as e:
                print(f"{market} {t}: {e} -- the previous run's numbers kept", file=sys.stderr)
                r = old_raw.get(market, {}).get(t)
            raw[market][t] = r
            print(market, t, "ok" if r else "no data", flush=True)
            time.sleep(0.7)

    people = old.get("people", {}) if offline else {}
    if not offline:
        for t in cfg["us"]:
            try:
                people[t] = yahoo_people(cfg["us"][t].get("yahoo", t))
            except Exception as e:
                print(f"people {t}: {e} -- the previous run's kept", file=sys.stderr)
                people[t] = old.get("people", {}).get(t)
            time.sleep(0.4)
    cbr = old.get("cbr", {}) if offline else {}
    if not offline:
        for t, ca in cfg["capital_adequacy"].items():
            if ca.get("cbr_regnum"):
                try:
                    cbr[t] = cbr_n10(ca["cbr_regnum"]) or old.get("cbr", {}).get(t)
                except Exception as e:
                    print(f"cbr {t}: {e} -- the previous run's kept", file=sys.stderr)
                    cbr[t] = old.get("cbr", {}).get(t)
    # the price: each foreign company's market cap now (for the earnings yield against its quality)
    prices = old.get("prices", {}) if offline else {}
    if not offline:
        for t in cfg["us"]:
            try:
                prices[t] = yahoo_price(cfg["us"][t].get("yahoo", t)) or old.get("prices", {}).get(t)
            except Exception as e:
                print(f"price {t}: {e} -- the previous run's kept", file=sys.stderr)
                prices[t] = old.get("prices", {}).get(t)
            time.sleep(0.3)
    caps_ru = old.get("caps_ru", {}) if offline else {}
    if not offline:
        try:
            caps_ru = moex_caps()
        except Exception as e:
            print(f"moex caps: {e} -- the previous run's kept", file=sys.stderr)
            caps_ru = old.get("caps_ru", {})
    # the S&P 500's earnings rule (a score, weight 0 for now)
    profit = old.get("profit", {}) if offline else {}
    if not offline:
        for t in cfg["ru"]:
            try:
                profit[t] = (profit_yahoo(cfg["us"].get(t, {}).get("yahoo", t)) if t in cfg["yahoo_for_ru"]
                             else profit_smartlab(cfg["ru"][t].get("smartlab", t))) or old.get("profit", {}).get(t)
            except Exception as e:
                print(f"profit {t}: {e} -- the previous run's kept", file=sys.stderr)
                profit[t] = old.get("profit", {}).get(t)
            time.sleep(0.5)
        for t in cfg["us"]:
            try:
                profit[t] = profit_yahoo(cfg["us"][t].get("yahoo", t)) or old.get("profit", {}).get(t)
            except Exception as e:
                print(f"profit {t}: {e} -- the previous run's kept", file=sys.stderr)
                profit[t] = old.get("profit", {}).get(t)
            time.sleep(0.3)
    reports = dict(old.get("reports", {}))
    if not offline:
        for t, w in REPORT_WATCH.items():
            try:
                reports[t] = report_sec(w) or reports.get(t)
            except Exception as e:
                print(f"report {t}: {e}")
    events = old.get("events", {}) if offline else {}
    if not offline:
        since = date.today().fromordinal(date.today().toordinal() - EVENT_DAYS)
        try:
            ciks = {v["ticker"]: v["cik_str"] for v in json.loads(sec_get("https://www.sec.gov/files/company_tickers.json")).values()}
        except Exception as e:
            print(f"sec tickers: {e}", file=sys.stderr)
            ciks = {}
        for t in cfg["us"]:
            if t in ciks:
                try:
                    events[t] = sec_events(ciks[t], since, cfg["us"][t]["name"])
                except Exception as e:
                    print(f"sec {t}: {e}", file=sys.stderr)
                time.sleep(0.15)
        for t, c in cfg["ru"].items():
            try:
                events[t] = smartlab_events(c.get("smartlab", t), since, RU_STEMS.get(t, ""))
            except Exception as e:
                print(f"smart-lab news {t}: {e}", file=sys.stderr)
            time.sleep(0.5)
    fx = {}
    out = {"updated": date.today().isoformat(), "weights": cfg["weights"], "weights_without_politics": cfg["weights_without_politics"], "raw": raw, "people": people, "cbr": cbr, "events": events, "prices": prices, "caps_ru": caps_ru, "profit": profit, "reports": reports, "profit_fail_factor": cfg.get("profit_fail_factor", 1)}
    for market in ("ru", "us"):
        rows = []
        for t, c in cfg[market].items():
            r = raw["us"].get(t) if t in cfg["yahoo_for_ru"] else raw[market].get(t)
            one_off = cfg.get("one_off", {}).get(t) if market == "ru" and t not in cfg["yahoo_for_ru"] else None
            if r and one_off:
                r = without_one_off(r, one_off)
            fin = set(cfg["financials"][market]) | (set(cfg["yahoo_for_ru"]) if market == "ru" else set())
            n = None
            if r:
                n = us_numbers(t, r, fin, cfg) if (market == "us" or t in cfg["yahoo_for_ru"]) else ru_numbers(t, r, cfg)
            h_roce, h_debt, h_mgmt, h_moat = c["hand"]
            row = {"ticker": t, "name": c["name"], "moat": c["moat"], **(n or {"kind": None})}
            if one_off and n:
                row["one_off"] = "; ".join(f"{y}: {v['note']}" for y, v in one_off.items())
            # report_ccy: where Yahoo labels the report wrong (Nebius: "RUB", a leftover of Yandex N.V.; the sums are dollars)
            row["ccy"] = c.get("report_ccy") or (r or {}).get("currency") or ("RUB" if market == "ru" and t not in cfg["yahoo_for_ru"] else "USD")
            if c.get("debt_hand_note"):
                row["debt_hand_note"] = c["debt_hand_note"]
            if n and n["kind"] == "ROE":
                row["ret"], row["basis"] = n["ret"], "ROE"
            elif n:
                row["ret"], row["basis"] = pick(t, n, cfg)
            else:
                row["ret"], row["basis"] = None, "by hand"
            s_roce = roce_score(row["ret"]) if row["ret"] is not None else 5 * h_roce
            if row.get("kind") == "ROE" and row["ret"] is not None:
                # a bank's ROE on its own scale: a good one (RU 20-30%, US 15-20%) close to 10
                rs = cfg["roe_scale"][cfg["weights_as"].get(t, sect(t, market))]
                s_roce = 10 / (1 + math.exp(-(row["ret"] - rs["center"]) / rs["width"]))
            sub = next((g for g in cfg["roce_substitute"].values() if t in g["tickers"]), None)
            if sub and r:
                # REITs and utilities: their industry's measure against its own centre instead of ROCE
                if sub["metric"] == "roe":
                    eq = r.get("StockholdersEquity")
                    val = 100 * r["NetIncome"] / eq if eq and eq > 0 else None
                else:
                    val = 100 * r["EBITDA"] / r["TotalAssets"] if r.get("EBITDA") and r.get("TotalAssets") else None
                if val is not None:
                    row["roce_sub"] = {"value": val, "label": sub["label"], "center": sub["center"]}
                    row["basis"] = sub["label"]
                    s_roce = 10 / (1 + math.exp(-(val - sub["center"]) / sub["width"]))
            nd = row.get("nd_ebitda")
            ca = cfg["capital_adequacy"].get(t)
            if ca and ca.get("cbr_regnum") and cbr.get(t):
                # the Bank of Russia's monthly figure over the hand-set one
                ca = {**ca, **cbr[t], "what": "N1.0 of the bank (Bank of Russia, form 135)",
                      "source": f"https://www.cbr.ru/banking_sector/credit/coinfo/f135/?regnum={ca['cbr_regnum']}"}
            if ca:   # a bank: debt is its raw material -- its capital cushion instead
                row["capital"] = ca
                s_debt = capital_score(ca["ratio"] - ca["min"], ca.get("center", 1.5), ca.get("width", 0.75))
                row["nd_ebitda"] = None
            else:
                rd, td = cfg["regulated_debt"], cfg["telecom_debt"]
                if t in rd["tickers"]:   # REITs and utilities: a high debt is their norm
                    row["debt_regulated"] = True
                    s_debt = debt_score(nd, rd["center"], rd["width"]) if nd is not None else 5 * h_debt
                elif t in td["tickers"]:   # telecoms: steady subscription income
                    row["debt_telecom"] = True
                    s_debt = debt_score(nd, td["center"], td["width"]) if nd is not None else 5 * h_debt
                else:
                    s_debt = debt_score(nd) if nd is not None else 5 * h_debt
                if (row.get("ebitda") or 0) < 0 and (row.get("net_debt") or 0) > 0:
                    # a loss before interest and a net debt: the ratio's sign flips (Segezha's -1.9 read as no debt)
                    s_debt = 0
                    row["debt_note"] = "EBITDA negative: the debt can't be served from the business"
            if c.get("mgmt_cells"):
                cells = [list(x) for x in c["mgmt_cells"]]
                lc = cfg["long_ceo"].get(t)
                ceo_now = ((people.get(t) or {}).get("ceo") or "") if market == "us" else ""
                if (lc and cells[1][0] == "R" and date.today().year - lc["since"] >= 8 and s_roce >= 8
                        and (not ceo_now or lc["name"].lower() in ceo_now.lower().replace("é", "e").replace("ç", "c"))):
                    # a hired CEO long at the helm with the returns to show for it: not an owner, but not nobody
                    cells[1] = ["Y", f"Long-serving CEO with results ({lc['name']}, since {lc['since']})"]
                    ol = cfg["owner_like_ceo"].get(t)
                    if ol:   # the second step: rebuilt the company, runs it like an owner
                        cells[1] = ["G", f"Hired, runs it like an owner: {ol['what']} ({lc['name']}, since {lc['since']})"]
                row["mgmt_cells"], row["mgmt_src"] = cells, c["src"]
                s_mgmt = mgmt_from_cells(cells, cfg)
                if cells != [list(x) for x in c["mgmt_cells"]]:
                    # the page's switch: the lecture's rule as it is (the hired CEO red) side by side
                    row["mgmt_cells_strict"] = [list(x) for x in c["mgmt_cells"]]
                    row["mgmt_strict"] = mgmt_from_cells(c["mgmt_cells"], cfg)
            else:
                s_mgmt = 5 * h_mgmt
            if c.get("moat_cells"):
                v = cfg["mgmt_cell_values"]
                row["moat_cells"] = [[ch, cfg["moat_labels"][i][ch]] for i, ch in enumerate(c["moat_cells"])]
                s_moat = 10 * sum(w * v[ch] for w, ch in zip(cfg["moat_column_weights"], c["moat_cells"]))
            else:
                s_moat = 5 * h_moat
            # a company listed in the world section but judged as a CIS one (Kaspi): the Russian weights and ROE scale
            s_pol = None
            if c.get("politics_cells"):
                # Russia: the end of the war and of the sanctions -- a scenario bet with a moderate weight
                v = cfg["mgmt_cell_values"]
                row["politics_cells"] = [[ch, cfg["politics_labels"][i][ch]] for i, ch in enumerate(c["politics_cells"])]
                s_pol = 10 * sum(w_ * v[ch] for w_, ch in zip(cfg["politics_column_weights"], c["politics_cells"]))
            w = cfg["weights"][cfg["weights_as"].get(t, sect(t, market))]
            if t in cfg["weights_as"]:
                row["weights_as"] = cfg["weights_as"][t]
            row["scores"] = {"roce": s_roce, "debt": s_debt, "mgmt": s_mgmt, "moat": s_moat,
                             "debt_by_hand": nd is None and not ca, "roce_by_hand": row["ret"] is None}
            row["signals"] = signals(t, c, r, people.get(t) if market == "us" else None, cfg)
            # filings and news of the last 30 days about the management or the owners
            row["signals"] += [{"kind": e["kind"], "text": f"{e['date']}: {e['text']}", "url": e["url"]} for e in events.get(t, [])]
            if row.get("capital") and (date.today() - date.fromisoformat(row["capital"]["date"])).days > 183:
                # a hand-set capital ratio over half a year old: time to take the bank's latest report
                row["signals"].append({"kind": "data", "text": f"capital adequacy as of {row['capital']['date']}: over 6 months old, update quality_inputs.json"})
            row["scores"]["politics"] = s_pol
            s_profit = profit_score(profit.get(t))
            row["scores"]["profit"] = s_profit
            if profit.get(t):
                row["profit"] = profit[t]
            if market == "us":   # the GICS sector (the Foreign selection view splits the basket's sector shares)
                row["sector"] = next((k for k, v in cfg["gics_sector"].items() if t in v), None)
            else:                # the Russian selection view's sectors
                row["sector"] = next((k for k, v in cfg["ru_sector"].items() if t in v), None)
            pr = prices.get(t) if market == "us" else None
            if pr and r and row.get("ccy"):
                row["value"] = value(t, r, row, pr, cfg, fx)
            cap = ru_cap(t, caps_ru, cfg) if market == "ru" and r and t not in cfg["yahoo_for_ru"] else None
            if cap:
                # EV without a bank's client money (Ozon, Yandex: their deposits are in the debt, not the business's)
                nd = row.get("net_debt") or 0
                if row.get("bank_funds") and not row["bank_funds"].get("net_debt_ex_bank"):
                    nd -= row["bank_funds"]["value"]
                if row.get("kind") == "ROE":
                    metric, earn, base_ = "E/P", r.get("net_income"), cap
                else:
                    metric, earn, base_ = "EBIT/EV", r.get("operating_income"), cap + nd
                row["value"] = {"metric": metric, "mcap": cap, "ev": cap + nd,
                                "yield": 100 * earn / base_ if earn is not None and base_ and base_ > 0 else None}
            row["total"] = 10 * (w["roce"] * s_roce + w["debt"] * s_debt + w["mgmt"] * s_mgmt + w["moat"] * s_moat
                                 + w.get("politics", 0) * (s_pol or 0) + w.get("profit", 0) * (s_profit or 0))
            cr = next((dict(v, country=k) for k, v in cfg["country_risk"].items() if not k.startswith("_") and t in v["tickers"]), None)
            if cr:
                # a country where the owner's rights themselves are at risk (China): points off the total, not a score
                row["country_risk"] = {"country": cr["country"], "points": cr["points"], "why": cr["why"]}
                row["total"] -= cr["points"]
            if "mgmt_strict" in row:
                row["total_strict"] = row["total"] - 10 * w["mgmt"] * (s_mgmt - row["mgmt_strict"])
            if s_profit == 0:
                # the S&P 500's earnings rule failed (a loss over the last 4 quarters or in the last one): the total halved
                f = cfg.get("profit_fail_factor", 1)
                row["total"] *= f
                if "total_strict" in row:
                    row["total_strict"] *= f
            rows.append(row)
        rows.sort(key=lambda x: -x["total"])
        if market == "ru":
            out["ru"] = rows
        else:   # the world: the US, Europe, Asia and CIS
            for sec in ("us", "eu", "asia"):
                out[sec] = [x for x in rows if sect(x["ticker"], "us") == sec]
    out["ru_slide_only"] = [{"ticker": t, "name": c["name"], "mgmt_cells": c["mgmt_cells"], "mgmt": mgmt_from_cells(c["mgmt_cells"], cfg)}
                            for t, c in cfg["ru_slide_only"].items()]
    out = clean(out)
    # the date moves only when a number did: no weekly commit of nothing new
    if old and {**old, "updated": None} == {**out, "updated": None}:
        out["updated"] = old["updated"]
    OUT.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
    print("written", OUT)


if __name__ == "__main__":
    main()

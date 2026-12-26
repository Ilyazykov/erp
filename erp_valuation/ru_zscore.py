"""
The Z-score of every Russian company of the quality rating that composite_valuation.py doesn't score (it scores
the portfolio's own: its WEIGHTS, plus VKCO in vkco_zscore.py). The RU Stocks tab's "use the quality selection
as the base" corrects these by it too.

composite_valuation.py builds its earnings from the quarterly net income it has collected over the years (Smart-Lab
shows only the last 5 quarters, so a new ticker has no history there). Here, as us_zscore.py does: the annual
figures from Smart-Lab's charts (years of history), each from the March after its year on:
    - EY: annual net income / market cap -- the default;
    - FCF Yield: annual free cash flow / market cap -- oil, gas, metals (capex-heavy, cyclical);
    - Revenue Yield: annual revenue / market cap -- thin or loss-making earnings (developers, young tech).
The market cap is the month-end close times the share count of that share class now (MOEX ISS, ISSUESIZE); the
Z-score is against the stock's own 36 months, so a steady ratio (a preferred share's price against the company's
earnings) doesn't move it. A split shows as the price jumping more than five-fold in a month: the earlier prices
are scaled by it. A share issue in the window biases it (the earlier caps at today's count: too high) unless
quality_inputs.json's share_history gives the count before it (ELFV 2026); Segezha 2024 and VK still lack theirs.
A year's one-off items (quality_inputs.json one_off) are taken out of its net income.

ey_pct is every company's earnings yield, whatever its Z goes by: the page adds them up into the portfolio's (the RU ERP
tab). Its market cap is the whole company's, the ordinary and the preferred shares each at their own price: a preferred
share's earnings yield by its own class alone was 107% for LSNGP (26.12.2026).

Outputs:
    data/prices_<TICKER>.csv   (via update_data.update_prices)
    data/ru_annual.csv         (ticker, metric, year, value_bln)
    data/ru_zscore.csv         (ticker, date, metric, yield_pct, z_score, ey_pct)

Run:
    python erp_valuation/ru_zscore.py
"""
from __future__ import annotations

import csv
import json
import time
import urllib.request
from calendar import monthrange
from datetime import date
from pathlib import Path

import re

import update_data as ud
from russian_ca import open_url

# composite_valuation.py runs on import: its tickers read from its source, its rolling Z-score copied (the same:
# the 36 months before, population std, 6 points at least)
_CV = (Path(__file__).resolve().parent / "composite_valuation.py").read_text(encoding="utf-8")
LAYER2_METRIC = dict(re.findall(r"^\s+'([A-Z]+)':\s+'(ey|fcf|rev)'", _CV[_CV.index("LAYER2_METRIC = {"):], re.M))


def rolling_zscore(series, window=36):
    out = []
    for i, v in enumerate(series):
        if v is None:
            out.append(None)
            continue
        hist = [x for x in series[max(0, i - window):i] if x is not None]
        if len(hist) < 6:
            out.append(None)
            continue
        mean = sum(hist) / len(hist)
        std = (sum((x - mean) ** 2 for x in hist) / len(hist)) ** 0.5
        out.append(0.0 if std < 1e-9 else (v - mean) / std)
    return out

DATA = Path(__file__).resolve().parent.parent / "data"
QI = json.loads((DATA / "quality_inputs.json").read_text(encoding="utf-8"))
# composite_valuation.py scores these (and vkco_zscore.py VKCO): theirs stays theirs
SCORED = set(LAYER2_METRIC) | {"VKCO"}
FCF = {"LKOH", "GAZP", "NVTK", "SNGSP", "TRNFP", "CHMF", "NLMK", "MTLR", "RUAL", "PHOR"}
REV = {"SMLT", "LSRG", "ETLN", "POSI", "ASTR", "AFKS", "SGZH", "CNRU"}
TICKERS = {t: ("fcf" if t in FCF else "revenue" if t in REV else "net_income")
           for t in QI["ru"] if t not in SCORED}
# no IFRS figures for some years (Surgutneftegas: 2021, 2024, 2025): net income by the Russian standards there
RAS_GAPS = {"SNGSP"}
LABEL = {"net_income": "EY", "fcf": "FCF", "revenue": "Revenue"}


def other_class(t: str) -> str | None:
    """The company's other share class traded on MOEX (quality_inputs.json moex_classes): LSNGP -> LSNG."""
    classes = QI["moex_classes"].get(t)
    return next((c for c in classes if c != t), None) if isinstance(classes, list) else None


def smartlab_key(t: str) -> str:
    return QI["ru"][t].get("smartlab", t)


def share_counts() -> dict[str, float]:
    """Each share's count now on MOEX's main board, bn."""
    url = ("https://iss.moex.com/iss/engines/stock/markets/shares/boards/TQBR/securities.json"
           "?iss.meta=off&iss.only=securities&securities.columns=SECID,ISSUESIZE")
    for attempt in range(4):   # MOEX sometimes doesn't answer (25.12.2026: the whole day's run failed on it)
        try:
            with open_url(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=30) as r:
                rows = json.loads(r.read())["securities"]["data"]
            break
        except OSError:
            if attempt == 3:
                raise
            time.sleep(5)
    return {sec: n / 1e9 for sec, n in rows if n}


def update_annual() -> dict[tuple[str, str], list[tuple[int, float]]]:
    path = DATA / "ru_annual.csv"
    old = {}
    if path.exists():
        for r in csv.DictReader(path.open(encoding="utf-8")):
            if r["value_bln"]:
                old.setdefault((r["ticker"], r["metric"]), {})[int(r["year"])] = float(r["value_bln"])
    for t, metric in TICKERS.items():
        try:
            got = ud.fetch_annual_metric(smartlab_key(t), metric)
            for year, v in got:
                if v is not None:
                    old.setdefault((t, metric), {})[year] = float(v)
            print(f"  {t} {metric}: {len(got)} years")
        except Exception as e:
            print(f"  {t} {metric}: {e} -- the stored years kept")
        # net income for ey_pct, where the Z goes by another figure
        if metric != "net_income":
            try:
                ni = {year: v for year, v in ud.fetch_annual_metric(smartlab_key(t), "net_income") if v is not None}
                if t in RAS_GAPS and ni:
                    ras = ud.fetch_annual_metric(smartlab_key(t), "net_income", "RSBU")
                    ni = {**{year: v for year, v in ras if v is not None and year > min(ni)}, **ni}
                old.setdefault((t, "net_income"), {}).update({year: float(v) for year, v in ni.items()})
            except Exception as e:
                print(f"  {t} net_income: {e} -- the stored years kept")
        # the share count at each year's end, mln (an issue or a buyback in the window: see main)
        try:
            for year, v in ud.fetch_annual_metric(smartlab_key(t), "number_of_shares"):
                if v is not None:
                    old.setdefault((t, "number_of_shares"), {})[year] = float(v)
        except Exception as e:
            print(f"  {t} number_of_shares: {e}")
        time.sleep(0.5)
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["ticker", "metric", "year", "value_bln"])
        for (t, m), ys in sorted(old.items()):
            for y, v in sorted(ys.items()):
                w.writerow([t, m, y, v])
    return {k: sorted(v.items()) for k, v in old.items()}


def month_closes(t: str) -> dict[tuple[int, int], float]:
    """The last close of each month, a split's earlier prices scaled to today's shares."""
    p = DATA / f"prices_{t}.csv"
    if not p.exists():
        return {}
    rows = sorted((r["date"], float(r["close"])) for r in csv.DictReader(p.open(encoding="utf-8")) if r["close"])
    last: dict[tuple[int, int], float] = {}
    for d, c in rows:
        last[(int(d[:4]), int(d[5:7]))] = c
    keys = sorted(last)
    for i in range(len(keys) - 1, 0, -1):   # walking back: a > 5x jump is a split, the earlier prices rescaled
        a, b = last[keys[i - 1]], last[keys[i]]
        ratio = a / b if b else 1
        if ratio > 5 or ratio < 0.2:
            for k in keys[:i]:
                last[k] /= ratio
    return last


def main() -> int:
    print("Russian prices (MOEX)...")
    for t in TICKERS:
        ud.update_prices(t)
        time.sleep(0.2)
    shares = share_counts()
    for t in TICKERS:
        if other_class(t):
            ud.update_prices(other_class(t))
            time.sleep(0.2)
    print("Smart-Lab annual figures...")
    annual = update_annual()
    today = date.today()
    months, (y, m) = [], (2019, 1)
    while (y, m) <= (today.year, today.month):
        months.append((y, m))
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)
    out = []
    for t, metric in TICKERS.items():
        closes, n = month_closes(t), shares.get(t)
        figs, profits = annual.get((t, metric), []), annual.get((t, "net_income"), [])
        # a year's one-off items out (quality_inputs.json one_off: ELFV's 2025 impairment reversal, 4.55 bn of its 10.7)
        cut = QI.get("one_off", {}).get(t, {})
        if cut:
            profits = [(yr, v - cut.get(str(yr), {}).get("net_income", 0)) for yr, v in profits]
            if metric == "net_income":
                figs = profits
        # the count of each month: today's for all of them made the caps before an issue too high (Segezha's
        # five-fold issue of 2025: Z 1.74 instead of 0.02). A change dated to the month by hand first
        # (quality_inputs.json share_history: ELFV's 35.4 bn until 04.2026); else the count at the end of the
        # month's year from smart-lab -- where its count is this class's (not a preferred share's: smart-lab
        # counts the ordinary ones); this year's: today's on MOEX
        changes = sorted(QI.get("share_history", {}).get(t, []), key=lambda c: c["from"])
        year_end = dict(annual.get((t, "number_of_shares"), []))
        # (a preferred share -- MOEX's codes end in P: SNGSP, TRNFP, LSNGP -- isn't the class smart-lab counts;
        # comparing the counts instead took Etalon's issue of 2026 for a class apart)
        same_class = bool(year_end) and not (len(t) == 5 and t.endswith("P"))

        def count_in(yy, mm, changes=changes, year_end=year_end, same_class=same_class, n=n):
            hand = next((c["before"] for c in changes if f"{yy}-{mm:02d}" < c["from"]), None)
            if hand is not None:
                return hand
            if same_class and yy < today.year and yy in year_end:
                return year_end[yy] / 1000
            return n
        if not closes or not n or not figs:
            print(f"  {t}: no data ({'prices' if not closes else 'shares' if not n else metric})")
            continue
        # the other class: today's count, each month's price (Transneft's isn't traded: moex_classes' scale, the
        # preferred's price)
        other, classes = other_class(t), QI["moex_classes"].get(t)
        other_n = n * (classes["scale"] - 1) if isinstance(classes, dict) else shares.get(other, 0)
        other_closes = month_closes(other) if other else {}
        series, eys = [], []
        for (yy, mm) in months:
            as_of = today if (yy, mm) == (today.year, today.month) else date(yy, mm, monthrange(yy, mm)[1])
            price = closes.get((yy, mm))
            # a year's report from the March after it
            val = next((v for yr, v in reversed(figs) if date(yr + 1, 3, 1) <= as_of), None)
            series.append(100 * val / (price * count_in(yy, mm)) if price and val is not None else None)
            # a profit older than the year before last says nothing of now: none
            profit = next((v for yr, v in reversed(profits) if date(yr + 1, 3, 1) <= as_of and yr >= yy - 2), None)
            cap = price and price * count_in(yy, mm) + (other_closes.get((yy, mm)) or price) * other_n
            eys.append(100 * profit / cap if cap and profit is not None else None)
        z = rolling_zscore(series, window=36)
        for (yy, mm), yv, zv, ey in zip(months, series, z, eys):
            out.append({"ticker": t, "date": f"{yy}-{mm:02d}", "metric": LABEL[metric],
                        "yield_pct": round(yv, 4) if yv is not None else "", "z_score": round(zv, 4) if zv is not None else "",
                        "ey_pct": round(ey, 4) if ey is not None else ""})
    with (DATA / "ru_zscore.csv").open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=["ticker", "date", "metric", "yield_pct", "z_score", "ey_pct"])
        w.writeheader()
        w.writerows(out)
    last = {}
    for r in out:
        if r["z_score"] != "":
            last[r["ticker"]] = r
    print(f"Saved data/ru_zscore.csv: {len(TICKERS)} tickers, {len(last)} with a Z-score now")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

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
    total assets - current liabilities; RU -- equity + debt (smart-lab has no long-term
    liabilities, all borrowings stand in for them). The rating takes it without the cash
    on the accounts (Greenblatt: cash earns nothing in the business), except
      * a company with its own bank (Ozon, Yandex, MTS): its cash is largely the clients';
      * capital without the cash <= 0 (HeadHunter, Cian, Booking): the plain one.
    Banks and exchanges: ROE instead (no EBIT or capital employed in the usual sense).
  - Score: a sigmoid around the lecture's 20%, its centre at 19%, 3 points wide --
    15% -> 2.1, 19% -> 5, 21% -> 6.6, 25% -> 8.8 (a cliff at 20% made 19% and 21% 30
    points of the total apart; a straight line made the threshold nothing).
  - Net debt / EBITDA, a sigmoid around 2, 0.5 wide: a small debt is harmless, the risk
    comes past 2-2.5x (0 -> 9.8, 1 -> 8.8, 2 -> 5, 3 -> 1.2). The exchange, brokers and
    Berkshire the same way (their own borrowings and cash). REITs and utilities: income
    regulated or locked in long leases, a high debt is their norm -- the centre at 5.5x,
    0.75 wide (4 -> 8.8, 5.5 -> 5, 7 -> 1.2).
    Banks: debt is their raw material -- the capital adequacy ratio's headroom over its
    minimum with buffers instead (quality_inputs.json, from their latest reports), a
    sigmoid around 1.5 pp, 0.75 wide (0.4 pp -> 1.9, 2 pp -> 6.6, 3 pp -> 8.8).
  - Management: the lecture's table (RU), the same four questions answered for the US,
    each cell by its colour (blue 1 .. red 0), columns weighted 15/35/35/15 (who runs it
    and who controls it now weigh most).
  - Moat: four questions by hand, a colour each like the management's -- the source of the
    edge (network effect / monopoly best .. none), how long it holds, competitors (monopoly ..
    commodity market), pricing power (raises prices above inflation .. commodity), weighted
    30/25/20/25. "Not a commodity" is part of it.

A ticker whose fetch fails keeps its numbers from the previous run.
"""
from __future__ import annotations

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
    for field in ("operating_income", "net_assets", "debt", "net_debt", "ebitda", "roe", "net_income"):
        m = re.search(rf'<tr[^>]*field="{field}"[^>]*>(.*?)</tr>', html, re.S)
        if not m:
            continue
        cells = re.findall(r"<t[hd][^>]*>(.*?)</t[hd]>", m.group(1), re.S)
        # the row's cells line up with the header's from the right (checked against the report dates)
        for c, v in zip(cols[::-1], cells[::-1]):
            if re.fullmatch(r"\d{4}", c):
                years.setdefault(c, {})[field] = num(v)
    full = sorted(y for y, r in years.items() if r.get("net_income") is not None)
    return {"year": full[-1], **years[full[-1]]} if full else None


def yahoo(ticker: str) -> dict | None:
    """The last annual report from Yahoo, bn of the reporting currency."""
    types = ",".join("annual" + t for t in ("EBIT", "TotalAssets", "CurrentLiabilities", "StockholdersEquity", "TotalDebt",
                                            "CashCashEquivalentsAndShortTermInvestments", "EBITDA", "NetIncome",
                                            "LongTermDebtAndCapitalLeaseObligation", "CurrentDebtAndCapitalLeaseObligation"))
    p2 = int(time.time())
    p1 = p2 - 6 * 365 * 86400
    data = json.loads(fetch(f"https://query2.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/{ticker}"
                            f"?symbol={ticker}&type={types}&period1={p1}&period2={p2}"))
    by: dict[str, dict] = {}
    for s in data.get("timeseries", {}).get("result", []):
        t = s["meta"]["type"][0]
        for it in s.get(t) or []:
            if it:
                by.setdefault(it["asOfDate"], {})[t[6:]] = it["reportedValue"]["raw"] / 1e9
    dates = sorted(d for d, r in by.items() if r.get("NetIncome") is not None and r.get("TotalAssets") is not None)
    return {"end": dates[-1], **by[dates[-1]]} if dates else None


def roce_score(r):   # 0..10
    return 10.0 if r == INF else 10 / (1 + math.exp(-(r - 19) / 3))


def debt_score(x, center=2.0, width=0.5):   # 0..10
    return 10 / (1 + math.exp((x - center) / width))


def pct(ebit, cap):
    if ebit is None:
        return None
    return 100 * ebit / cap if cap > 0 else (INF if ebit > 0 else None)


def ru_numbers(t, r, cfg):
    debt, nd, note = r.get("debt"), r.get("net_debt"), None
    if t in cfg["debt_fix"]:
        fx = cfg["debt_fix"][t]
        debt, nd, note = fx["debt"], fx["net_debt"], fx["note"]
    debt_part = {"debt": debt, "cash": None if debt is None or nd is None else debt - nd, "net_debt": nd, "ebitda": r.get("ebitda"),
                 "nd_ebitda": nd / r["ebitda"] if nd is not None and r.get("ebitda") else None, "year": r["year"], "debt_note": note}
    if t in cfg["financials"]["ru"]:
        return {"kind": "ROE", "ret": r.get("roe"), **debt_part}
    ebit = r.get("operating_income")
    cap = (r.get("net_assets") or 0) + (debt or 0)
    cap_nc = (r.get("net_assets") or 0) + (nd if nd is not None else (debt or 0))
    return {"kind": "ROCE", "ebit": ebit, "cap": cap, "cap_nocash": cap_nc, "roce": pct(ebit, cap), "roce_nocash": pct(ebit, cap_nc),
            **debt_part}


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
    nd = None if debt is None else debt - cash
    debt_part = {"debt": debt, "cash": cash, "net_debt": nd, "ebitda": e,
                 "nd_ebitda": nd / e if nd is not None and e and e > 0 else None, "year": r["end"][:7], "debt_note": note}
    if t in fin:
        eq = r.get("StockholdersEquity")
        return {"kind": "ROE", "ret": 100 * r["NetIncome"] / eq if eq else None, **debt_part}
    cap = r["TotalAssets"] - (r.get("CurrentLiabilities") or 0)
    return {"kind": "ROCE", "ebit": ebit, "cap": cap, "cap_nocash": cap - cash, "roce": pct(ebit, cap), "roce_nocash": pct(ebit, cap - cash),
            **debt_part}


def capital_score(headroom):   # 0..10: a bank's capital ratio above its minimum with buffers, pp
    return 10 / (1 + math.exp(-(headroom - 1.5) / 0.75))


def pick(t, n, cfg):
    """The ROCE the rating takes, and why."""
    if t in cfg["own_bank"]:
        return n["roce"], "plain: own bank"
    if n["cap_nocash"] <= 0:
        return n["roce"], "plain: capital without cash <= 0"
    return n["roce_nocash"], "without cash"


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
                r = fn(cfg[market][t].get("smartlab", t) if market == "ru" else t)
            except Exception as e:
                print(f"{market} {t}: {e} -- the previous run's numbers kept", file=sys.stderr)
                r = old_raw.get(market, {}).get(t)
            raw[market][t] = r
            print(market, t, "ok" if r else "no data", flush=True)
            time.sleep(0.7)

    out = {"updated": date.today().isoformat(), "weights": cfg["weights"], "raw": raw}
    for market in ("ru", "us"):
        rows = []
        for t, c in cfg[market].items():
            r = raw["us"].get(t) if t in cfg["yahoo_for_ru"] else raw[market].get(t)
            fin = set(cfg["financials"][market]) | (set(cfg["yahoo_for_ru"]) if market == "ru" else set())
            n = None
            if r:
                n = us_numbers(t, r, fin, cfg) if (market == "us" or t in cfg["yahoo_for_ru"]) else ru_numbers(t, r, cfg)
            h_roce, h_debt, h_mgmt, h_moat = c["hand"]
            row = {"ticker": t, "name": c["name"], "moat": c["moat"], **(n or {"kind": None})}
            if c.get("debt_hand_note"):
                row["debt_hand_note"] = c["debt_hand_note"]
            if n and n["kind"] == "ROE":
                row["ret"], row["basis"] = n["ret"], "ROE"
            elif n:
                row["ret"], row["basis"] = pick(t, n, cfg)
            else:
                row["ret"], row["basis"] = None, "by hand"
            s_roce = roce_score(row["ret"]) if row["ret"] is not None else 5 * h_roce
            nd = row.get("nd_ebitda")
            ca = cfg["capital_adequacy"].get(t)
            if ca:   # a bank: debt is its raw material -- its capital cushion instead
                row["capital"] = ca
                s_debt = capital_score(ca["ratio"] - ca["min"])
                row["nd_ebitda"] = None
            else:
                rd = cfg["regulated_debt"]
                if t in rd["tickers"]:   # REITs and utilities: a high debt is their norm
                    row["debt_regulated"] = True
                    s_debt = debt_score(nd, rd["center"], rd["width"]) if nd is not None else 5 * h_debt
                else:
                    s_debt = debt_score(nd) if nd is not None else 5 * h_debt
            if c.get("mgmt_cells"):
                row["mgmt_cells"], row["mgmt_src"] = c["mgmt_cells"], c["src"]
                s_mgmt = mgmt_from_cells(c["mgmt_cells"], cfg)
            else:
                s_mgmt = 5 * h_mgmt
            if c.get("moat_cells"):
                v = cfg["mgmt_cell_values"]
                row["moat_cells"] = [[ch, cfg["moat_labels"][i][ch]] for i, ch in enumerate(c["moat_cells"])]
                s_moat = 10 * sum(w * v[ch] for w, ch in zip(cfg["moat_column_weights"], c["moat_cells"]))
            else:
                s_moat = 5 * h_moat
            w = cfg["weights"][market]
            row["scores"] = {"roce": s_roce, "debt": s_debt, "mgmt": s_mgmt, "moat": s_moat,
                             "debt_by_hand": nd is None and not ca, "roce_by_hand": row["ret"] is None}
            row["total"] = 10 * (w["roce"] * s_roce + w["debt"] * s_debt + w["mgmt"] * s_mgmt + w["moat"] * s_moat)
            rows.append(row)
        rows.sort(key=lambda x: -x["total"])
        out[market] = rows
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

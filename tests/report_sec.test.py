"""The last quarter from the SEC's companyfacts (quality_rating.py, report_from_facts).
Run: python3 tests/report_sec.test.py"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "erp_valuation"))
from quality_rating import REPORT_WATCH, report_from_facts  # noqa: E402

REV, OP = "RevenueFromContractWithCustomerExcludingAssessedTax", "OperatingIncomeLoss"
CFO, CAPEX = "NetCashProvidedByUsedInOperatingActivities", "PaymentsToAcquirePropertyPlantAndEquipment"


def facts(rows):
    out = {}
    for tag, start, end, bn, form in rows:
        out.setdefault(tag, {"units": {"USD": []}})["units"]["USD"].append({"start": start, "end": end, "val": bn * 1e9, "form": form})
    return {"facts": {"us-gaap": out}}


def check(name, got, want):
    assert got == want, f"{name}: wanted {want}, got {got}"


base = REPORT_WATCH["ANT"]["base"]
year = [(t, "2026-01-01", "2026-12-31", v, "10-K") for t, v in ((REV, 56.0), (OP, -0.26), (CFO, 10.0), (CAPEX, 1.925))]
check("before the first report", report_from_facts({}, base), None)
check("the first annual report: the year less the prospectus's nine months", report_from_facts(facts(year), base),
      {"period": "2026-12-31", "revenue": 22.758, "operating_income": 1.0, "fcf": 2.431, "src": "sec"})
check("no capex in it: no cash flow", report_from_facts(facts(year[:3]), base)["fcf"], None)
check("without the nine months: nothing made up", report_from_facts(facts(year))["revenue"], None)
q1 = [(t, "2027-01-01", "2027-03-31", v, "10-Q") for t, v in ((REV, 30.0), (OP, 3.0), (CFO, 5.0), (CAPEX, 1.0))]
check("the next quarter", report_from_facts(facts(year + q1), base),
      {"period": "2027-03-31", "revenue": 30.0, "operating_income": 3.0, "fcf": 4.0, "src": "sec"})
q2 = [(REV, "2027-04-01", "2027-06-30", 35.0, "10-Q"), (REV, "2027-01-01", "2027-06-30", 65.0, "10-Q"), (OP, "2027-04-01", "2027-06-30", 4.0, "10-Q"),
      (CFO, "2027-01-01", "2027-06-30", 12.0, "10-Q"), (CAPEX, "2027-01-01", "2027-06-30", 3.0, "10-Q")]
check("the cash flow from the half-year", report_from_facts(facts(year + q1 + q2), base),
      {"period": "2027-06-30", "revenue": 35.0, "operating_income": 4.0, "fcf": 5.0, "src": "sec"})
check("another form isn't a report", report_from_facts(facts([(REV, "2026-01-01", "2026-12-31", 56.0, "8-K")]), base), None)
print("report_sec: 7 cases ok")

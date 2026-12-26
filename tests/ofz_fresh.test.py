"""The current month's OFZ yield follows the latest day (update_data.refresh_ofz). Run: python tests/ofz_fresh.test.py"""
import sys
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "erp_valuation"))
import update_data as ud

asked = []
CURVE = {date(2026, 11, 30): 16.99, date(2026, 12, 26): 17.29, date(2026, 12, 31): 17.4, date(2027, 1, 5): 17.1}
def fetch(d):
    asked.append(d)
    return CURVE[d]

def rows():
    return [{'date': '2026-11-02', 'ofz10y_pct': '16.99'}, {'date': '2026-12-01', 'ofz10y_pct': '16.99'}]

r = rows()
assert ud.refresh_ofz(r, date(2026, 12, 26), fetch) == 1 and asked == [date(2026, 11, 30), date(2026, 12, 26)], asked
assert [x['ofz10y_pct'] for x in r] == ['16.99', 17.29], r          # the current month: today's
r = r[1:] + [{'date': '2027-01-01', 'ofz10y_pct': '17.0'}]
ud.refresh_ofz(r, date(2027, 1, 5), fetch)
assert [x['ofz10y_pct'] for x in r] == [17.4, 17.1], r              # the month just over: its last day
r = rows()
assert ud.refresh_ofz(r, date(2026, 12, 26), lambda d: None) == 0 and r == rows()   # the CBR silent: kept
print('ALL PASSED')

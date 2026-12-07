"""One-off: dump the first (Python/SQLite) app's database to JSON for `inventory migrate`.

    python3 scripts/dump_sqlite.py ../inventory-app/data/inventory.db > dump.json
"""
import json
import sqlite3
import sys

con = sqlite3.connect(sys.argv[1])
con.row_factory = sqlite3.Row
loc_code = {r["id"]: r["code"] for r in con.execute("SELECT id, code FROM locations")}
item_code = {r["id"]: r["code"] for r in con.execute("SELECT id, code FROM items")}


def photos(col, owner_id):
    return [{"file": p["filename"], "caption": p["caption"] or "", "source": p["source"] or "", "added": p["created_at"]}
            for p in con.execute(f"SELECT * FROM photos WHERE {col}=? ORDER BY sort DESC, id", (owner_id,))]


out = {"locations": [], "items": [], "loans": [], "audits": [], "events": []}
for r in con.execute("SELECT * FROM locations ORDER BY id"):
    out["locations"].append({"code": r["code"], "name": r["name"], "parent": loc_code.get(r["parent_id"], ""),
                             "kind": r["kind"], "description": r["description"] or "", "sort": r["sort"] or 0,
                             "photos": photos("location_id", r["id"])})
for r in con.execute("SELECT * FROM items ORDER BY id"):
    d = {k: r[k] for k in r.keys() if k not in ("id", "location_id")}
    d["location"] = loc_code.get(r["location_id"], "")
    d["photos"] = photos("item_id", r["id"])
    out["items"].append(d)
for r in con.execute("SELECT l.*, i.name AS item_name FROM loans l JOIN items i ON i.id=l.item_id ORDER BY l.id"):
    d = dict(r)
    d["item"] = item_code.get(r["item_id"], "")
    out["loans"].append(d)
for a in con.execute("SELECT * FROM audits ORDER BY id"):
    lines = [dict(x) | {"name": x["iname"] or "", "tier": x["tier"] or ""} for x in con.execute(
        "SELECT x.*, i.name AS iname, i.tier FROM audit_lines x LEFT JOIN items i ON i.id=x.item_id WHERE audit_id=? ORDER BY x.id",
        (a["id"],))]
    out["audits"].append(dict(a) | {"location": loc_code.get(a["location_id"], ""), "lines": lines,
                                    "location_name": (con.execute("SELECT name FROM locations WHERE id=?", (a["location_id"],)).fetchone() or [""])[0]})
for e in con.execute("SELECT * FROM events ORDER BY id"):
    out["events"].append(dict(e) | {"location": loc_code.get(e["location_id"], "")})
json.dump(out, sys.stdout, indent=1, ensure_ascii=False)

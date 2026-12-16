#!/usr/bin/env python3
"""Writes sql/12_title_fees_tax_deal.sql: demo data for the 2026-12-15 change request.

Usage: gen_title_fees_tax_deal.py

Covers the acceptance cases of DMS-31 to DMS-37, CRM-21 and CRM-22 (design/16 §5a) with seed rows:

- A purchase title on the seed vehicles, a few left empty as records saved before DMS-31.
- Per sale: the rate it was taxed at, named fee lines, a sell title and a sell condition that differ
  from the purchase values, a discount, and HST recomputed on price + fees - discount.
- One sale in five stays as it was recorded before DMS-32: no stored rate, no sell condition, and a
  single `Office fee` line, which is what the office-fee migration leaves behind.
- An amount received on two sales in five, so the Deal page, the invoice and the payment panel show a
  due balance; the others keep no payment, so returning them to inventory is still demonstrable.
- Test drives of in-stock vehicles: two customers on one vehicle, one of them twice, and the same
  customer on a second vehicle, with their `VEHICLE`/`TEST_DRIVE` audit rows. A drive never links or
  locks the vehicle (CRM-22).
- One archived sale per dealership in `vehicle_sale_return`, fee lines and stored rate included, so
  the sale-return history of a vehicle that is back in stock has something to show (DMS-25, DMS-33).

Every statement is guarded, fills only empty columns and never touches a dealership created on the
cloud demo, so values entered in the app survive and the file is safe to run again.
Deterministic: the same contract files always give the same SQL.
"""
import json
import pathlib
import re
from decimal import Decimal, ROUND_HALF_UP

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "sql" / "12_title_fees_tax_deal.sql"

dealers = json.loads((ROOT / "contract" / "dealers.json").read_text(encoding="utf-8"))
plan = json.loads((ROOT / "contract" / "vehicles-plan.json").read_text(encoding="utf-8"))
customers = json.loads((ROOT / "contract" / "customers-plan.json").read_text(encoding="utf-8"))
# Vehicles the customer links already claim (03_customers_links.sql). Test drives go to the others,
# so the demo shows a drive on a vehicle nobody holds.
linked_vins = set(re.findall(r"v\.vin = '([A-Z0-9]+)'",
                             (ROOT / "sql" / "03_customers_links.sql").read_text(encoding="utf-8")))

var_of = {d["contact_email"]: "@d%02d" % (i + 1) for i, d in enumerate(dealers)}
staff_of = {d["contact_email"]: [s["username"] for s in d["staff"]] for d in dealers}
customers_of = {}
for c in customers:
    customers_of.setdefault(c["dealer_email"], []).append(c)

# The purchase title each vehicle was bought with; the seventh of every seven keeps none, as a record
# saved before DMS-31 (the form shows "Not recorded" and still saves).
TITLES = ["CLEAN", "CLEAN", "AS_IS", "REBUILT", "SALVAGE", "CLEAN", None]
# What a sale carries, by bucket. Every rate is one of SalesTax.CanadianRates, the only rates a sale
# may be taxed at (DMS-32): Ontario 13%, the 5% GST provinces, Quebec 14.975% and the 12% provinces.
# rate None is a sale recorded before the rate was stored: it keeps the 13% default, stores no rate
# and no sell condition, and shows the single legacy Office fee line the migration leaves behind.
SALES = [
    {"rate": None, "fees": [("Office fee", "299.00")], "discount": None, "received": None},
    {"rate": "0.13000", "fees": [("Extended warranty", "499.00"), ("Winter tires", "850.00")],
     "discount": "500.00", "received": ("2000.00", "DEBIT")},
    {"rate": "0.05000", "fees": [("Safety certification", "129.95")], "discount": None, "received": None},
    {"rate": "0.14975", "fees": [("Admin fee", "299.00"), ("VIN etching", "149.00"),
                                 ("Extended warranty", "1299.00")],
     "discount": "250.00", "received": ("5000.00", "FINANCING")},
    {"rate": "0.12000", "fees": [], "discount": None, "received": None},
]
DEFAULT_RATE = "0.13000"
TAX_PARTS = {
    "0.05000": [("GST", "0.05000")],
    "0.12000": [("GST", "0.05000"), ("PST", "0.07000")],
    "0.13000": [("HST", "0.13000")],
    "0.14975": [("GST", "0.05000"), ("QST", "0.09975")],
}


def q(value):
    if value is None:
        return "NULL"
    return "'" + str(value).replace("\\", "\\\\").replace("'", "''") + "'"


def fee_total(fees):
    return "%.2f" % sum(float(a) for _, a in fees)


def tax_lines_json(net, rate):
    """Return stored tax lines with each component rounded to cents independently."""
    amount = Decimal(str(net))
    parts = []
    for name, part_rate in TAX_PARTS[rate]:
        tax = (amount * Decimal(part_rate)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        parts.append(f'{{"name":{json.dumps(name)},"rate":{part_rate},"amount":{tax:.2f}}}')
    return "[" + ",".join(parts) + "]"


def tax_lines_sql(net_expression, rate):
    parts = [f"JSON_OBJECT('name', {q(name)}, 'rate', {part_rate}, 'amount', ROUND({net_expression} * {part_rate}, 2))"
             for name, part_rate in TAX_PARTS[rate]]
    return "JSON_ARRAY(" + ", ".join(parts) + ")"


lines = [
    "-- DealerOps demo seed: vehicle title, per-sale tax rate, named fees, due balance, deals and",
    "-- test drives (DMS-31 to DMS-37, CRM-21, CRM-22; requirements/iteration-3/",
    "-- CR-Dealer-Level-Title-Fees-Tax-Deal-2026-12-15.md). Generated by scripts/gen_title_fees_tax_deal.py;",
    "-- do not hand-edit. Runs after 11_invoice_fields.sql. Every statement is guarded and fills only",
    "-- empty columns of the seed dealerships, so values entered in the app survive and it is safe to",
    "-- run again. Run DealerOps.Core once first: vehicle_sale_fee and vehicle_test_drive are created",
    "-- by its startup schema patches.",
    "",
    "SET NAMES utf8mb4;",
    "",
]
lines += [f"SET {var_of[d['contact_email']]} = (SELECT id FROM dealer WHERE contact_email = {q(d['contact_email'])});"
          for d in dealers]

# 1. The title each vehicle was bought with (DMS-31).
lines += ["", "-- 1. DMS-31: the title each vehicle was bought with. Every seventh record keeps none,",
          "--    as a vehicle saved before the title was tracked."]
title_of = {}
for i, v in enumerate(plan):
    title = TITLES[i % len(TITLES)]
    title_of[(v["dealer_email"], v["vin"])] = title
    if title is None:
        continue
    lines.append(f"UPDATE vehicle SET title_status = {q(title)} "
                 f"WHERE dealer_id = {var_of[v['dealer_email']]} AND vin = {q(v['vin'])} AND title_status IS NULL;")

# 2. What each sale was charged, and the title and condition it was sold with.
lines += ["", "-- 2. DMS-32, DMS-33, DMS-37: the rate each sale was taxed at, its named fee lines, and the",
          "--    title and condition it was sold with. A vehicle bought AS_IS or worse is sold CLEAN and",
          "--    CERTIFIED after reconditioning, which is the pair the Deal page shows side by side."]
sold = [v for v in plan if v["status"] == "SOLD"]
for i, v in enumerate(sold):
    sale = SALES[i % len(SALES)]
    var = var_of[v["dealer_email"]]
    where_v = f"WHERE dealer_id = {var} AND vin = {q(v['vin'])} AND status = 'SOLD'"
    bought_title = title_of[(v["dealer_email"], v["vin"])]
    # A rebuilt car keeps its title; an AS_IS or salvage car is sold CLEAN once it passes safety; a
    # sale with no purchase title on record is the one sold SALVAGE, so the Deal filter has every value.
    sold_title = {"AS_IS": "CLEAN", "SALVAGE": "CLEAN", "REBUILT": "REBUILT",
                  "CLEAN": "CLEAN", None: "SALVAGE"}[bought_title]
    # Most reconditioned cars are sold certified; one bucket in five is sold as is, so the Deal
    # page has both directions to filter on.
    sold_condition = "AS_IS" if i % len(SALES) == 2 else "CERTIFIED"
    total = fee_total(sale["fees"])
    rate = sale["rate"] or DEFAULT_RATE
    discount = sale["discount"]
    # A legacy sale has no stored rate, so it is recognised by its fee total instead; both gates stop
    # the row from being written twice and leave a sale recorded in the app untouched.
    gate = "AND sold_office_fee IS NULL" if sale["rate"] is None else "AND sold_hst_rate IS NULL"
    for line_no, (name, amount) in enumerate(sale["fees"]):
        lines.append(
            "INSERT INTO vehicle_sale_fee (dealer_id, vehicle_id, name, amount, line_no, created_at)\n"
            f"SELECT {var}, v.id, {q(name)}, {amount}, {line_no}, TIMESTAMP(v.sold_on, '15:30:00')\n"
            f"FROM vehicle v WHERE v.dealer_id = {var} AND v.vin = {q(v['vin'])} AND v.status = 'SOLD'\n"
            f"  AND NOT EXISTS (SELECT 1 FROM vehicle_sale_fee f WHERE f.vehicle_id = v.id);"
            if line_no == 0 else
            "INSERT INTO vehicle_sale_fee (dealer_id, vehicle_id, name, amount, line_no, created_at)\n"
            f"SELECT {var}, v.id, {q(name)}, {amount}, {line_no}, TIMESTAMP(v.sold_on, '15:30:00')\n"
            f"FROM vehicle v WHERE v.dealer_id = {var} AND v.vin = {q(v['vin'])} AND v.status = 'SOLD'\n"
            f"  AND NOT EXISTS (SELECT 1 FROM vehicle_sale_fee f WHERE f.vehicle_id = v.id AND f.name = {q(name)});")
    sets = [f"sold_office_fee = {total}"] if sale["fees"] else []
    if discount:
        sets.append(f"sold_discount = COALESCE(sold_discount, {discount})")
    sets.append(f"sold_title_status = COALESCE(sold_title_status, {q(sold_title)})")
    if sale["rate"]:
        sets.append(f"sold_hst_rate = {rate}")
        sets.append(f"sold_condition_code = COALESCE(sold_condition_code, {q(sold_condition)})")
    net = (f"(sold_price + {total} - COALESCE(sold_discount, {discount or 0}))" if sale["fees"]
           else f"(sold_price - COALESCE(sold_discount, {discount or 0}))")
    sets.append(f"sold_hst = ROUND({net} * {rate}, 2)")
    if sale["rate"]:
        sets.append(f"sold_tax_lines = COALESCE(sold_tax_lines, {tax_lines_sql(net, rate)})")
    lines.append(f"UPDATE vehicle SET {', '.join(sets)} {where_v} {gate};")
    if sale["received"]:
        amount, method = sale["received"]
        actor = staff_of[v["dealer_email"]][1]
        lines.append(
            "INSERT INTO vehicle_payment (dealer_id, vehicle_id, amount, method, paid_on, note, recorded_by, created_at)\n"
            f"SELECT {var}, v.id, {amount}, {q(method)}, v.sold_on, NULL, COALESCE(v.sold_by, {q(actor)}),\n"
            "       TIMESTAMP(v.sold_on, '15:45:00')\n"
            f"FROM vehicle v WHERE v.dealer_id = {var} AND v.vin = {q(v['vin'])} AND v.status = 'SOLD'\n"
            f"  AND NOT EXISTS (SELECT 1 FROM vehicle_payment p WHERE p.vehicle_id = v.id);")

# 3. Test drives of in-stock vehicles (CRM-22).
lines += ["", "-- 3. CRM-22: test drives are their own record. Two customers drive the same in-stock vehicle,",
          "--    the first of them twice, and that customer drives a second vehicle as well. None of it",
          "--    links or locks a vehicle, so the DMS Sold to column stays empty."]
DRIVES = [(0, 0, "2026-11-18", "Took it around the block; asked about winter tires."),
          (0, 1, "2026-11-25", None),
          (0, 0, "2026-12-02", "Second drive before deciding."),
          (1, 1, "2026-12-05", "Compared it with the first car.")]
audit_rows = []
for d in dealers:
    email = d["contact_email"]
    var = var_of[email]
    free = [v for v in plan
            if v["dealer_email"] == email and v["status"] == "IN_STOCK" and v["vin"] not in linked_vins]
    people = customers_of.get(email, [])
    if len(free) < 2 or len(people) < 2:
        continue
    actor = staff_of[email][1]
    for vehicle_i, customer_i, driven_on, note in DRIVES:
        v = free[vehicle_i]
        c = people[customer_i]
        guard = (f"  AND NOT EXISTS (SELECT 1 FROM vehicle_test_drive t WHERE t.vehicle_id = v.id\n"
                 f"    AND t.customer_id = c.id AND t.driven_on = {q(driven_on)});")
        join = (f"FROM vehicle v JOIN customer c ON c.dealer_id = v.dealer_id\n"
                f"WHERE v.dealer_id = {var} AND v.vin = {q(v['vin'])} AND v.status = 'IN_STOCK'\n"
                f"  AND c.email = {q(c['email'])}\n")
        lines.append(
            "INSERT INTO vehicle_test_drive (dealer_id, vehicle_id, customer_id, driven_on, note, recorded_by, created_at)\n"
            f"SELECT {var}, v.id, c.id, {q(driven_on)}, {q(note)}, {q(actor)}, {q(driven_on + ' 17:10:00')}\n"
            + join + guard)
        audit_rows.append((var, v["vin"], c["email"], driven_on, note is not None, actor))
    # The customers who drove a car are known to the CRM as test drives unless they have bought one.
    for customer_i in sorted({c for _, c, _, _ in DRIVES}):
        c = people[customer_i]
        lines.append(f"UPDATE customer SET status = 'TEST_DRIVE' WHERE dealer_id = {var} "
                     f"AND email = {q(c['email'])} AND status IS NULL;")

# 4. An archived sale on a vehicle that is back in stock (DMS-25 with the DMS-33 fee lines).
lines += ["", "-- 4. DMS-25 with DMS-33: a sale that was returned to inventory. The vehicle is in stock and",
          "--    carries no live sale, while its archived sale keeps the fee line, the rate and the titles."]
RETURN_SALE = {"reason": "FINANCING_NOT_APPROVED",
               "note": "Financing was not approved; the vehicle went back into inventory.",
               "sold_on": "2026-10-09", "price": "22000.00", "fee": "300.00", "discount": "100.00",
               "rate": "0.13000"}
for d in dealers:
    email = d["contact_email"]
    var = var_of[email]
    free = [v for v in plan
            if v["dealer_email"] == email and v["status"] == "IN_STOCK" and v["vin"] not in linked_vins]
    if len(free) < 3:
        continue
    v = free[2]
    actor = staff_of[email][0]
    net = float(RETURN_SALE["price"]) + float(RETURN_SALE["fee"]) - float(RETURN_SALE["discount"])
    hst = round(net * float(RETURN_SALE["rate"]) + 1e-9, 2)
    tax_lines = tax_lines_json(Decimal(RETURN_SALE["price"]) + Decimal(RETURN_SALE["fee"])
                               - Decimal(RETURN_SALE["discount"]), RETURN_SALE["rate"])
    lines.append(
        "INSERT INTO vehicle_sale_return (dealer_id, vehicle_id, reason, note, sold_on, sold_price, sold_hst,\n"
        "    sold_hst_rate, sold_tax_lines, sold_fee_total, sold_fees, sold_discount, sold_title_status, sold_condition_code,\n"
        "    sold_total, sold_by, buyer_customer_id, sold_to_name, returned_by, returned_at)\n"
        f"SELECT {var}, v.id, {q(RETURN_SALE['reason'])}, {q(RETURN_SALE['note'])}, {q(RETURN_SALE['sold_on'])},\n"
        f"       {RETURN_SALE['price']}, {hst:.2f}, {RETURN_SALE['rate']}, {q(tax_lines)}, {RETURN_SALE['fee']},\n"
        "       JSON_ARRAY(JSON_OBJECT('name', 'Documentation fee', 'amount', "
        f"{RETURN_SALE['fee']})), {RETURN_SALE['discount']},\n"
        f"       'CLEAN', 'CERTIFIED', {net + hst:.2f}, {q(actor)}, NULL, 'Other buyer', {q(actor)},\n"
        f"       '2026-10-16 14:05:00'\n"
        f"FROM vehicle v WHERE v.dealer_id = {var} AND v.vin = {q(v['vin'])} AND v.status = 'IN_STOCK'\n"
        f"  AND NOT EXISTS (SELECT 1 FROM vehicle_sale_return r WHERE r.vehicle_id = v.id\n"
        f"    AND r.sold_on = {q(RETURN_SALE['sold_on'])});")

lines += ["", "-- 5. The VEHICLE / TEST_DRIVE audit row each drive writes. The note itself is never audited,",
          "--    only whether there was one."]
for var, vin, email, driven_on, has_note, actor in audit_rows:
    lines.append(
        "INSERT INTO audit_event (dealer_id, actor_username, entity_type, entity_id, action, field_summary, created_at)\n"
        f"SELECT {var}, {q(actor)}, 'VEHICLE', v.id, 'TEST_DRIVE',\n"
        f"       JSON_OBJECT('customerId', c.id, 'drivenOn', {q(driven_on)}, 'hasNote', "
        f"{'TRUE' if has_note else 'FALSE'}),\n"
        f"       {q(driven_on + ' 17:10:00')}\n"
        f"FROM vehicle v JOIN customer c ON c.dealer_id = v.dealer_id\n"
        f"WHERE v.dealer_id = {var} AND v.vin = {q(vin)} AND c.email = {q(email)}\n"
        "  AND EXISTS (SELECT 1 FROM vehicle_test_drive t WHERE t.vehicle_id = v.id AND t.customer_id = c.id\n"
        f"    AND t.driven_on = {q(driven_on)})\n"
        "  AND NOT EXISTS (SELECT 1 FROM audit_event a WHERE a.entity_type = 'VEHICLE' AND a.entity_id = v.id\n"
        f"    AND a.action = 'TEST_DRIVE' AND a.created_at = {q(driven_on + ' 17:10:00')});")

OUT.write_text("\n".join(lines) + "\n", encoding="utf-8", newline="\n")
print(f"wrote {OUT}")

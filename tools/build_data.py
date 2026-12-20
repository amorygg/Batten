"""Builds data/orders.js and sql/02_insert_data.sql from the 3NF sheet.

Source: normalization/Normalization - 3NF.csv, the group's spreadsheet exported as
one CSV. It holds several blocks, each starting with a "Table <Name>" cell, a
header row below it and data rows until the first empty cell in that column.
When a table appears more than once (the sheet also keeps the 2NF versions of
Orders and Products), the block with the fewest columns, the 3NF one, is used.

The dashboard reads the joined orders (one object per order with its items), the
same shape the database queries will return later.
Run from the project folder:  python tools/build_data.py
"""
import csv
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "normalization" / "Normalization - 3NF.csv"
DST = ROOT / "data" / "orders.js"
SQL = ROOT / "sql" / "02_insert_data.sql"

TABLES = ["state", "zipcode", "customers", "shipping_mode", "delivery_status", "region",
          "department", "category", "products", "orders", "order_items"]


def clean_header(h):
    """'Order Id (PK) , (FK  -> Orders)' -> 'Order Id'."""
    h = re.sub(r"\s*\((PK|FK)[^)]*\)", "", h)
    return re.sub(r"[\s,]+$", "", h).strip()


def read_blocks(path):
    with path.open(encoding="utf-8-sig", newline="") as f:
        grid = list(csv.reader(f))
    cell = lambda r, c: grid[r][c].strip() if r < len(grid) and c < len(grid[r]) else ""
    found = {}
    for r, row in enumerate(grid):
        for c, v in enumerate(row):
            m = re.fullmatch(r"Table\s+(\w+)", v.strip(), re.I)
            if not m:
                continue
            headers = []
            while cell(r + 1, c + len(headers)):
                headers.append(clean_header(cell(r + 1, c + len(headers))))
            rows, rr = [], r + 2
            while cell(rr, c):
                rows.append({h: cell(rr, c + i) for i, h in enumerate(headers)})
                rr += 1
            found.setdefault(m.group(1).lower(), []).append({"headers": headers, "rows": rows, "at": (r + 1, c + 1)})
    tables = {}
    for name in TABLES:
        if name not in found:
            raise SystemExit(f'Table "{name}" not found in {path.name}')
        tables[name] = min(found[name], key=lambda b: len(b["headers"]))
    return tables


def index(rows, key):
    out = {}
    for row in rows:
        if row[key] in out:
            raise SystemExit(f"Duplicate key {key} = {row[key]}")
        out[row[key]] = row
    return out


def lookup(table, key, value, ref):
    if value not in table:
        raise SystemExit(f"{ref}: {key} '{value}' has no row in its table (foreign key)")
    return table[value]


def join(t):
    state = index(t["state"]["rows"], "Customer State")
    zipcode = index(t["zipcode"]["rows"], "Customer Zipcode")
    customers = index(t["customers"]["rows"], "Customer Id")
    ship = index(t["shipping_mode"]["rows"], "Shipping Mode")
    delivery = index(t["delivery_status"]["rows"], "Delivery Status")
    region = index(t["region"]["rows"], "Order Region")
    dept = index(t["department"]["rows"], "Department Id")
    cat = index(t["category"]["rows"], "Category Id")
    products = index(t["products"]["rows"], "Product Card Id")

    orders = {}
    for o in t["orders"]["rows"]:
        ref = f"Order {o['Order Id']}"
        cu = lookup(customers, "Customer Id", o["Customer Id"], ref)
        z = lookup(zipcode, "Customer Zipcode", cu["Customer Zipcode"], ref)
        st = lookup(state, "Customer State", z["Customer State"], ref)
        oid = int(o["Order Id"])
        if oid in orders:
            raise SystemExit(f"{ref} appears twice in Orders")
        orders[oid] = {
            "id": oid,
            "orderDate": o["order date (DateOrders)"],
            "shipDate": o["shipping date (DateOrders)"],
            "realDays": int(o["Days for shipping (real)"]),
            "plannedDays": int(lookup(ship, "Shipping Mode", o["Shipping Mode"], ref)["Days for shipment (scheduled)"]),
            "delivery": o["Delivery Status"],
            "lateRisk": int(lookup(delivery, "Delivery Status", o["Delivery Status"], ref)["Late_delivery_risk"]),
            "status": o["Order Status"],
            "mode": o["Shipping Mode"],
            "payment": o["Type"],
            "customerId": int(cu["Customer Id"]),
            "firstName": cu["Customer Fname"],
            "lastName": cu["Customer Lname"],
            "segment": cu["Customer Segment"],
            "originCity": z["Customer City"],
            "originState": z["Customer State"],
            "originCountry": st["Customer Country"],
            "street": cu["Customer Street"],
            "zipcode": cu["Customer Zipcode"],
            "lat": float(cu["Latitude"]),
            "lon": float(cu["Longitude"]),
            "market": lookup(region, "Order Region", o["Order Region"], ref)["Market"],
            "region": o["Order Region"],
            "countryEs": o["Order Country"],
            "orderState": o["Order State"],
            "city": o["Order City"],
            "items": [],
        }

    seen = set()
    for i in t["order_items"]["rows"]:
        ref = f"Order item {i['Order Id']}/{i['Product Card Id']}"
        if (i["Order Id"], i["Product Card Id"]) in seen:
            raise SystemExit(f"{ref} appears twice in Order_Items")
        seen.add((i["Order Id"], i["Product Card Id"]))
        order = orders.get(int(i["Order Id"]))
        if order is None:
            raise SystemExit(f"{ref}: Order Id has no row in Orders (foreign key)")
        p = lookup(products, "Product Card Id", i["Product Card Id"], ref)
        c = lookup(cat, "Category Id", p["Category Id"], ref)
        d = lookup(dept, "Department Id", c["Department Id"], ref)
        order["items"].append({
            "productId": int(p["Product Card Id"]),
            "product": p["Product Name"],
            "category": c["Category Name"],
            "department": d["Department Name"],
            "qty": int(i["Order Item Quantity"]),
            "price": round(float(p["Product Price"]), 2),
            "sales": round(float(i["Sales"]), 2),
            "discount": round(float(i["Order Item Discount"]), 2),
            "discountRate": round(float(i["Order Item Discount Rate"]), 4),
            "profitRatio": round(float(i["Order Item Profit Ratio"]), 4),
            "image": p["Product Image"],
            "total": round(float(i["Order Item Total"]), 2),
            "profit": round(float(i["Benefit per order"]), 2),
        })
    empty = [oid for oid, o in orders.items() if not o["items"]]
    if empty:
        raise SystemExit(f"Orders without items: {empty}")
    return list(orders.values())


# ---------- SQL inserts (column order matches sql/01_create_tables.sql) ----------
def q(v):
    return "'" + str(v).replace("'", "''") + "'"


def num(v):
    float(v)  # stop on an unreadable number
    return str(v)


SQL_TABLES = [  # table, [(sql column, sheet column, formatter)]
    ("state", [("state_code", "Customer State", q), ("country", "Customer Country", q)]),
    ("zipcode", [("zipcode", "Customer Zipcode", q), ("city", "Customer City", q), ("state_code", "Customer State", q)]),
    ("customers", [("customer_id", "Customer Id", num), ("first_name", "Customer Fname", q), ("last_name", "Customer Lname", q),
                   ("segment", "Customer Segment", q), ("street", "Customer Street", q), ("zipcode", "Customer Zipcode", q),
                   ("latitude", "Latitude", num), ("longitude", "Longitude", num)]),
    ("shipping_mode", [("shipping_mode", "Shipping Mode", q), ("scheduled_days", "Days for shipment (scheduled)", num)]),
    ("delivery_status", [("delivery_status", "Delivery Status", q), ("late_delivery_risk", "Late_delivery_risk", num)]),
    ("region", [("order_region", "Order Region", q), ("market", "Market", q)]),
    ("department", [("department_id", "Department Id", num), ("department_name", "Department Name", q)]),
    ("category", [("category_id", "Category Id", num), ("category_name", "Category Name", q), ("department_id", "Department Id", num)]),
    ("products", [("product_card_id", "Product Card Id", num), ("product_name", "Product Name", q), ("product_image", "Product Image", q),
                  ("product_price", "Product Price", num), ("category_id", "Category Id", num)]),
    ("orders", [("order_id", "Order Id", num), ("type", "Type", q), ("order_date", "order date (DateOrders)", q),
                ("shipping_date", "shipping date (DateOrders)", q), ("days_for_shipping_real", "Days for shipping (real)", num),
                ("delivery_status", "Delivery Status", q), ("order_status", "Order Status", q), ("shipping_mode", "Shipping Mode", q),
                ("order_city", "Order City", q), ("order_state", "Order State", q), ("order_country", "Order Country", q),
                ("order_region", "Order Region", q), ("customer_id", "Customer Id", num)]),
    ("order_items", [("order_id", "Order Id", num), ("product_card_id", "Product Card Id", num), ("benefit_per_order", "Benefit per order", num),
                     ("order_item_discount", "Order Item Discount", num), ("order_item_discount_rate", "Order Item Discount Rate", num),
                     ("order_item_profit_ratio", "Order Item Profit Ratio", num), ("order_item_quantity", "Order Item Quantity", num),
                     ("sales", "Sales", num), ("order_item_total", "Order Item Total", num)]),
]


def write_sql(t):
    out = [
        "-- Generated by tools/build_data.py from normalization/Normalization - 3NF.csv. Do not edit.",
        "-- Run sql/01_create_tables.sql first. Parent tables are filled before the tables that reference them.",
        "USE dataco_3nf;",
        "",
    ]
    for name, cols in SQL_TABLES:
        rows = t[name]["rows"]
        out.append(f"INSERT INTO {name} ({', '.join(c for c, _, _ in cols)}) VALUES")
        out.append(",\n".join("  (" + ", ".join(fmt(r[h]) for _, h, fmt in cols) + ")" for r in rows) + ";")
        out.append("")
    SQL.parent.mkdir(exist_ok=True)
    SQL.write_text("\n".join(out), encoding="utf-8")


def main():
    t = read_blocks(SRC)
    data = join(t)
    DST.parent.mkdir(exist_ok=True)
    DST.write_text(
        "// Generated by tools/build_data.py from normalization/Normalization - 3NF.csv. Do not edit.\n"
        "window.DATACO_ORDERS = " + json.dumps(data, ensure_ascii=False, indent=1) + ";\n",
        encoding="utf-8",
    )
    write_sql(t)
    for name in TABLES:
        b = t[name]
        print(f"  {name:<16} {len(b['rows']):>3} rows  (sheet row {b['at'][0]}, column {b['at'][1]})")
    print(f"{len(data)} orders, {sum(len(o['items']) for o in data)} items -> {DST.relative_to(ROOT)}, {SQL.relative_to(ROOT)}")


if __name__ == "__main__":
    main()

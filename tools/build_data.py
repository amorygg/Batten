"""Builds data/orders.js and sql/02_insert_data.sql from the 3NF sheet.

Source: normalization/Normalization - Result.csv, the group's spreadsheet exported as
one CSV. It holds several blocks, each starting with a "Table <Name>" cell, a
header row below it and data rows until the first empty cell in that column.
When a table appears more than once (the sheet also keeps the 2NF versions of
Orders and Products), the block with the fewest columns, the 3NF one, is used.
Order_Location (Order State, Order Country -> Order Region) is read from the sheet
when it has that block, otherwise built from the Orders columns.

The dashboard reads the joined orders (one object per order with its items), the
same shape the database queries will return later.
Run from the project folder:  python tools/build_data.py
"""
import csv
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "normalization" / "Normalization - Result.csv"
DST = ROOT / "data" / "orders.js"
SQL = ROOT / "sql" / "02_insert_data.sql"

TABLES = ["state", "zipcode", "customers", "shipping_mode", "delivery_status", "region",
          "order_location", "department", "category", "products", "orders", "order_items"]
DERIVED = {"order_location"}  # built from Orders when the sheet has no block for it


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
        if name in found:
            tables[name] = min(found[name], key=lambda b: len(b["headers"]))
        elif name not in DERIVED:
            raise SystemExit(f'Table "{name}" not found in {path.name}')
    if "order_location" not in tables:
        tables["order_location"] = order_location(tables["orders"]["rows"])
    return tables


def order_location(orders):
    """One row per (Order State, Order Country); stops if a pair has two regions."""
    out = {}
    for o in orders:
        key = (o["Order State"], o["Order Country"])
        if key in out and out[key]["Order Region"] != o["Order Region"]:
            raise SystemExit(f"{key} has two regions: {out[key]['Order Region']}, {o['Order Region']}")
        out.setdefault(key, {"Order State": key[0], "Order Country": key[1], "Order Region": o["Order Region"]})
    return {"headers": ["Order State", "Order Country", "Order Region"], "rows": list(out.values()), "at": ("built from Orders", "")}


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
    location = {(r["Order State"], r["Order Country"]): r for r in t["order_location"]["rows"]}
    dept = index(t["department"]["rows"], "Department Id")
    cat = index(t["category"]["rows"], "Category Id")
    products = index(t["products"]["rows"], "Product Card Id")

    orders = {}
    for o in t["orders"]["rows"]:
        ref = f"Order {o['Order Id']}"
        cu = lookup(customers, "Customer Id", o["Customer Id"], ref)
        z = lookup(zipcode, "Customer Zipcode", cu["Customer Zipcode"], ref)
        st = lookup(state, "Customer State", z["Customer State"], ref)
        loc = lookup(location, "Order State, Order Country", (o["Order State"], o["Order Country"]), ref)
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
            "market": lookup(region, "Order Region", loc["Order Region"], ref)["Market"],
            "region": loc["Order Region"],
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
        # Not stored in 3NF: total, discount rate and profit ratio come from the stored columns.
        sales, discount, profit = float(i["Sales"]), float(i["Order Item Discount"]), float(i["Benefit per order"])
        total = sales - discount
        order["items"].append({
            "productId": int(p["Product Card Id"]),
            "product": p["Product Name"],
            "category": c["Category Name"],
            "department": d["Department Name"],
            "qty": int(i["Order Item Quantity"]),
            "price": round(float(p["Product Price"]), 2),
            "sales": round(sales, 2),
            "discount": round(discount, 2),
            "discountRate": round(discount / sales, 4) if sales else 0,
            "profitRatio": round(profit / total, 4) if total else 0,
            "image": p["Product Image"],
            "total": round(total, 2),
            "profit": round(profit, 2),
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


SQL_TABLES = [  # key in TABLES, SQL table, [(sql column, sheet column, formatter)]
    ("state", "State", [("Customer_State", "Customer State", q), ("Customer_Country", "Customer Country", q)]),
    ("zipcode", "Zipcode", [("Customer_Zipcode", "Customer Zipcode", q), ("Customer_City", "Customer City", q),
                            ("Customer_State", "Customer State", q)]),
    ("customers", "Customers", [("Customer_ID", "Customer Id", num), ("Customer_Fname", "Customer Fname", q),
                                ("Customer_Lname", "Customer Lname", q), ("Customer_Segment", "Customer Segment", q),
                                ("Customer_Street", "Customer Street", q), ("Customer_Zipcode", "Customer Zipcode", q),
                                ("Latitude", "Latitude", num), ("Longitude", "Longitude", num)]),
    ("shipping_mode", "Shipping_Mode", [("Shipping_Mode", "Shipping Mode", q),
                                        ("Days_for_Shipment_Scheduled", "Days for shipment (scheduled)", num)]),
    ("delivery_status", "Delivery_Status", [("Delivery_Status", "Delivery Status", q),
                                            ("Late_Delivery_Risk", "Late_delivery_risk", num)]),
    ("region", "Region", [("Order_Region", "Order Region", q), ("Market", "Market", q)]),
    ("order_location", "Order_Location", [("Order_State", "Order State", q), ("Order_Country", "Order Country", q),
                                          ("Order_Region", "Order Region", q)]),
    ("orders", "Orders", [("Order_ID", "Order Id", num), ("Type", "Type", q), ("Order_Date", "order date (DateOrders)", q),
                          ("Shipping_Date", "shipping date (DateOrders)", q), ("Days_for_Shipping_Real", "Days for shipping (real)", num),
                          ("Delivery_Status", "Delivery Status", q), ("Order_Status", "Order Status", q),
                          ("Shipping_Mode", "Shipping Mode", q), ("Order_City", "Order City", q), ("Order_State", "Order State", q),
                          ("Order_Country", "Order Country", q), ("Customer_ID", "Customer Id", num)]),
    ("department", "Department", [("Department_ID", "Department Id", num), ("Department_Name", "Department Name", q)]),
    ("category", "Category", [("Category_ID", "Category Id", num), ("Category_Name", "Category Name", q),
                              ("Department_ID", "Department Id", num)]),
    ("products", "Products", [("Product_Card_ID", "Product Card Id", num), ("Product_Name", "Product Name", q),
                              ("Product_Image", "Product Image", q), ("Product_Price", "Product Price", num),
                              ("Category_ID", "Category Id", num)]),
    ("order_items", "Order_Items", [("Order_ID", "Order Id", num), ("Product_Card_ID", "Product Card Id", num),
                                    ("Benefit_Per_Order", "Benefit per order", num),
                                    ("Order_Item_Discount", "Order Item Discount", num),
                                    ("Order_Item_Quantity", "Order Item Quantity", num), ("Sales", "Sales", num)]),
]


def write_sql(t):
    out = [
        "-- Generated by tools/build_data.py from normalization/Normalization - Result.csv. Do not edit.",
        "-- Run sql/01_create_tables.sql first. Parent tables are filled before the tables that reference them.",
        "USE dataco_3nf;",
        "",
    ]
    for key, name, cols in SQL_TABLES:
        rows = t[key]["rows"]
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
        "// Generated by tools/build_data.py from normalization/Normalization - Result.csv. Do not edit.\n"
        "window.DATACO_ORDERS = " + json.dumps(data, ensure_ascii=False, indent=1) + ";\n",
        encoding="utf-8",
    )
    write_sql(t)
    for name in TABLES:
        b = t[name]
        where = f"sheet row {b['at'][0]}, column {b['at'][1]}" if isinstance(b["at"][0], int) else b["at"][0]
        print(f"  {name:<16} {len(b['rows']):>3} rows  ({where})")
    print(f"{len(data)} orders, {sum(len(o['items']) for o in data)} items -> {DST.relative_to(ROOT)}, {SQL.relative_to(ROOT)}")


if __name__ == "__main__":
    main()

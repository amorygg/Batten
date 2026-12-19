# DataCo Control Tower: dashboard prototype

The overview screen from `dashboard_plan.md` (section 5), built on `dataco_sample_100_clean.csv`.

## Open it
Double-click `index.html`. It runs from the file system with no server or build step. The font loads from jsDelivr; without internet it falls back to the system font.

## Files
| Path | What it is |
|---|---|
| `index.html` | Page structure (sidebar, header, stat strip, map + list, charts, drawer) |
| `css/styles.css` | Design tokens and layout from plan section 3, with the breakpoints from 4.2 |
| `js/app.js` | Metrics (plan section 9), map, shipment list, charts, order drawer, filters |
| `data/orders.js` | **Generated** from the cleaned CSV: 27 orders with their 100 items |
| `data/world-map.js` | **Generated** world map (Natural Earth projection, Antarctica removed) |
| `tools/build_data.py` | Regenerates `data/orders.js` |
| `tools/map/build_map.mjs` | Regenerates `data/world-map.js` (needs `npm install` in `tools/map`) |

## After changing the CSV
```
python tools/build_data.py
```
The script stops if one order has different order-level values across its items.

## Moving to the database (plan 11.4, step 3)
`js/app.js` only reads `window.DATACO_ORDERS`: a list of orders, each with an `items` list. Replace `data/orders.js` with an endpoint that returns the same shape from your own SQL queries, and the page keeps working. Metric definitions are in plan section 9.

## Not in this prototype
The Shipments, Exceptions, Customers and Products screens (nav items are shown but inactive), the Database lab pages (group work), and the 3D map (plan 5.6, built last).

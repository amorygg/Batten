# DataCo Control Tower: dashboard prototype

The overview, Shipments, Exceptions, Customers and Products screens of the DataCo Control Tower, built on `dataco_sample_100_clean.csv`. Light and dark themes (switch at the bottom of the sidebar).

## Open it
Double-click `index.html`. It runs from the file system with no server or build step. The font loads from jsDelivr; without internet it falls back to the system font.

- `#/overview`: stat strip, destination map with routes, shipment list, charts, order drawer
- `#/shipments`: every order with search, filters (outcome, mode, market), sortable columns and a CSV download of the filtered rows
- `#/exceptions`: decision queue (Approve / Escalate / Cancel), audit log, transaction demo
- `#/customers`: customer list with search and segment tabs, segment and payment-type charts, customer drawer with order history
- `#/products`: product table with price, units, discount and margin, profit by category, discount rate by product

## Files
| Path | What it is |
|---|---|
| `index.html` | Page shell: sidebar, view area, drawer, dialog, tooltip, toast |
| `css/styles.css` | Design tokens, layout and breakpoints |
| `js/core.js` | Data preparation, metric definitions, decision rules and the decision store |
| `js/ui.js` | Shared pieces: tooltip, dropdown, order drawer, decision dialog, toast |
| `js/overview.js` | Overview screen |
| `js/shipments.js` | Shipments screen |
| `js/exceptions.js` | Exceptions screen |
| `js/customers.js` | Customers screen |
| `js/products.js` | Products screen |
| `js/main.js` | Hash router; keeps the nav counts and an open drawer in sync |
| `data/orders.js` | **Generated** from the cleaned CSV: 27 orders with their 100 items |
| `data/world-map.js` | **Generated** world map (Natural Earth projection, Antarctica removed) |
| `tools/build_data.py` | Regenerates `data/orders.js` |
| `tools/map/build_map.mjs` | Regenerates `data/world-map.js` (needs `npm install` in `tools/map`) |

## After changing the CSV
```
python tools/build_data.py
```
The script stops if one order has different order-level values across its items.

## Exceptions: how decisions are saved in the prototype
Without a database, decisions live in the browser's `localStorage`, under one key. That key holds both the status changes and the audit log, so a decision is written in a single step: the status change and its audit entry are saved together or not at all.

- **Rollback:** switch on "Make the next audit write fail". The decision then stops before it is saved, and nothing changes.
- **Concurrency:** every order has a version number. A decision is only saved if the version is still the one shown when the dialog opened. To see this, open the page in two tabs and decide the same order in both: the second decision is refused.
- **Reset demo data** clears all decisions, so every order is back to its status in the CSV.

In the real website, the same steps become one database transaction: lock or version-check the order row, update its status, insert the audit row, then commit. The SQL is the group's own work.

## Moving to the database
The screens only read `window.DATACO_ORDERS`: a list of orders, each with an `items` list. Replace `data/orders.js` with an endpoint that returns the same shape from your own queries. Replace `DC.decide` in `js/core.js` with a call to your transaction endpoint.

## Not in this prototype
The Database lab pages (group work), and the 3D map, which is planned last.

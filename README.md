# DataCo Control Tower: dashboard prototype

The overview, Shipments, Exceptions, Customers, Products and Import data screens of the DataCo Control Tower. By default it shows `dataco_sample_100_clean.csv`; an imported DataCo CSV replaces it on every screen. Light and dark themes (switch at the bottom of the sidebar).

## Open it
Double-click `index.html`. It runs from the file system with no server or build step. The font loads from jsDelivr; without internet it falls back to the system font.

Served over http(s) (GitHub Pages, VS Code Live Server, `python -m http.server`), the address bar drops `index.html` and shows `…/#/overview`. A double-clicked file keeps `index.html`, because browsers don't let a `file://` page change its own path.

- `#/overview`: stat cards, destination map with routes (2D, or 3D with the switch above the map), shipment list, charts, order drawer
- `#/shipments`: every order with search, filters (outcome, mode, market), sortable columns and a CSV download of the filtered rows
- `#/exceptions`: decision queue (Approve / Escalate / Cancel), audit log, transaction demo
- `#/customers`: customer list with search and segment tabs, segment and payment-type charts, customer drawer with order history
- `#/products`: product table with price, units, discount and margin, profit by category, discount rate by product
- `#/import`: load a DataCo CSV that replaces the current data; restore the sample

## Files
| Path | What it is |
|---|---|
| `index.html` | Page shell: sidebar, view area, drawer, dialog, tooltip, toast |
| `css/styles.css` | Design tokens, layout and breakpoints |
| `js/core.js` | Data loading (sample or import), country lookup, metric definitions, decision rules and store |
| `js/ui.js` | Shared pieces: stat card, tooltip, dropdown, order and customer drawer, decision dialog, toast |
| `js/overview.js` | Overview screen |
| `js/map3d.js` | 3D map: slab, warehouses, parcel stacks, routes, planes and trucks (three.js, loaded on demand) |
| `js/shipments.js` | Shipments screen |
| `js/exceptions.js` | Exceptions screen |
| `js/customers.js` | Customers screen |
| `js/products.js` | Products screen |
| `js/import.js` | Import data screen: CSV reading, cleaning, checks, preview report |
| `js/main.js` | Hash router, theme switch, clean address, nav counts |
| `data/orders.js` | **Generated** from the cleaned CSV: 27 orders with their 100 items |
| `data/world-map.js` | **Generated** world map (Natural Earth projection, Antarctica removed) with country codes and centres |
| `tools/build_data.py` | Regenerates `data/orders.js` |
| `tools/map/build_map.mjs` | Regenerates `data/world-map.js` (needs `npm install` in `tools/map`) |

## Import data
Import data reads a CSV with the DataCo columns (the original export or any sample of it), up to 5,000 rows.

1. **Read:** UTF-8 first; if that gives broken characters, Windows-1252 (the encoding of the original DataCo file).
2. **Clean:** the rules from `cleaning_log.md`: flip positive US/PR longitudes, mark impossible ones invalid, pad zip codes, restore product names cut at 45 characters, remove double spaces.
3. **Check:** rows with an unreadable number or date, or an unknown status, mode or payment type, are rejected. An order whose rows disagree on order-level values is rejected as a whole.
4. **Preview:** a report shows rows loaded and rejected (with line numbers), what was cleaned, and countries that can't be placed on the map. Nothing changes until **Replace current data** is clicked.
5. **Replace:** the cleaned orders are saved in the browser and every screen reloads with them. The Exceptions decisions are cleared, because they belong to the old orders. **Restore sample data** goes back to the bundled sample.

Country names are Spanish in DataCo. Any country is matched through the browser's built-in Spanish and English country names (plus a few DataCo spellings such as "Costa de Marfil"), and placed at the centre of its largest land area. Countries too small for the world map (e.g. Singapore) keep their orders but get no bubble.

The browser can only hold a few MB, so the full 180,000-row DataCo file belongs in the database, not in this prototype.

## After changing the bundled CSV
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
The screens only read a list of orders, each with an `items` list (`window.DATACO_ORDERS`, or the imported copy). Replace `data/orders.js` with an endpoint that returns the same shape from your own queries, and point Import data at an upload endpoint that loads the file into your tables. Replace `DC.decide` in `js/core.js` with a call to your transaction endpoint.

## 3D map
The 2D | 3D switch above the overview map opens the same data in 3D:

- **Map slab:** the 2D world map drawn on a thin slab, with destination countries one step darker.
- **Warehouses:** one per registered location (nearby ones, such as the Los Angeles area, share a building). The parcel pile shows how many orders left from there.
- **Parcel stacks:** one per destination country, one cube per order, colored by outcome (late at the bottom).
- **Routes and vehicles:** a plane on an arc for air, a truck on the ground for road (both *assumed*, plan 10.2). Late routes are dashed. Vehicles move slower when the actual shipping took longer. Canceled orders have a grey route and no vehicle.

Drag to rotate, scroll to zoom, right-drag to pan; **Reset view** and **Pause / Play** are in the corner. Hover anything for details; click a vehicle to open its order, or a stack to filter by its country. Market and country filters rebuild the scene.

three.js (0.170, from jsDelivr) loads only when 3D is opened, so the dashboard opens as fast as before. If WebGL is off or the library can't be downloaded, the map switches back to 2D with a message. The scene reuses one set of shapes and materials, uses no real-time shadows, and stops drawing when it is off screen, the tab is hidden, or the animation is paused. Phones start in 2D, and "reduce motion" starts the animation paused.

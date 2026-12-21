# DataCo Control Tower: dashboard prototype

The overview, Shipments, Exceptions, Customers and Products screens of the DataCo Control Tower. The data comes from the group's 3NF database (12 tables, see `sql/`): 31 orders with 48 order items, joined back into orders in `data/orders.js`. Light and dark themes (switch at the bottom of the sidebar).

## Open it
Double-click `index.html`. It runs from the file system with no server or build step. The font loads from jsDelivr; without internet it falls back to the system font.

Served over http(s) (GitHub Pages, VS Code Live Server, `python -m http.server`), the address bar drops `index.html` and shows `…/#/overview`. A double-clicked file keeps `index.html`, because browsers don't let a `file://` page change its own path.

- `#/overview`: stat cards, destination map with routes (2D, or 3D with the switch above the map), shipment list, charts, order drawer
- `#/shipments`: every order with search, filters (outcome, mode, market), sortable columns and a CSV download of the filtered rows
- `#/exceptions`: decision queue (Approve / Escalate / Cancel), audit log, transaction demo
- `#/customers`: customer list with search and segment tabs, segment and payment-type charts, customer drawer with order history
- `#/products`: product table with price, units, discount and margin, profit by category, discount rate by product

## Files
| Path | What it is |
|---|---|
| `index.html` | Page shell: sidebar, view area, drawer, dialog, tooltip, toast |
| `css/styles.css` | Design tokens, layout and breakpoints |
| `js/core.js` | Data loading, country lookup, metric definitions, decision rules and store |
| `js/ui.js` | Shared pieces: stat card, tooltip, dropdown, order and customer drawer, decision dialog, toast |
| `js/overview.js` | Overview screen |
| `js/map3d.js` | 3D map: slab, warehouses, parcel stacks, routes, planes and trucks (three.js, loaded on demand) |
| `js/shipments.js` | Shipments screen |
| `js/exceptions.js` | Exceptions screen |
| `js/customers.js` | Customers screen |
| `js/products.js` | Products screen |
| `js/main.js` | Hash router, theme switch, clean address, nav counts |
| `data/orders.js` | **Generated**: the 3NF tables joined into 31 orders with their 48 items |
| `sql/01_create_tables.sql` | The 12 tables of the 3NF ERD with primary and foreign keys (MySQL 8 / MariaDB; also importable in Visual Paradigm via Reverse DDL) |
| `sql/02_insert_data.sql` | **Generated** INSERT statements for the 12 tables |
| `data/world-map.js` | **Generated** world map (Natural Earth projection, Antarctica removed) with country codes and centres |
| `tools/build_data.py` | Regenerates `data/orders.js` and `sql/02_insert_data.sql` from the final 3NF sheet (`normalization/Normalization - Result.csv`, kept locally, not in git) |
| `.vercelignore` | Keeps tools, SQL, notes and raw data out of the Vercel deployment |
| `tools/map/build_map.mjs` | Regenerates `data/world-map.js` (needs `npm install` in `tools/map`) |

## Map tools (2D and 3D)
- **Color:** routes, bubbles and 3D cubes by Outcome, Market (the three largest markets, the rest as "Other"), Shipping mode (one blue ramp, darker = faster) or Profit / loss. Remembered in the browser.
- **Timeline:** plays the orders in date order. A route appears on the order date, a dot (2D) or vehicle (3D) travels until the shipping date, then the order lands on its bubble or stack. It slows down while an order is on its way and skips empty months. Drag the slider to scrub; the ticks above it are the order dates.
- **Full screen:** the map and the shipment list cover the screen. **Shipments** opens or closes the list; clicking an order there highlights its route (the route card has *Open order*). Esc leaves full screen. The 3D camera refits whenever the map changes size, until you move it yourself.

## 2D map
- **Show on map:** the chips above the map turn On time, Early, Late and Canceled orders on and off (count per chip), for the routes, the destination bubbles and the store markers. **Late route** draws late routes dashed and on top; it needs Late turned on. The choice is remembered in the browser. The outcome chips also filter the 3D view.
- **Bubbles:** one per destination country, sized by orders, split into a pie by outcome, with the order count inside. Hover for the breakdown; click to filter the page by that country.
- **Zoom:** the + / − / whole-world buttons, Ctrl + scroll (or a trackpad pinch), or double-click (Shift + double-click zooms out). Drag to move around when zoomed in. Marks keep their size on screen.

Country names are Spanish in DataCo. Any country is matched through the browser's built-in Spanish and English country names (plus a few DataCo spellings such as "Costa de Marfil"), and placed at the centre of its largest land area. Countries too small for the world map (e.g. Singapore) keep their orders but get no bubble.


## After changing the 3NF sheet
```
python tools/build_data.py
```
The script finds the tables in the sheet (where a table appears twice, it takes the 3NF block with fewer columns). If the sheet has no `Order_Location` block, it builds one from the Order State, Order Country and Order Region columns of Orders. It stops on a duplicate key or a foreign key that points to no row. It writes `data/orders.js` and `sql/02_insert_data.sql`.

## Database
In MySQL / MariaDB (e.g. phpMyAdmin or the `mysql` client), run `sql/01_create_tables.sql`, then `sql/02_insert_data.sql`. The first creates the `dataco_3nf` database and drops and recreates the tables, so it can be run again. Scheduled days, late-delivery risk, region and market are not stored in `Orders`: they come from `Shipping_Mode`, `Delivery_Status`, and `Order_Location` → `Region` through joins. `Order_Items` stores Sales, discount, quantity and benefit only; item total (Sales − discount), discount rate and profit ratio are calculated.

## Exceptions: how decisions are saved in the prototype
Without a database, decisions live in the browser's `localStorage`, under one key. That key holds both the status changes and the audit log, so a decision is written in a single step: the status change and its audit entry are saved together or not at all.

- **Rollback:** switch on "Make the next audit write fail". The decision then stops before it is saved, and nothing changes.
- **Concurrency:** every order has a version number. A decision is only saved if the version is still the one shown when the dialog opened. To see this, open the page in two tabs and decide the same order in both: the second decision is refused.
- **Reset demo data** clears all decisions, so every order is back to its status in the database.

In the real website, the same steps become one database transaction: lock or version-check the order row, update its status, insert the audit row, then commit. The SQL is the group's own work.

## Deploy on Vercel
The site is static (no build step), so Vercel serves the folder as it is. `.vercelignore` leaves out `DataCo/`, `normalization/`, `tools/`, `sql/` and the notes.

- **From GitHub:** push, then on vercel.com choose *Add New → Project*, import the repository, set *Framework Preset* to **Other**, leave *Build Command* and *Output Directory* empty, and deploy. Every later push redeploys.
- **From this folder:** `npx vercel` (first time: log in and answer the setup questions), then `npx vercel --prod` for the public address.

## Moving to the database
The screens only read a list of orders, each with an `items` list (`window.DATACO_ORDERS`). Replace `data/orders.js` with an endpoint that returns the same shape from your own queries (join `Order_Items` → `Orders` → `Customers` → `Zipcode` → `State`, `Orders` → `Order_Location` → `Region`, and `Products` → `Category` → `Department`). Replace `DC.decide` in `js/core.js` with a call to your transaction endpoint.

## 3D map
The 2D | 3D switch above the overview map opens the same data in 3D:

- **Map slab:** the 2D world map drawn on a thin slab, with destination countries one step darker.
- **Warehouses:** one per registered location (nearby ones, such as the Los Angeles area, share a building). The parcel pile shows how many orders left from there.
- **Parcel stacks:** one per destination country, one cube per order, colored by outcome (late at the bottom).
- **Routes and vehicles:** a plane on an arc for air, a truck on the ground for road (both *assumed*, plan 10.2). Late routes are dashed. Vehicles move slower when the actual shipping took longer. Canceled orders have a grey route and no vehicle.

Drag to rotate, scroll to zoom, right-drag to pan; **Reset view** and **Pause / Play** are in the corner. Hover anything for details; click a vehicle to open its order, or a stack to filter by its country. Market and country filters rebuild the scene.

three.js (0.170, from jsDelivr) loads only when 3D is opened, so the dashboard opens as fast as before. If WebGL is off or the library can't be downloaded, the map switches back to 2D with a message. The scene reuses one set of shapes and materials, uses no real-time shadows, and stops drawing when it is off screen, the tab is hidden, or the animation is paused. Phones start in 2D, and "reduce motion" starts the animation paused.

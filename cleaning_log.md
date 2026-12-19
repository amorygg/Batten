# Cleaning log: dataco_sample_100

Source: `dataco_sample_100.csv` (100 item rows, 27 orders, 43 columns, UTF-8).
Output: `dataco_sample_100_clean.csv`, with the same rows, columns and row order. It is **not normalized**: the group's 3NF design starts from this file.

Rule: we fix only values that are clearly wrong and have one correct answer. Values that are odd but could be real business data are kept as they are and listed in part 2.

## 1. Corrections (75 cells in 68 rows)

| # | Column | Problem | Fix | Rows | Orders |
|---|---|---|---|---|---|
| 1 | `Longitude` | Las Vegas, NV is stored as `115.0497894` (positive), which places the store in China. US and Puerto Rico locations always have a negative longitude. | Flip the sign: `-115.0497894` | 14 | 19223, 24126, 35739 |
| 2 | `Customer Zipcode` | Leading zeros were lost because the zip code was stored as a number: Caguas, PR `725`; East Brunswick, NJ `8816` | Left-pad to 5 digits: `00725`, `08816` | 39 | 18823, 26649, 27879, 36989, 41886, 43090, 46325, 46613, 47227, 55283, 67915 |
| 3 | `Product Name` | Names are cut off at 45 characters: "Diamondback Women's Serene Classic Comfort Bi", "Under Armour Girls' Toddler Spine Surge Runni" | Restored from the `Product Image` URL of the same row: "Diamondback Women's Serene Classic Comfort Bike 2014" (product 957), "Under Armour Girls' Toddler Spine Surge Running Shoe" (product 627) | 17 | 12645, 19223, 20718, 24126, 27879, 32822, 35739, 36989, 41913, 43090, 46613, 48111, 49117, 56576 |
| 4 | `Order Region` | Double space: `South of  USA` | `South of USA` | 5 | 34678 |

Check after cleaning: 100 rows × 43 columns. Only the four columns above differ from the source. All dashboard metrics are unchanged: 27 orders, 15 customers, 17 late of 25 shipped, +1.04 days vs plan, $17,489.64 net sales.

**Excel warning:** opening and saving the CSV in Excel removes the zip zeros again. Import `Customer Zipcode` as text (VARCHAR in the database).

## 2. Kept as is (real data, explained in the report)

| Observation | Example | Why we keep it | How the dashboard handles it |
|---|---|---|---|
| Order Status contradicts Delivery Status | 11 orders are still PENDING_PAYMENT (5), PROCESSING (4), PENDING (1) or ON_HOLD (1), yet already have "Late delivery" or "Shipping on time" and a shipping date | It is how the source data is recorded; changing it would invent values | The metric is called "Shipped orders", not "Delivered"; the report explains the contradiction |
| Fraud order already canceled | Order 64329: SUSPECTED_FRAUD + "Shipping canceled", real days 5 | Real record | The Exceptions screen defines what Approve does to an order whose shipment is canceled |
| Lead time vs real days | Order 41886 (Same Day): shipping date is 12 h after the order date, real days = 0 | The day count is rounded down | The consistency check compares whole days (floor) |
| Spanish country and region names | `Alemania`, `SudAfrica`, `Estados Unidos` | Source values | The app translates them with a lookup table (country → English name → map position) |
| Product, category and department don't match | "Nike Men's Dri-FIT Victory Golf Polo" in *Women's Apparel* under *Golf*; a running shoe in *Cardio Equipment* under *Footwear* | That is the catalogue as recorded | A note under "Sales by department" |
| Rounded profit ratio | `Order Item Profit Ratio` has 2 decimals, so ratio × total is off by a few cents | Rounding, not an error | Profit is always taken from `Order Profit Per Order` |
| "Per order" column is per item | `Order Profit Per Order` differs between the rows of one order | Misleading source name | Order profit = sum over the order's items |
| `Sales` is before discount | `Sales` − `Order Item Discount` = `Order Item Total` on every row | Correct, just easy to confuse | The dashboard shows "Net sales" from `Order Item Total` ($17,490), not `Sales` ($19,878) |
| Several coordinates in Caguas, PR | 4 slightly different points | They belong to 4 different customers (each customer has one street and one coordinate) | Grouped into one marker by city + state on the map |
| Repeated first and last names | 3 customers named Mary; Peter Smith, Joe Smith and Sarah Smith | Different people | Customers are counted by `Customer Id` |

-- DataCo sample: 3NF database (11 tables), from normalization/Normalization - 3NF.csv
-- MySQL 8 / MariaDB. Run this file first, then 02_insert_data.sql.

CREATE DATABASE IF NOT EXISTS dataco_3nf CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE dataco_3nf;

-- Children first, so the script can be run again.
DROP TABLE IF EXISTS order_items;
DROP TABLE IF EXISTS orders;
DROP TABLE IF EXISTS products;
DROP TABLE IF EXISTS category;
DROP TABLE IF EXISTS department;
DROP TABLE IF EXISTS region;
DROP TABLE IF EXISTS delivery_status;
DROP TABLE IF EXISTS shipping_mode;
DROP TABLE IF EXISTS customers;
DROP TABLE IF EXISTS zipcode;
DROP TABLE IF EXISTS state;

-- Customer State -> Customer Country
CREATE TABLE state (
  state_code  CHAR(2)     NOT NULL,
  country     VARCHAR(40) NOT NULL,
  PRIMARY KEY (state_code)
);

-- Customer Zipcode -> Customer City, Customer State
CREATE TABLE zipcode (
  zipcode     CHAR(5)     NOT NULL,   -- text, keeps the leading zero of 00725
  city        VARCHAR(60) NOT NULL,
  state_code  CHAR(2)     NOT NULL,
  PRIMARY KEY (zipcode),
  FOREIGN KEY (state_code) REFERENCES state (state_code)
);

-- Customer Id -> name, segment, street, zipcode, coordinates
CREATE TABLE customers (
  customer_id INT           NOT NULL,
  first_name  VARCHAR(40)   NOT NULL,
  last_name   VARCHAR(40)   NOT NULL,
  segment     VARCHAR(20)   NOT NULL,
  street      VARCHAR(100)  NOT NULL,
  zipcode     CHAR(5)       NOT NULL,
  latitude    DECIMAL(10,8) NOT NULL,
  longitude   DECIMAL(11,8) NOT NULL,
  PRIMARY KEY (customer_id),
  FOREIGN KEY (zipcode) REFERENCES zipcode (zipcode)
);

-- Shipping Mode -> Days for shipment (scheduled)
CREATE TABLE shipping_mode (
  shipping_mode  VARCHAR(20) NOT NULL,
  scheduled_days INT         NOT NULL,
  PRIMARY KEY (shipping_mode)
);

-- Delivery Status -> Late_delivery_risk
CREATE TABLE delivery_status (
  delivery_status    VARCHAR(20) NOT NULL,
  late_delivery_risk TINYINT     NOT NULL CHECK (late_delivery_risk IN (0, 1)),
  PRIMARY KEY (delivery_status)
);

-- Order Region -> Market
CREATE TABLE region (
  order_region VARCHAR(40) NOT NULL,
  market       VARCHAR(20) NOT NULL,
  PRIMARY KEY (order_region)
);

-- Department Id -> Department Name
CREATE TABLE department (
  department_id   INT         NOT NULL,
  department_name VARCHAR(40) NOT NULL,
  PRIMARY KEY (department_id)
);

-- Category Id -> Category Name, Department Id
CREATE TABLE category (
  category_id   INT         NOT NULL,
  category_name VARCHAR(50) NOT NULL,
  department_id INT         NOT NULL,
  PRIMARY KEY (category_id),
  FOREIGN KEY (department_id) REFERENCES department (department_id)
);

-- Product Card Id -> name, image, price, Category Id
CREATE TABLE products (
  product_card_id INT           NOT NULL,
  product_name    VARCHAR(100)  NOT NULL,
  product_image   VARCHAR(255)  NOT NULL,
  product_price   DECIMAL(10,2) NOT NULL,
  category_id     INT           NOT NULL,
  PRIMARY KEY (product_card_id),
  FOREIGN KEY (category_id) REFERENCES category (category_id)
);

-- Order Id -> order facts; scheduled days, late risk and market come from the lookups
CREATE TABLE orders (
  order_id               INT         NOT NULL,
  type                   VARCHAR(10) NOT NULL,   -- payment type: DEBIT, TRANSFER, CASH, PAYMENT
  order_date             DATETIME    NOT NULL,
  shipping_date          DATETIME    NOT NULL,
  days_for_shipping_real INT         NOT NULL,
  delivery_status        VARCHAR(20) NOT NULL,
  order_status           VARCHAR(20) NOT NULL,
  shipping_mode          VARCHAR(20) NOT NULL,
  order_city             VARCHAR(60) NOT NULL,
  order_state            VARCHAR(60) NOT NULL,
  order_country          VARCHAR(40) NOT NULL,
  order_region           VARCHAR(40) NOT NULL,
  customer_id            INT         NOT NULL,
  PRIMARY KEY (order_id),
  FOREIGN KEY (delivery_status) REFERENCES delivery_status (delivery_status),
  FOREIGN KEY (shipping_mode)   REFERENCES shipping_mode (shipping_mode),
  FOREIGN KEY (order_region)    REFERENCES region (order_region),
  FOREIGN KEY (customer_id)     REFERENCES customers (customer_id)
);

-- (Order Id, Product Card Id) -> one product line of an order
CREATE TABLE order_items (
  order_id                 INT           NOT NULL,
  product_card_id          INT           NOT NULL,
  benefit_per_order        DECIMAL(10,2) NOT NULL,   -- profit of this item line
  order_item_discount      DECIMAL(10,2) NOT NULL,
  order_item_discount_rate DECIMAL(5,2)  NOT NULL,
  order_item_profit_ratio  DECIMAL(6,2)  NOT NULL,
  order_item_quantity      INT           NOT NULL,
  sales                    DECIMAL(10,2) NOT NULL,   -- before discount
  order_item_total         DECIMAL(10,2) NOT NULL,   -- after discount (net sales)
  PRIMARY KEY (order_id, product_card_id),
  FOREIGN KEY (order_id)        REFERENCES orders (order_id),
  FOREIGN KEY (product_card_id) REFERENCES products (product_card_id)
);

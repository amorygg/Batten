-- ERD DataCo Supply Chain: 3NF normalization (12 tables)
-- MySQL 8 / MariaDB. Run this file first, then 02_insert_data.sql.
-- For Visual Paradigm: Tools > DB > Reverse DDL... (choose MySQL).
-- Parent tables are created before the tables that reference them.

CREATE DATABASE IF NOT EXISTS dataco_3nf CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE dataco_3nf;

-- Children first, so the script can be run again.
DROP TABLE IF EXISTS Order_Items;
DROP TABLE IF EXISTS Orders;
DROP TABLE IF EXISTS Products;
DROP TABLE IF EXISTS Category;
DROP TABLE IF EXISTS Department;
DROP TABLE IF EXISTS Order_Location;
DROP TABLE IF EXISTS Region;
DROP TABLE IF EXISTS Delivery_Status;
DROP TABLE IF EXISTS Shipping_Mode;
DROP TABLE IF EXISTS Customers;
DROP TABLE IF EXISTS Zipcode;
DROP TABLE IF EXISTS State;

-- ===== Customer group =====
CREATE TABLE State (
  Customer_State    varchar(10)  NOT NULL,
  Customer_Country  varchar(100) NULL,
  PRIMARY KEY (Customer_State)
);

CREATE TABLE Zipcode (
  Customer_Zipcode  varchar(10)  NOT NULL,
  Customer_City     varchar(100) NULL,
  Customer_State    varchar(10)  NOT NULL,
  PRIMARY KEY (Customer_Zipcode),
  CONSTRAINT FK_Zipcode_State FOREIGN KEY (Customer_State)
    REFERENCES State (Customer_State)
);

CREATE TABLE Customers (
  Customer_ID       integer(10)    NOT NULL,
  Customer_Fname    varchar(50)    NULL,
  Customer_Lname    varchar(50)    NULL,
  Customer_Segment  varchar(30)    NULL,
  Customer_Street   varchar(150)   NULL,
  Customer_Zipcode  varchar(10)    NOT NULL,
  Latitude          decimal(10, 8) NULL,
  Longitude         decimal(11, 8) NULL,
  PRIMARY KEY (Customer_ID),
  CONSTRAINT FK_Customers_Zipcode FOREIGN KEY (Customer_Zipcode)
    REFERENCES Zipcode (Customer_Zipcode)
);

-- ===== Order detail group =====
CREATE TABLE Shipping_Mode (
  Shipping_Mode                varchar(30) NOT NULL,
  Days_for_Shipment_Scheduled  integer(10) NULL,
  PRIMARY KEY (Shipping_Mode)
);

CREATE TABLE Delivery_Status (
  Delivery_Status     varchar(30) NOT NULL,
  Late_Delivery_Risk  integer(1)  NULL,
  PRIMARY KEY (Delivery_Status)
);

CREATE TABLE Region (
  Order_Region  varchar(50) NOT NULL,
  Market        varchar(50) NULL,
  PRIMARY KEY (Order_Region)
);

CREATE TABLE Order_Location (
  Order_State    varchar(100) NOT NULL,
  Order_Country  varchar(100) NOT NULL,
  Order_Region   varchar(50)  NOT NULL,
  PRIMARY KEY (Order_State, Order_Country),
  CONSTRAINT FK_OrderLocation_Region FOREIGN KEY (Order_Region)
    REFERENCES Region (Order_Region)
);

-- ===== Transaction group =====
CREATE TABLE Orders (
  Order_ID                integer(10)  NOT NULL,
  Type                    varchar(20)  NULL,
  Order_Date              datetime     NULL,
  Shipping_Date           datetime     NULL,
  Days_for_Shipping_Real  integer(10)  NULL,
  Delivery_Status         varchar(30)  NOT NULL,
  Order_Status            varchar(30)  NULL,
  Shipping_Mode           varchar(30)  NOT NULL,
  Order_City              varchar(100) NULL,
  Order_State             varchar(100) NOT NULL,
  Order_Country           varchar(100) NOT NULL,
  Customer_ID             integer(10)  NOT NULL,
  PRIMARY KEY (Order_ID),
  CONSTRAINT FK_Orders_Customers FOREIGN KEY (Customer_ID)
    REFERENCES Customers (Customer_ID),
  CONSTRAINT FK_Orders_ShippingMode FOREIGN KEY (Shipping_Mode)
    REFERENCES Shipping_Mode (Shipping_Mode),
  CONSTRAINT FK_Orders_DeliveryStatus FOREIGN KEY (Delivery_Status)
    REFERENCES Delivery_Status (Delivery_Status),
  CONSTRAINT FK_Orders_OrderLocation FOREIGN KEY (Order_State, Order_Country)
    REFERENCES Order_Location (Order_State, Order_Country)
);

-- ===== Product group =====
CREATE TABLE Department (
  Department_ID    integer(10)  NOT NULL,
  Department_Name  varchar(100) NULL,
  PRIMARY KEY (Department_ID)
);

CREATE TABLE Category (
  Category_ID    integer(10)  NOT NULL,
  Category_Name  varchar(100) NULL,
  Department_ID  integer(10)  NOT NULL,
  PRIMARY KEY (Category_ID),
  CONSTRAINT FK_Category_Department FOREIGN KEY (Department_ID)
    REFERENCES Department (Department_ID)
);

CREATE TABLE Products (
  Product_Card_ID  integer(10)    NOT NULL,
  Product_Name     varchar(150)   NULL,
  Product_Image    varchar(500)   NULL,
  Product_Price    decimal(10, 2) NULL,
  Category_ID      integer(10)    NOT NULL,
  PRIMARY KEY (Product_Card_ID),
  CONSTRAINT FK_Products_Category FOREIGN KEY (Category_ID)
    REFERENCES Category (Category_ID)
);

-- ===== Transaction detail =====
-- Order item total (Sales - Order_Item_Discount), discount rate and profit ratio are
-- not stored: they are calculated from the columns below.
CREATE TABLE Order_Items (
  Order_ID             integer(10)    NOT NULL,
  Product_Card_ID      integer(10)    NOT NULL,
  Benefit_Per_Order    decimal(10, 2) NULL,
  Order_Item_Discount  decimal(10, 2) NULL,
  Order_Item_Quantity  integer(10)    NULL,
  Sales                decimal(10, 2) NULL,
  PRIMARY KEY (Order_ID, Product_Card_ID),
  CONSTRAINT FK_OrderItems_Orders FOREIGN KEY (Order_ID)
    REFERENCES Orders (Order_ID),
  CONSTRAINT FK_OrderItems_Products FOREIGN KEY (Product_Card_ID)
    REFERENCES Products (Product_Card_ID)
);

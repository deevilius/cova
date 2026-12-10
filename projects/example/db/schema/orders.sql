WHENEVER SQLERROR EXIT FAILURE
-- Schema and seed data for the DB examples. Executed as APP_USER "tyrell" in FREEPDB1.
CREATE TABLE orders (
  id         NUMBER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  reference  VARCHAR2(64)  NOT NULL UNIQUE,
  customer   VARCHAR2(200) NOT NULL,
  amount     NUMBER(10, 2) NOT NULL,
  status     VARCHAR2(20)  DEFAULT 'NEW' NOT NULL,
  created_at TIMESTAMP     DEFAULT SYSTIMESTAMP NOT NULL
);

INSERT INTO orders (reference, customer, amount, status) VALUES ('seed-1', 'Ada Lovelace', 120, 'NEW');
INSERT INTO orders (reference, customer, amount, status) VALUES ('seed-2', 'Alan Turing', 80, 'SHIPPED');
INSERT INTO orders (reference, customer, amount, status) VALUES ('seed-3', 'Grace Hopper', 42, 'SHIPPED');
COMMIT;
EXIT

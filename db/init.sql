-- =========================================================
-- Prekių valdymo IS – pilna SQL schema (PostgreSQL 15+)
-- =========================================================

-- 0) Naudingi plėtiniai
CREATE EXTENSION IF NOT EXISTS citext;      -- patogiems el. paštams (case-insensitive)
CREATE EXTENSION IF NOT EXISTS pgcrypto;    -- jei prireiktų sugeneruoti ID, tokenus

-- ---------------------------------------------------------
-- 1) PAGRINDINIAI OBJEKTAI: produktai, kainos, akcijos
-- ---------------------------------------------------------

-- Produktai
CREATE TABLE products (
  id           BIGSERIAL PRIMARY KEY,
  sku          TEXT NOT NULL UNIQUE,
  name         TEXT NOT NULL,
  description  TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Kainos (galioja nuo ... iki ..., paprastumo dėlei neblokuojame persidengimų)
CREATE TABLE prices (
  id           BIGSERIAL PRIMARY KEY,
  product_id   BIGINT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  base_price   NUMERIC(12,2) NOT NULL CHECK (base_price >= 0),
  currency     TEXT NOT NULL DEFAULT 'EUR',
  valid_from   TIMESTAMPTZ NOT NULL,
  valid_to     TIMESTAMPTZ,
  CONSTRAINT prices_valid_range_chk CHECK (valid_to IS NULL OR valid_to > valid_from)
);
CREATE INDEX prices_product_valid_idx
  ON prices(product_id, valid_from DESC);

-- Akcijos / nuolaidos
CREATE TABLE promotions (
  id         BIGSERIAL PRIMARY KEY,
  name       TEXT NOT NULL,
  type       TEXT NOT NULL CHECK (type IN ('PERCENT','FIXED')),  -- % arba fiksuota suma
  value      NUMERIC(12,2) NOT NULL CHECK (value >= 0),
  starts_at  TIMESTAMPTZ NOT NULL,
  ends_at    TIMESTAMPTZ,
  active     BOOLEAN NOT NULL DEFAULT true,
  CONSTRAINT promotions_range_chk CHECK (ends_at IS NULL OR ends_at > starts_at)
);

-- Akcijos pritaikymas konkrečioms prekėms (N:N)
CREATE TABLE promotion_products (
  promotion_id  BIGINT NOT NULL REFERENCES promotions(id) ON DELETE CASCADE,
  product_id    BIGINT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  PRIMARY KEY (promotion_id, product_id)
);
CREATE INDEX promotion_products_product_idx ON promotion_products(product_id);

-- ---------------------------------------------------------
-- 2) KLIENTAI IR UŽSAKYMAI
-- ---------------------------------------------------------

-- Klientai
CREATE TABLE clients (
  id         SERIAL PRIMARY KEY,
  email      CITEXT NOT NULL UNIQUE,
  name       TEXT,
  phone      TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Užsakymo numerio seka ir generatorius
CREATE SEQUENCE IF NOT EXISTS order_number_seq;

CREATE OR REPLACE FUNCTION generate_order_number(p_at TIMESTAMPTZ DEFAULT now())
RETURNS TEXT LANGUAGE plpgsql AS $$
DECLARE
  y TEXT := to_char(p_at, 'YYYY');
  n BIGINT;
BEGIN
  n := nextval('order_number_seq');
  RETURN 'ORD-' || y || '-' || lpad(n::text, 6, '0');
END $$;

-- Užsakymai
CREATE TABLE orders (
  id             BIGSERIAL PRIMARY KEY,
  client_id      INT REFERENCES clients(id) ON DELETE SET NULL,
  external_number TEXT UNIQUE,                               -- pvz. ORD-2025-000123
  status         TEXT NOT NULL DEFAULT 'New'
                   CHECK (status IN ('New','PendingPayment','Paid','Picking','Shipped','Delivered','Cancelled')),
  total_amount   NUMERIC(12,2) NOT NULL DEFAULT 0,
  currency       TEXT NOT NULL DEFAULT 'EUR',
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Užsakymo eilučių lentelė (kainos fiksuojamos užsakymo metu)
CREATE TABLE order_items (
  id             BIGSERIAL PRIMARY KEY,
  order_id       BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id     BIGINT NOT NULL REFERENCES products(id),
  qty            NUMERIC(10,2) NOT NULL CHECK (qty > 0),
  unit_price     NUMERIC(12,2) NOT NULL CHECK (unit_price >= 0),   -- efektyvi kaina pirkimo metu
  discount_value NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (discount_value >= 0),
  line_total     NUMERIC(12,2) NOT NULL,                            -- qty*(unit_price-discount_value)
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX order_items_order_idx ON order_items(order_id);

-- Būsenų istorija (timeline)
CREATE TABLE order_status_history (
  id         BIGSERIAL PRIMARY KEY,
  order_id   BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  status     TEXT NOT NULL,
  note       TEXT,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX order_status_history_order_idx ON order_status_history(order_id, changed_at DESC);

-- Siuntos / sekimas
CREATE TABLE shipments (
  id              BIGSERIAL PRIMARY KEY,
  order_id        BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  carrier         TEXT,
  tracking_number TEXT UNIQUE,
  shipped_at      TIMESTAMPTZ,
  delivered_at    TIMESTAMPTZ
);

-- ---------------------------------------------------------
-- 3) FUNKCIJOS: efektyvi kaina, sumos, statusų žurnalas
-- ---------------------------------------------------------

-- Grąžina efektyvią kainą (bazė - didžiausia taikytina nuolaida)
CREATE OR REPLACE FUNCTION get_effective_price(p_product_id BIGINT,
                                               p_at TIMESTAMPTZ DEFAULT now())
RETURNS NUMERIC LANGUAGE plpgsql AS $$
DECLARE
  base NUMERIC(12,2);
  disc NUMERIC(12,2) := 0;
  eff  NUMERIC(12,2);
BEGIN
  SELECT base_price
    INTO base
  FROM prices
  WHERE product_id = p_product_id
    AND valid_from <= p_at
    AND (valid_to IS NULL OR p_at < valid_to)
  ORDER BY valid_from DESC
  LIMIT 1;

  IF base IS NULL THEN
    RAISE EXCEPTION 'No base price found for product % at %', p_product_id, p_at;
  END IF;

  -- Didžiausia nuolaida iš aktyvių akcijų
  SELECT MAX(
           CASE pr.type
             WHEN 'PERCENT' THEN ROUND(base * pr.value/100.0, 2)
             WHEN 'FIXED'   THEN pr.value
           END
         )
    INTO disc
  FROM promotions pr
  JOIN promotion_products pp ON pp.promotion_id = pr.id
  WHERE pp.product_id = p_product_id
    AND pr.active = true
    AND pr.starts_at <= p_at
    AND (pr.ends_at IS NULL OR p_at < pr.ends_at);

  IF disc IS NULL THEN disc := 0; END IF;

  eff := GREATEST(0, base - LEAST(disc, base));
  RETURN ROUND(eff, 2);
END $$;

-- Užsakymo sumos perskaičiavimas
CREATE OR REPLACE FUNCTION recalc_order_total(p_order_id BIGINT)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE
  s NUMERIC(12,2);
BEGIN
  SELECT COALESCE(SUM(line_total),0) INTO s
  FROM order_items WHERE order_id = p_order_id;

  UPDATE orders
     SET total_amount = s,
         updated_at   = now()
   WHERE id = p_order_id;
END $$;

-- Automatinis užsakymo numerio priskyrimas ir statuso istorijos įrašas
CREATE OR REPLACE FUNCTION orders_bi_set_number()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.external_number IS NULL THEN
    NEW.external_number := generate_order_number(now());
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;

CREATE OR REPLACE TRIGGER trg_orders_bi
BEFORE INSERT ON orders
FOR EACH ROW EXECUTE FUNCTION orders_bi_set_number();

-- Statuso istorija ir updated_at
CREATE OR REPLACE FUNCTION orders_status_history_audit()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO order_status_history(order_id, status, note)
    VALUES (NEW.id, NEW.status, 'Order created');
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.status IS DISTINCT FROM OLD.status THEN
      INSERT INTO order_status_history(order_id, status, note)
      VALUES (NEW.id, NEW.status, NULL);
    END IF;
    NEW.updated_at := now();
    RETURN NEW;
  END IF;
  RETURN NULL;
END $$;

CREATE OR REPLACE TRIGGER trg_orders_status_audit
AFTER INSERT OR UPDATE ON orders
FOR EACH ROW EXECUTE FUNCTION orders_status_history_audit();

-- Eilučių kainos ir sumos skaičiavimas (jei neprivesta)
CREATE OR REPLACE FUNCTION order_items_bi_calc()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.unit_price IS NULL THEN
    NEW.unit_price := get_effective_price(NEW.product_id, now());
  END IF;
  IF NEW.discount_value IS NULL THEN
    NEW.discount_value := 0;
  END IF;
  NEW.line_total := ROUND(NEW.qty * GREATEST(0, NEW.unit_price - NEW.discount_value), 2);
  RETURN NEW;
END $$;

CREATE OR REPLACE TRIGGER trg_order_items_bi
BEFORE INSERT ON order_items
FOR EACH ROW EXECUTE FUNCTION order_items_bi_calc();

-- Po eilučių INSERT/UPDATE/DELETE – perskaičiuojam užsakymo sumą
CREATE OR REPLACE FUNCTION order_items_au_recalc()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  PERFORM recalc_order_total(CASE WHEN TG_OP = 'DELETE' THEN OLD.order_id ELSE NEW.order_id END);
  RETURN COALESCE(NEW, OLD);
END $$;

CREATE OR REPLACE TRIGGER trg_order_items_aiu
AFTER INSERT OR UPDATE OR DELETE ON order_items
FOR EACH ROW EXECUTE FUNCTION order_items_au_recalc();

-- ---------------------------------------------------------
-- 4) PATOGI PERŽIŪRA: efektyvios kainos „dabar“
-- ---------------------------------------------------------
CREATE OR REPLACE VIEW effective_prices_now AS
SELECT
  p.id                AS product_id,
  p.sku,
  p.name,
  (SELECT base_price
     FROM prices z
     WHERE z.product_id = p.id
       AND z.valid_from <= now()
       AND (z.valid_to IS NULL OR now() < z.valid_to)
     ORDER BY z.valid_from DESC
     LIMIT 1)                          AS base_price,
  get_effective_price(p.id, now())     AS effective_price
FROM products p;

-- ---------------------------------------------------------
-- 5) NAUDINGI INDEKSAI
-- ---------------------------------------------------------
CREATE INDEX orders_client_idx       ON orders(client_id, created_at DESC);
CREATE INDEX orders_status_idx       ON orders(status, created_at DESC);
CREATE INDEX shipments_order_idx     ON shipments(order_id);
CREATE INDEX clients_email_idx       ON clients(email);

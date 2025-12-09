const express = require('express');
const cors = require('cors');
const { Pool } = require('pg');

const app = express();
app.use(cors());
app.use(express.json());

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

app.get('/', (_req, res) => res.send('Prekių valdymo API veikia ✅'));

app.get('/products', async (_req, res) => {
  const { rows } = await pool.query(
    'SELECT id, sku, name FROM products ORDER BY id'
  );
  res.json(rows);
});

app.get('/effective-prices', async (_req, res) => {
  try {
    const { rows } = await pool.query(`
SELECT
  ep.product_id,
  ep.sku,
  ep.name,
  ep.base_price,
  ep.effective_price,
  pr.name AS promo_name,
  pr.type AS promo_type,
  pr.value AS promo_value
FROM effective_prices_now ep
LEFT JOIN promotion_products pp ON pp.product_id = ep.product_id
LEFT JOIN promotions pr ON pr.id = pp.promotion_id
  AND pr.active = true
  AND pr.starts_at <= now()
  AND (pr.ends_at IS NULL OR now() < pr.ends_at)
ORDER BY ep.product_id;
    `);
    res.json(rows);
  } catch (e) {
    console.error('effective-prices error:', e.message);
    res.status(500).json({ error: 'Failed to load effective prices' });
  }
});

// ---- Create order ----
app.post('/orders', async (req, res) => {
  const client = await pool.connect();
  try {
    const { client: clientDto, items } = req.body || {};
    if (!clientDto?.email) {
      return res.status(400).json({ error: 'Missing client.email' });
    }
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'No items' });
    }

    await client.query('BEGIN');

    // upsert client by email
    const { rows: clientRows } = await client.query(
      `INSERT INTO clients (email, name, phone)
       VALUES ($1, NULL, NULL)
       ON CONFLICT (email) DO UPDATE SET email = EXCLUDED.email
       RETURNING id`,
      [clientDto.email]
    );
    const clientId = clientRows[0].id;

    // create order
    const { rows: orderRows } = await client.query(
      `INSERT INTO orders (client_id, status, currency)
       VALUES ($1, 'New', 'EUR')
       RETURNING id, external_number`,
      [clientId]
    );
    const orderId = orderRows[0].id;
    const externalNumber = orderRows[0].external_number;

    // insert order items
    const values = [];
    const placeholders = [];
    items.forEach((it, i) => {
      const idx = i * 3;
      placeholders.push(`($${idx + 1}, $${idx + 2}, $${idx + 3}, NULL, 0)`);
      values.push(orderId, Number(it.product_id), Number(it.qty || 1));
    });

    await client.query(
      `INSERT INTO order_items (order_id, product_id, qty, unit_price, discount_value)
       VALUES ${placeholders.join(',')}`,
      values
    );

    await client.query('COMMIT');
    res.json({ success: true, order_id: orderId, external_number: externalNumber });
  } catch (e) {
    await client.query('ROLLBACK');
    console.error('POST /orders error:', e);
    res.status(500).json({ error: 'Failed to create order' });
  } finally {
    client.release();
  }
});

// ---- Order tracking ----
app.get('/orders/track', async (req, res) => {
  const { number, email } = req.query;
  if (!number || !email) {
    return res.status(400).json({ error: 'number and email are required' });
  }

  const { rows: ord } = await pool.query(
    `SELECT o.id, o.external_number, o.status, o.total_amount, c.email
     FROM orders o
     JOIN clients c ON c.id = o.client_id
     WHERE o.external_number = $1 AND c.email = $2`,
    [number, email]
  );

  if (!ord.length) {
    return res.status(404).json({ error: 'Order not found' });
  }

  const order = ord[0];
  const { rows: timeline } = await pool.query(
    `SELECT status, note, changed_at
     FROM order_status_history
     WHERE order_id = $1
     ORDER BY changed_at ASC`,
    [order.id]
  );

  res.json({
    id: order.id,
    external_number: order.external_number,
    status: order.status,
    total_amount: order.total_amount,
    timeline
  });
});
// ---- Sukurti prekę ir pradinę kainą ----
app.post('/admin/products', async (req, res) => {
  const client = await pool.connect();
  try {
    const { sku, name, description, base_price, valid_from } = req.body || {};

    if (!sku || !name || base_price == null) {
      return res.status(400).json({ error: 'Trūksta sku, name arba base_price' });
    }

    const priceNum = Number(base_price);
    if (!Number.isFinite(priceNum) || priceNum < 0) {
      return res.status(400).json({ error: 'Neteisinga kaina' });
    }

    const fromTs = valid_from ? new Date(valid_from) : new Date();

    await client.query('BEGIN');

    const { rows: prodRows } = await client.query(
      `INSERT INTO products (sku, name, description)
       VALUES ($1, $2, $3)
       RETURNING id`,
      [sku, name, description ?? null]
    );
    const productId = prodRows[0].id;

    await client.query(
      `INSERT INTO prices (product_id, base_price, currency, valid_from, valid_to)
       VALUES ($1, $2, 'EUR', $3, NULL)`,
      [productId, priceNum, fromTs]
    );

    await client.query('COMMIT');
    res.json({ success: true, product_id: productId });
  } catch (e) {
    await client.query('ROLLBACK');
    console.error('POST /admin/products error:', e);
    res.status(500).json({ error: 'Nepavyko sukurti prekės' });
  } finally {
    client.release();
  }
});
// ---- Gauti visas prekes adminui ----
app.get('/admin/products', async (_req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT
        p.id,
        p.sku,
        p.name,
        p.description,
        ep.effective_price
      FROM products p
      LEFT JOIN effective_prices_now ep ON ep.product_id = p.id
      ORDER BY p.id
    `);
    res.json(rows);
  } catch (e) {
    console.error('GET /admin/products error:', e);
    res.status(500).json({ error: 'Nepavyko gauti prekių sąrašo' });
  }
});

// ---- Atnaujinti prekę ir (pasirinktinai) kainą ----
app.put('/admin/products/:id', async (req, res) => {
  const client = await pool.connect();
  try {
    const id = Number(req.params.id);
    const { sku, name, description, base_price } = req.body || {};
    if (!id || !sku || !name) {
      return res.status(400).json({ error: 'Trūksta id, sku arba name' });
    }

    await client.query('BEGIN');

    // atnaujinam produktą
    await client.query(
      `UPDATE products
       SET sku = $1,
           name = $2,
           description = $3,
           updated_at = now()
       WHERE id = $4`,
      [sku, name, description ?? null, id]
    );

    // jei pateikta nauja kaina – pakeičiam paskutinę kainos eilutę
    if (base_price != null && base_price !== '') {
      const priceNum = Number(base_price);
      if (!Number.isFinite(priceNum) || priceNum < 0) {
        throw new Error('Neteisinga kaina');
      }

      // paimam naujausią price eilutę ir ją atnaujinam
      const { rows: priceRows } = await client.query(
        `SELECT id FROM prices
         WHERE product_id = $1
         ORDER BY valid_from DESC
         LIMIT 1`,
        [id]
      );

      if (priceRows.length) {
        await client.query(
          `UPDATE prices
           SET base_price = $1
           WHERE id = $2`,
          [priceNum, priceRows[0].id]
        );
      } else {
        // jei kainos dar nebuvo – sukuriam
        await client.query(
          `INSERT INTO prices (product_id, base_price, currency, valid_from, valid_to)
           VALUES ($1, $2, 'EUR', now(), NULL)`,
          [id, priceNum]
        );
      }
    }

    await client.query('COMMIT');
    res.json({ success: true });
  } catch (e) {
    await client.query('ROLLBACK');
    console.error('PUT /admin/products error:', e);
    res.status(500).json({ error: 'Nepavyko atnaujinti prekės' });
  } finally {
    client.release();
  }
});

// ---- Ištrinti prekę (jei nenaudota užsakymuose) ----
app.delete('/admin/products/:id', async (req, res) => {
  const client = await pool.connect();
  try {
    const id = Number(req.params.id);
    if (!id) return res.status(400).json({ error: 'Neteisingas id' });

    // patikrinam, ar prekė buvo naudota užsakymuose
    const { rows: usedRows } = await client.query(
      `SELECT COUNT(*)::int AS cnt
       FROM order_items
       WHERE product_id = $1`,
      [id]
    );
    if (usedRows[0].cnt > 0) {
      return res.status(400).json({
        error: 'Negalima ištrinti – prekė jau naudota užsakymuose'
      });
    }

    await client.query('BEGIN');

    // pirmiau ištrinam susijusius įrašus
    await client.query(
      `DELETE FROM promotion_products WHERE product_id = $1`,
      [id]
    );
    await client.query(
      `DELETE FROM prices WHERE product_id = $1`,
      [id]
    );

    // galiausiai – pačią prekę
    await client.query(
      `DELETE FROM products WHERE id = $1`,
      [id]
    );

    await client.query('COMMIT');
    res.json({ success: true });
  } catch (e) {
    await client.query('ROLLBACK');
    console.error('DELETE /admin/products error:', e);
    res.status(500).json({ error: 'Nepavyko ištrinti prekės' });
  } finally {
    client.release();
  }
});
// ---- Gauti užsakymų sąrašą adminui ----
app.get('/admin/orders', async (req, res) => {
  try {
    const { status, search } = req.query;

    const where = [];
    const values = [];
    let idx = 1;

    if (status && status !== 'ALL') {
      where.push(`o.status = $${idx++}`);
      values.push(status);
    }

    if (search) {
      where.push(`o.external_number ILIKE $${idx++}`);
      values.push(`%${search}%`);
    }

    let sql = `
      SELECT
        o.id,
        o.external_number,
        o.status,
        o.total_amount,
        o.created_at,
        c.email,
        COALESCE(COUNT(oi.id), 0) AS items_count
      FROM orders o
      LEFT JOIN clients c ON c.id = o.client_id
      LEFT JOIN order_items oi ON oi.order_id = o.id
    `;

    if (where.length) {
      sql += ' WHERE ' + where.join(' AND ');
    }

    sql += `
      GROUP BY o.id, c.email
      ORDER BY o.created_at DESC
      LIMIT 200
    `;

    const { rows } = await pool.query(sql, values);
    res.json(rows);
  } catch (e) {
    console.error('GET /admin/orders error:', e);
    res.status(500).json({ error: 'Nepavyko gauti užsakymų sąrašo' });
  }
});

// ---- Pakeisti užsakymo statusą ----
app.put('/admin/orders/:id/status', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { status } = req.body || {};

    const allowed = [
      'New',
      'PendingPayment',
      'Paid',
      'Picking',
      'Shipped',
      'Delivered',
      'Cancelled'
    ];

    if (!id || !status || !allowed.includes(status)) {
      return res.status(400).json({ error: 'Neteisingas id arba statusas' });
    }

    const { rows } = await pool.query(
      `UPDATE orders
       SET status = $1
       WHERE id = $2
       RETURNING id, external_number, status`,
      [status, id]
    );

    if (!rows.length) {
      return res.status(404).json({ error: 'Užsakymas nerastas' });
    }

    // Trigeriai jau pasirūpina istorija ir updated_at
    res.json({ success: true, order: rows[0] });
  } catch (e) {
    console.error('PUT /admin/orders/:id/status error:', e);
    res.status(500).json({ error: 'Nepavyko pakeisti statuso' });
  }
});

app.listen(3000, () => console.log('API on http://localhost:3000'));


// ---- Gauti akcijų sąrašą adminui ----
app.get('/admin/promotions', async (_req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT
        pr.id,
        pr.name,
        pr.type,
        pr.value,
        pr.starts_at,
        pr.ends_at,
        pr.active,
        COALESCE(array_agg(pp.product_id) FILTER (WHERE pp.product_id IS NOT NULL), '{}') AS product_ids
      FROM promotions pr
      LEFT JOIN promotion_products pp ON pp.promotion_id = pr.id
      GROUP BY pr.id
      ORDER BY pr.starts_at DESC
    `);
    res.json(rows);
  } catch (e) {
    console.error('GET /admin/promotions error:', e);
    res.status(500).json({ error: 'Nepavyko gauti akcijų sąrašo' });
  }
});

// ---- Sukurti akciją ir priskirti ją prekėms ----
app.post('/admin/promotions', async (req, res) => {
  const client = await pool.connect();
  try {
    const {
      name,
      type,          // 'PERCENT' arba 'FIXED'
      value,
      starts_at,
      ends_at,
      product_ids    // [1,2,3]
    } = req.body || {};

    if (!name || !type || value == null) {
      return res.status(400).json({ error: 'Trūksta name, type arba value' });
    }

    const allowedTypes = ['PERCENT', 'FIXED'];
    if (!allowedTypes.includes(type)) {
      return res.status(400).json({ error: 'type turi būti PERCENT arba FIXED' });
    }

    const valNum = Number(value);
    if (!Number.isFinite(valNum) || valNum < 0) {
      return res.status(400).json({ error: 'Neteisinga nuolaidos reikšmė (value)' });
    }

    const startTs = starts_at ? new Date(starts_at) : new Date();
    const endTs = ends_at ? new Date(ends_at) : null;

    await client.query('BEGIN');

    const { rows: promoRows } = await client.query(
      `INSERT INTO promotions (name, type, value, starts_at, ends_at, active)
       VALUES ($1, $2, $3, $4, $5, true)
       RETURNING id`,
      [name, type, valNum, startTs, endTs]
    );

    const promotionId = promoRows[0].id;

    if (Array.isArray(product_ids) && product_ids.length > 0) {
      const values = [];
      const placeholders = [];
      product_ids.forEach((pid, i) => {
        placeholders.push(`($1, $${i + 2})`);
        values.push(Number(pid));
      });
      await client.query(
        `INSERT INTO promotion_products (promotion_id, product_id)
         VALUES ${placeholders.join(',')}`,
        [promotionId, ...values]
      );
    }

    await client.query('COMMIT');
    res.json({ success: true, promotion_id: promotionId });
  } catch (e) {
    await client.query('ROLLBACK');
    console.error('POST /admin/promotions error:', e);
    res.status(500).json({ error: 'Nepavyko sukurti akcijos' });
  } finally {
    client.release();
  }
});


// ---- Ištrinti akciją ----
app.delete('/admin/promotions/:id', async (req, res) => {
  const { id } = req.params;
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // Pirma ištrinam ryšius su prekėmis
    await client.query(
      'DELETE FROM promotion_products WHERE promotion_id = $1',
      [id]
    );

    // Tada pačią akciją
    const { rowCount } = await client.query(
      'DELETE FROM promotions WHERE id = $1',
      [id]
    );

    await client.query('COMMIT');

    if (rowCount === 0) {
      return res.status(404).json({ error: 'Akcija nerasta' });
    }

    res.json({ success: true });
  } catch (e) {
    await client.query('ROLLBACK');
    console.error('DELETE /admin/promotions/:id error:', e);
    res.status(500).json({ error: 'Nepavyko ištrinti akcijos' });
  } finally {
    client.release();
  }
});

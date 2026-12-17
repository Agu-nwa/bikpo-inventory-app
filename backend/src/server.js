import 'dotenv/config';
import express from 'express';
import pg from 'pg';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';

const { DATABASE_URL, JWT_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
const PORT = Number(process.env.PORT || 3000);

if (!DATABASE_URL) throw new Error('DATABASE_URL is required');
if (!JWT_SECRET || JWT_SECRET.length < 32) {
  throw new Error('JWT_SECRET must contain at least 32 characters');
}
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
  throw new Error('PORT must be a valid TCP port');
}

const db = new pg.Pool({
  connectionString: DATABASE_URL,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000
});

const app = express();
app.disable('x-powered-by');
app.use(helmet());
app.use(express.json({ limit: '32kb' }));

const asyncRoute = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);

function authenticate(req, res, next) {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) {
    return res.status(401).json({ error: 'Login required' });
  }
  try {
    req.user = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired session' });
  }
}

function requireAdmin(req, res, next) {
  if (req.user?.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required' });
  }
  next();
}

function validateProduct(req, res, next) {
  const { name, sku, stock, price } = req.body ?? {};
  if (
    typeof name !== 'string' || !name.trim() || name.length > 120 ||
    typeof sku !== 'string' || !sku.trim() || sku.length > 60 ||
    !Number.isInteger(stock) || stock < 0 ||
    typeof price !== 'number' || !Number.isFinite(price) || price < 0
  ) {
    return res.status(400).json({ error: 'Provide a name, SKU, non-negative integer stock, and non-negative price' });
  }
  req.product = { name: name.trim(), sku: sku.trim(), stock, price };
  next();
}

app.get('/api/health', asyncRoute(async (_req, res) => {
  await db.query('SELECT 1');
  res.json({ status: 'ok' });
}));

app.use('/api/auth', rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: 'draft-7', legacyHeaders: false }));

app.post('/api/auth/register', asyncRoute(async (req, res) => {
  const { email, password } = req.body ?? {};
  if (
    typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    typeof password !== 'string' || password.length < 10 || password.length > 72
  ) {
    return res.status(400).json({ error: 'Enter a valid email and a password of 10–72 characters' });
  }
  const hash = await bcrypt.hash(password, 12);
  const result = await db.query(
    'INSERT INTO users (email, password_hash, role) VALUES ($1, $2, $3) RETURNING id, email, role',
    [email.trim().toLowerCase(), hash, 'staff']
  );
  res.status(201).json({ user: result.rows[0] });
}));

app.post('/api/auth/login', asyncRoute(async (req, res) => {
  const { email, password } = req.body ?? {};
  if (typeof email !== 'string' || typeof password !== 'string') {
    return res.status(400).json({ error: 'Email and password are required' });
  }
  const result = await db.query(
    'SELECT id, email, password_hash, role FROM users WHERE email = $1',
    [email.trim().toLowerCase()]
  );
  const user = result.rows[0];
  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }
  const token = jwt.sign(
    { sub: user.id, email: user.email, role: user.role },
    JWT_SECRET,
    { algorithm: 'HS256', expiresIn: '1h' }
  );
  res.json({ token, user: { id: user.id, email: user.email, role: user.role } });
}));

app.get('/api/products', authenticate, asyncRoute(async (req, res) => {
  const search = `%${String(req.query.q || '').slice(0, 100)}%`;
  const result = await db.query(
    `SELECT id, name, sku, stock, price
     FROM products
     WHERE name ILIKE $1 OR sku ILIKE $1
     ORDER BY id DESC`,
    [search]
  );
  res.json({ products: result.rows });
}));

app.post('/api/products', authenticate, requireAdmin, validateProduct, asyncRoute(async (req, res) => {
  const { name, sku, stock, price } = req.product;
  const result = await db.query(
    `INSERT INTO products (name, sku, stock, price)
     VALUES ($1, $2, $3, $4)
     RETURNING id, name, sku, stock, price`,
    [name, sku, stock, price]
  );
  res.status(201).json({ product: result.rows[0] });
}));

app.put('/api/products/:id', authenticate, requireAdmin, validateProduct, asyncRoute(async (req, res) => {
  const { name, sku, stock, price } = req.product;
  const result = await db.query(
    `UPDATE products SET name=$1, sku=$2, stock=$3, price=$4
     WHERE id=$5 RETURNING id, name, sku, stock, price`,
    [name, sku, stock, price, req.params.id]
  );
  if (!result.rowCount) return res.status(404).json({ error: 'Product not found' });
  res.json({ product: result.rows[0] });
}));

app.delete('/api/products/:id', authenticate, requireAdmin, asyncRoute(async (req, res) => {
  const result = await db.query('DELETE FROM products WHERE id=$1', [req.params.id]);
  if (!result.rowCount) return res.status(404).json({ error: 'Product not found' });
  res.json({ message: 'Product deleted' });
}));

app.get('/api/orders', authenticate, asyncRoute(async (req, res) => {
  const result = req.user.role === 'admin'
    ? await db.query('SELECT id, user_id, product_name, quantity, total, created_at FROM orders ORDER BY id DESC')
    : await db.query(
        'SELECT id, user_id, product_name, quantity, total, created_at FROM orders WHERE user_id=$1 ORDER BY id DESC',
        [req.user.sub]
      );
  res.json({ orders: result.rows });
}));

app.post('/api/orders', authenticate, asyncRoute(async (req, res) => {
  const { product_id, quantity } = req.body ?? {};
  if (!Number.isInteger(product_id) || product_id < 1 || !Number.isInteger(quantity) || quantity < 1 || quantity > 10000) {
    return res.status(400).json({ error: 'Provide a valid product_id and quantity' });
  }

  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const productResult = await client.query(
      `UPDATE products SET stock = stock - $1
       WHERE id = $2 AND stock >= $1
       RETURNING name, price`,
      [quantity, product_id]
    );
    const product = productResult.rows[0];
    if (!product) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Product not found or insufficient stock' });
    }

    const orderResult = await client.query(
      `INSERT INTO orders (user_id, product_name, quantity, total)
       VALUES ($1, $2, $3, $4 * $3)
       RETURNING id, user_id, product_name, quantity, total, created_at`,
      [req.user.sub, product.name, quantity, product.price]
    );
    await client.query('COMMIT');
    res.status(201).json({ order: orderResult.rows[0] });
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}));

app.use((err, _req, res, _next) => {
  // Keep detailed errors in the service journal, not in the HTTP response.
  console.error(err.code || err.message);
  if (err.code === '23505') return res.status(409).json({ error: 'That email or SKU already exists' });
  if (err.code === '23503') return res.status(400).json({ error: 'Referenced record does not exist' });
  res.status(500).json({ error: 'Internal server error' });
});

async function start() {
  await db.query('SELECT 1');
  if (ADMIN_EMAIL && ADMIN_PASSWORD) {
    if (ADMIN_PASSWORD.length < 10 || ADMIN_PASSWORD.length > 72) {
      throw new Error('ADMIN_PASSWORD must contain 10–72 characters');
    }
    const hash = await bcrypt.hash(ADMIN_PASSWORD, 12);
    await db.query(
      `INSERT INTO users (email, password_hash, role)
       VALUES ($1, $2, 'admin')
       ON CONFLICT (email) DO NOTHING`,
      [ADMIN_EMAIL.trim().toLowerCase(), hash]
    );
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Bikpo Inventory API listening on port ${PORT}`);
  });

  const shutdown = () => {
    server.close(async () => {
      await db.end();
      process.exit(0);
    });
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

start().catch(async (error) => {
  console.error('API startup failed:', error.message);
  await db.end();
  process.exit(1);
});

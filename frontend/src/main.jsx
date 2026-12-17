import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';

const money = (value) => new Intl.NumberFormat('en-NG', {
  style: 'currency', currency: 'NGN', maximumFractionDigits: 2
}).format(Number(value || 0));

function App() {
  const [token, setToken] = useState(() => localStorage.getItem('bikpo_token') || '');
  const [user, setUser] = useState(() => {
    try { return JSON.parse(localStorage.getItem('bikpo_user') || 'null'); }
    catch { return null; }
  });
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [products, setProducts] = useState([]);
  const [orders, setOrders] = useState([]);
  const [query, setQuery] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(null);
  const [productForm, setProductForm] = useState({ name: '', sku: '', stock: 0, price: 0 });
  const [quantities, setQuantities] = useState({});

  const isAdmin = user?.role === 'admin';
  const filteredProducts = useMemo(() => products, [products]);

  async function api(path, options = {}) {
    const response = await fetch(path, {
      ...options,
      headers: {
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...options.headers
      }
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
    return data;
  }

  async function refresh() {
    const [p, o] = await Promise.all([api(`/api/products?q=${encodeURIComponent(query)}`), api('/api/orders')]);
    setProducts(p.products || []);
    setOrders(o.orders || []);
  }

  useEffect(() => {
    if (!token) return;
    refresh().catch((e) => setError(e.message));
  }, [token]);

  async function authenticate(event) {
    event.preventDefault();
    setBusy(true); setError(''); setNotice('');
    try {
      const path = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const data = await api(path, { method: 'POST', body: JSON.stringify({ email, password }) });
      if (mode === 'register') {
        setNotice('Account created. Sign in with your new staff account.');
        setMode('login');
      } else {
        localStorage.setItem('bikpo_token', data.token);
        localStorage.setItem('bikpo_user', JSON.stringify(data.user));
        setToken(data.token); setUser(data.user);
        setPassword('');
      }
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }

  function logout() {
    localStorage.removeItem('bikpo_token');
    localStorage.removeItem('bikpo_user');
    setToken(''); setUser(null); setProducts([]); setOrders([]);
  }

  async function saveProduct(event) {
    event.preventDefault(); setError(''); setNotice('');
    try {
      const payload = { ...productForm, stock: Number(productForm.stock), price: Number(productForm.price) };
      await api(editing ? `/api/products/${editing}` : '/api/products', {
        method: editing ? 'PUT' : 'POST', body: JSON.stringify(payload)
      });
      setNotice(editing ? 'Product updated.' : 'Product added.');
      setEditing(null);
      setProductForm({ name: '', sku: '', stock: 0, price: 0 });
      await refresh();
    } catch (e) { setError(e.message); }
  }

  function beginEdit(product) {
    setEditing(product.id);
    setProductForm({ name: product.name, sku: product.sku, stock: product.stock, price: Number(product.price) });
  }

  async function deleteProduct(id) {
    if (!window.confirm('Delete this product?')) return;
    setError(''); setNotice('');
    try { await api(`/api/products/${id}`, { method: 'DELETE' }); setNotice('Product deleted.'); await refresh(); }
    catch (e) { setError(e.message); }
  }

  async function placeOrder(product) {
    setError(''); setNotice('');
    try {
      const quantity = Number(quantities[product.id] || 1);
      await api('/api/orders', { method: 'POST', body: JSON.stringify({ product_id: product.id, quantity }) });
      setNotice(`Order placed for ${product.name}.`);
      setQuantities((old) => ({ ...old, [product.id]: 1 }));
      await refresh();
    } catch (e) { setError(e.message); }
  }

  if (!token || !user) {
    return (
      <main className="auth-shell">
        <section className="auth-card">
          <div className="brand-mark">B</div>
          <p className="eyebrow">BIKPO INVENTORY</p>
          <h1>{mode === 'login' ? 'Welcome back' : 'Create staff account'}</h1>
          <p className="muted">{mode === 'login' ? 'Sign in to manage inventory and orders.' : 'Register a staff account for your team.'}</p>
          {error && <div className="alert error">{error}</div>}
          {notice && <div className="alert success">{notice}</div>}
          <form onSubmit={authenticate} className="stack">
            <label>Email address<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" /></label>
            <label>Password<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength="10" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} /></label>
            <button className="primary" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}</button>
          </form>
          <p className="switch">{mode === 'login' ? 'New staff member?' : 'Already registered?'} <button className="link" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError(''); }}>{mode === 'login' ? 'Create account' : 'Sign in'}</button></p>
          <p className="fine-print">Staff registration is open in this training application.</p>
        </section>
      </main>
    );
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand"><span className="brand-mark small">B</span><span>BIKPO</span></div>
        <div className="side-label">WORKSPACE</div>
        <div className="side-item active">▦ <span>Inventory</span></div>
        <div className="side-item">▤ <span>Orders</span></div>
        <div className="sidebar-bottom">
          <div className="avatar">{user.email?.[0]?.toUpperCase() || 'U'}</div>
          <div className="account"><strong>{user.email}</strong><span>{user.role}</span></div>
          <button className="logout" onClick={logout} title="Sign out">↗</button>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div><p className="eyebrow">INVENTORY MANAGEMENT</p><h1>Overview</h1></div>
          <div className="user-chip"><span className="status-dot"></span>{user.role === 'admin' ? 'Administrator' : 'Staff'}</div>
        </header>

        {error && <div className="alert error">{error}<button onClick={() => setError('')}>×</button></div>}
        {notice && <div className="alert success">{notice}<button onClick={() => setNotice('')}>×</button></div>}

        <section className="stats">
          <article className="stat-card"><span className="stat-icon purple">▦</span><div><p>Total products</p><strong>{products.length}</strong></div></article>
          <article className="stat-card"><span className="stat-icon blue">□</span><div><p>Units in stock</p><strong>{products.reduce((sum, p) => sum + Number(p.stock), 0)}</strong></div></article>
          <article className="stat-card"><span className="stat-icon orange">▤</span><div><p>Orders placed</p><strong>{orders.length}</strong></div></article>
        </section>

        {isAdmin && (
          <section className="panel">
            <div className="panel-heading"><div><p className="eyebrow">CATALOGUE</p><h2>{editing ? 'Edit product' : 'Add a product'}</h2></div></div>
            <form className="product-form" onSubmit={saveProduct}>
              <label>Product name<input value={productForm.name} onChange={(e) => setProductForm({ ...productForm, name: e.target.value })} required maxLength="120" /></label>
              <label>SKU<input value={productForm.sku} onChange={(e) => setProductForm({ ...productForm, sku: e.target.value })} required maxLength="60" /></label>
              <label>Stock quantity<input type="number" min="0" step="1" value={productForm.stock} onChange={(e) => setProductForm({ ...productForm, stock: e.target.value })} required /></label>
              <label>Price (₦)<input type="number" min="0" step="0.01" value={productForm.price} onChange={(e) => setProductForm({ ...productForm, price: e.target.value })} required /></label>
              <div className="form-actions"><button className="primary">{editing ? 'Save changes' : 'Add product'}</button>{editing && <button type="button" className="secondary" onClick={() => { setEditing(null); setProductForm({ name: '', sku: '', stock: 0, price: 0 }); }}>Cancel</button>}</div>
            </form>
          </section>
        )}

        <section className="panel">
          <div className="panel-heading inventory-heading">
            <div><p className="eyebrow">PRODUCT CATALOGUE</p><h2>Inventory</h2></div>
            <input className="search" placeholder="Search name or SKU…" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && refresh().catch((x) => setError(x.message))} />
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>PRODUCT</th><th>SKU</th><th>IN STOCK</th><th>PRICE</th><th>ACTION</th></tr></thead>
              <tbody>
                {filteredProducts.map((p) => (
                  <tr key={p.id}>
                    <td><strong>{p.name}</strong></td><td className="sku">{p.sku}</td>
                    <td><span className={`stock ${p.stock < 5 ? 'low' : ''}`}>{p.stock} units</span></td>
                    <td>{money(p.price)}</td>
                    <td>{isAdmin ? <div className="row-actions"><button className="text-action" onClick={() => beginEdit(p)}>Edit</button><button className="text-action danger-text" onClick={() => deleteProduct(p.id)}>Delete</button></div> : <div className="order-action"><input aria-label={`Quantity for ${p.name}`} type="number" min="1" max={p.stock || 1} value={quantities[p.id] || 1} onChange={(e) => setQuantities({ ...quantities, [p.id]: e.target.value })} /><button className="small-primary" disabled={p.stock < 1} onClick={() => placeOrder(p)}>Order</button></div>}</td>
                  </tr>
                ))}
                {!filteredProducts.length && <tr><td colSpan="5" className="empty">No products found.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>

        <section className="panel">
          <div className="panel-heading"><div><p className="eyebrow">ACTIVITY</p><h2>{isAdmin ? 'Recent orders' : 'My orders'}</h2></div></div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>ORDER</th>{isAdmin && <th>USER ID</th>}<th>PRODUCT</th><th>QUANTITY</th><th>TOTAL</th><th>DATE</th></tr></thead>
              <tbody>
                {orders.slice(0, 12).map((o) => <tr key={o.id}><td className="sku">#{o.id}</td>{isAdmin && <td>{o.user_id}</td>}<td><strong>{o.product_name}</strong></td><td>{o.quantity}</td><td>{money(o.total)}</td><td>{new Date(o.created_at).toLocaleString()}</td></tr>)}
                {!orders.length && <tr><td colSpan={isAdmin ? 6 : 5} className="empty">No orders yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
        <footer>BIKPO INVENTORY <span>·</span> Deployment training application</footer>
      </main>
    </div>
  );
}

createRoot(document.getElementById('root')).render(<App />);

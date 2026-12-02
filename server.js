'use strict';
require('dotenv').config();
const express = require('express');
const cookieParser = require('cookie-parser');
const path = require('path');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  throw new Error('JWT_SECRET is required');
}

app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.header('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// تقديم الملفات الثابتة (لو أردت رفع الواجهة على Render أيضاً)
app.use(express.static(path.join(__dirname, 'public')));

const authenticateAdmin = (req, res, next) => {
  const token = req.cookies.admin_token;
  if (token) {
    try {
      const decoded = jwt.verify(token, JWT_SECRET);
      if (decoded.role === 'admin') return next();
    } catch (e) {}
  }
  res.status(401).json({ error: 'Unauthorized' });
};

// ==================== Auth ====================
app.post('/api/auth/register', async (req, res) => {
  const { name, email, password } = req.body;
  if (!name || !email || !password) return res.status(400).json({ error: 'All fields required' });
  try {
    const existing = await db.query('SELECT id FROM users WHERE email = $1', [email]);
    if (existing.rowCount > 0) return res.status(400).json({ error: 'Email already registered' });

    const hashed = await bcrypt.hash(password, 10);
    const result = await db.query('INSERT INTO users (name, email, password) VALUES ($1, $2, $3) RETURNING id', [name, email, hashed]);
    
    const token = jwt.sign({ id: result.rows[0].id, role: 'user', name }, JWT_SECRET, { expiresIn: '7d' });
    res.cookie('user_token', token, { httpOnly: true, maxAge: 7 * 24 * 60 * 60 * 1000 });
    res.json({ success: true, user: { id: result.rows[0].id, name, email } });
  } catch (err) {
    res.status(500).json({ error: 'Registration failed' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  const { email, password } = req.body;
  try {
    const result = await db.query('SELECT * FROM users WHERE email = $1', [email]);
    const user = result.rows[0];
    if (!user || !(await bcrypt.compare(password, user.password))) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }
    const token = jwt.sign({ id: user.id, role: 'user', name: user.name }, JWT_SECRET, { expiresIn: '7d' });
    res.cookie('user_token', token, { httpOnly: true, maxAge: 7 * 24 * 60 * 60 * 1000 });
    res.json({ success: true, user: { id: user.id, name: user.name, email: user.email } });
  } catch (err) {
    res.status(500).json({ error: 'Login failed' });
  }
});

// ==================== Admin ====================
app.post('/api/admin/login', async (req, res) => {
  const { username, password } = req.body;
  try {
    const result = await db.query('SELECT * FROM admin_users WHERE username = $1', [username]);
    const admin = result.rows[0];
    if (admin && await bcrypt.compare(password, admin.password)) {
      const token = jwt.sign({ id: admin.id, role: 'admin', username }, JWT_SECRET, { expiresIn: '1d' });
      res.cookie('admin_token', token, { httpOnly: true, maxAge: 24 * 60 * 60 * 1000 });
      return res.json({ success: true });
    }
  } catch (e) {}
  res.status(401).json({ error: 'Invalid credentials' });
});

app.post('/api/admin/logout', (req, res) => {
  res.clearCookie('admin_token');
  res.json({ success: true });
});

app.get('/api/admin/stats', authenticateAdmin, async (req, res) => {
  try {
    const users = await db.query('SELECT COUNT(*) FROM users');
    const botUsers = await db.query('SELECT COUNT(*) FROM bot_users');
    const views = await db.query('SELECT SUM(count) FROM views');
    res.json({
      userCount: parseInt(users.rows[0].count),
      botUsers: parseInt(botUsers.rows[0].count),
      totalViews: parseInt(views.rows[0].sum || 0)
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/top-views', authenticateAdmin, async (req, res) => {
  try {
    const top = await db.query('SELECT * FROM views ORDER BY count DESC LIMIT 20');
    res.json(top.rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/admin/settings', authenticateAdmin, async (req, res) => {
  const settings = await db.query('SELECT * FROM settings');
  res.json(settings.rows);
});

app.post('/api/admin/settings', authenticateAdmin, async (req, res) => {
  const updates = req.body;
  for (const [key, value] of Object.entries(updates)) {
    await db.query('INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = $2', [key, value]);
  }
  res.json({ success: true });
});

app.get('/health', (req, res) => res.json({ ok: true }));

app.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
});
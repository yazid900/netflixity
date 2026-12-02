'use strict';
require('dotenv').config();
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');

// في Render، سيتم قراءة رابط قاعدة البيانات من DATABASE_URL تلقائياً
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL ? { rejectUnauthorized: false } : false
});

async function initDB() {
  try {
    const client = await pool.connect();
    try {
      await client.query(`
        CREATE TABLE IF NOT EXISTS admin_users (
          id SERIAL PRIMARY KEY,
          username TEXT UNIQUE NOT NULL,
          password TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS users (
          id SERIAL PRIMARY KEY,
          name TEXT NOT NULL,
          email TEXT UNIQUE NOT NULL,
          password TEXT NOT NULL,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS settings (
          key TEXT PRIMARY KEY,
          value TEXT
        );
        CREATE TABLE IF NOT EXISTS bot_users (
          telegram_id BIGINT PRIMARY KEY,
          username TEXT,
          first_name TEXT,
          last_name TEXT,
          language_code TEXT,
          first_seen TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          last_seen TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS watchlist (
          telegram_id BIGINT,
          imdb_id TEXT,
          title TEXT,
          poster TEXT,
          type TEXT,
          added_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (telegram_id, imdb_id)
        );
        CREATE TABLE IF NOT EXISTS views (
          imdb_id TEXT PRIMARY KEY,
          title TEXT,
          type TEXT,
          count INTEGER DEFAULT 1,
          last_watched TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
      `);

      // إنشاء أدمن افتراضي
      const adminUsername = process.env.ADMIN_USERNAME || 'admin';
      const adminExists = await client.query('SELECT id FROM admin_users WHERE username = $1', [adminUsername]);
      if (adminExists.rowCount === 0) {
        const adminPassword = process.env.ADMIN_PASSWORD;
        if (!adminPassword) {
          throw new Error('ADMIN_PASSWORD is required to create the initial admin account');
        }
        const hashed = bcrypt.hashSync(adminPassword, 10);
        await client.query('INSERT INTO admin_users (username, password) VALUES ($1, $2)', [adminUsername, hashed]);
        console.log(`[db] ✔ initial admin created (${adminUsername})`);
      }

      // إعدادات افتراضية
      const defaultSettings = {
        TMDB_API_KEY: process.env.TMDB_API_KEY || '',
        VAPLAYER_BASE: process.env.VAPLAYER_BASE || 'https://vaplayer.ru/embed',
        VIDAPI_BASE: process.env.VIDAPI_BASE || 'https://vidapi.ru/embed',
        VIDSRC_BASE: process.env.VIDSRC_BASE || 'https://vidsrc.sh',
        OMNISAVE_BASE: process.env.OMNISAVE_BASE || 'https://videodownloader.site',
      };
      for (const [key, value] of Object.entries(defaultSettings)) {
        await client.query('INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING', [key, value]);
      }
    } finally {
      client.release();
    }
  } catch (err) {
    console.error('[db] Init error:', err.message);
  }
}

initDB();
module.exports = pool;
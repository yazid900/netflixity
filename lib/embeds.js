'use strict';

const DEFAULT_BASES = {
  vaplayer: process.env.VAPLAYER_BASE || 'https://vaplayer.ru/embed',
  vidapi:   process.env.VIDAPI_BASE   || 'https://vidapi.ru/embed',
  vidsrc:   process.env.VIDSRC_BASE   || 'https://vidsrc.sh',
};

const PROVIDERS = Object.keys(DEFAULT_BASES);

function getBases(db) {
  const bases = { ...DEFAULT_BASES };
  if (!db) return bases;
  try {
    const rows = db.prepare('SELECT key, value FROM settings').all();
    const map = Object.fromEntries(rows.map(r => [r.key, r.value]));
    if (map.VAPLAYER_BASE) bases.vaplayer = map.VAPLAYER_BASE;
    if (map.VIDAPI_BASE)   bases.vidapi   = map.VIDAPI_BASE;
    if (map.VIDSRC_BASE)   bases.vidsrc   = map.VIDSRC_BASE;
  } catch { /* table missing or locked — use defaults */ }
  return bases;
}

function buildEmbed(provider, type, imdbId, season = 1, episode = 1, db = null) {
  const bases = getBases(db);
  const base = (bases[provider] || bases.vaplayer).replace(/\/+$/, '');
  return type === 'movie'
    ? `${base}/movie/${imdbId}`
    : `${base}/tv/${imdbId}/${season}/${episode}`;
}

function buildDownloadUrl(type, imdbId, season = 1, episode = 1) {
  const base = (process.env.OMNISAVE_BASE || 'https://videodownloader.site').replace(/\/+$/, '');
  if (!base) return null;
  return type === 'movie'
    ? `${base}/movie/${imdbId}`
    : `${base}/tv/${imdbId}/${season}/${episode}`;
}

module.exports = { PROVIDERS, DEFAULT_BASES, getBases, buildEmbed, buildDownloadUrl };
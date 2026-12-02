'use strict';
require('dotenv').config();

const { Telegraf, Markup, session } = require('telegraf');
const db = require('./db');

const BOT_TOKEN = process.env.BOT_TOKEN;
const WEBAPP_BASE = (process.env.WEBAPP_BASE || '').trim();
const CINEMETA = 'https://v3-cinemeta.strem.io';

if (!BOT_TOKEN) {
  console.error('❌ BOT_TOKEN is required');
  process.exit(1);
}

const bot = new Telegraf(BOT_TOKEN);
bot.use(session());

/* ================= Helpers ================= */
async function getSetting(key, def = '') {
  try {
    const res = await db.query('SELECT value FROM settings WHERE key = $1', [key]);
    return res.rows[0]?.value ?? def;
  } catch { return def; }
}

async function fetchJson(url, timeoutMs = 8000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { signal: ctrl.signal });
    clearTimeout(timer);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } finally {
    clearTimeout(timer);
  }
}

async function searchAll(query) {
  const enc = encodeURIComponent(query);
  const tmdbKey = await getSetting('TMDB_API_KEY', '');
  
  const cinemetaPromise = Promise.all([
    fetchJson(`${CINEMETA}/catalog/movie/top/search=${enc}.json`).catch(() => ({ metas: [] })),
    fetchJson(`${CINEMETA}/catalog/series/top/search=${enc}.json`).catch(() => ({ metas: [] })),
  ]).then(([m, s]) => [
    ...(m.metas || []).map(x => ({ ...x, type: 'movie' })),
    ...(s.metas || []).map(x => ({ ...x, type: 'series' })),
  ]);

  let tmdbResults = [];
  if (tmdbKey) {
    try {
      const r = await fetchJson(`https://api.themoviedb.org/3/search/multi?api_key=${tmdbKey}&query=${enc}&language=ar`);
      tmdbResults = (r.results || []).filter(x => x.media_type === 'movie' || x.media_type === 'tv').map(x => ({
        tmdb_id: x.id,
        name: x.title || x.name,
        poster: x.poster_path ? `https://image.tmdb.org/t/p/w500${x.poster_path}` : null,
        year: (x.release_date || x.first_air_date || '').split('-')[0],
        type: x.media_type === 'movie' ? 'movie' : 'series',
        description: x.overview,
        rating: x.vote_average
      }));
    } catch (e) {}
  }

  const cinemetaResults = await cinemetaPromise;
  const allResults = [...tmdbResults, ...cinemetaResults].filter(x => (x.imdb_id || x.id || x.tmdb_id));

  const unique = [];
  const seen = new Set();
  allResults.forEach(item => {
    if (!seen.has(item.name)) {
      seen.add(item.name);
      unique.push(item);
    }
  });
  return unique;
}

function webappUrl({ type, id, title, season = 1, episode = 1, provider = 'vaplayer' }) {
  if (!WEBAPP_BASE) return null;
  const p = new URLSearchParams({ type, id, title: title || '', server: provider });
  if (type === 'series') { p.set('s', String(season)); p.set('e', String(episode)); }
  return `${WEBAPP_BASE}?${p.toString()}`;
}

function buildEmbed(provider, type, imdbId, season = 1, episode = 1) {
  const bases = {
    vaplayer: process.env.VAPLAYER_BASE || 'https://vaplayer.ru/embed',
    vidapi:   process.env.VIDAPI_BASE   || 'https://vidapi.ru/embed',
    vidsrc:   process.env.VIDSRC_BASE   || 'https://vidsrc.sh',
  };
  const base = (bases[provider] || bases.vaplayer).replace(/\/+$/, '');
  return type === 'movie' ? `${base}/movie/${imdbId}` : `${base}/tv/${imdbId}/${season}/${episode}`;
}

function buildDownloadUrl(type, imdbId, season = 1, episode = 1) {
  const base = (process.env.OMNISAVE_BASE || 'https://videodownloader.site').replace(/\/+$/, '');
  return type === 'movie' ? `${base}/movie/${imdbId}` : `${base}/tv/${imdbId}/${season}/${episode}`;
}

async function trackUser(ctx) {
  const u = ctx.from;
  if (!u) return;
  try {
    await db.query(`
      INSERT INTO bot_users (telegram_id, username, first_name, last_name, language_code, last_seen)
      VALUES ($1, $2, $3, $4, $5, CURRENT_TIMESTAMP)
      ON CONFLICT(telegram_id) DO UPDATE SET
        username=EXCLUDED.username, first_name=EXCLUDED.first_name,
        last_name=EXCLUDED.last_name, last_seen=CURRENT_TIMESTAMP
    `, [u.id, u.username || null, u.first_name || null, u.last_name || null, u.language_code || null]);
  } catch (e) { console.error('trackUser:', e.message); }
}

/* ================= Keyboards ================= */
function movieKeyboard(item, imdbId, selectedProvider = 'vaplayer') {
  const rows = [];
  const watchUrl = webappUrl({ type: 'movie', id: imdbId, title: item.name, provider: selectedProvider });
  
  // زر فتح الموقع مباشرة (URL عادي)
  if (watchUrl) rows.push([Markup.button.url('▶️ شاهد الآن في الموقع', watchUrl)]);

  const browserUrl = buildEmbed(selectedProvider, 'movie', imdbId, 1, 1);
  const dlUrl = buildDownloadUrl('movie', imdbId);
  const row2 = [Markup.button.url('🌐 المشغل المباشر', browserUrl)];
  if (dlUrl) row2.push(Markup.button.url('⬇️ تحميل', dlUrl));
  rows.push(row2);

  rows.push([Markup.button.callback('➕ أضف إلى المفضلة', `add_wl:${imdbId}`)]);

  rows.push([
    Markup.button.callback((selectedProvider === 'vaplayer' ? '✅ ' : '◻️ ') + 'vaplayer', `srv:${imdbId}:vaplayer`),
    Markup.button.callback((selectedProvider === 'vidapi' ? '✅ ' : '◻️ ') + 'vidapi', `srv:${imdbId}:vidapi`),
    Markup.button.callback((selectedProvider === 'vidsrc' ? '✅ ' : '◻️ ') + 'vidsrc', `srv:${imdbId}:vidsrc`)
  ]);
  rows.push([Markup.button.callback('🔙 رجوع للنتائج', 'back_results')]);
  return { inline_keyboard: rows };
}

function episodeKeyboard(item, imdbId, season, episode, selectedProvider = 'vaplayer') {
  const rows = [];
  const watchUrl = webappUrl({ type: 'series', id: imdbId, title: item.name, season, episode, provider: selectedProvider });
  if (watchUrl) rows.push([Markup.button.url('▶️ شاهد الآن في الموقع', watchUrl)]);

  const browserUrl = buildEmbed(selectedProvider, 'series', imdbId, season, episode);
  const dlUrl = buildDownloadUrl('series', imdbId, season, episode);
  const row2 = [Markup.button.url('🌐 المشغل المباشر', browserUrl)];
  if (dlUrl) row2.push(Markup.button.url('⬇️ تحميل', dlUrl));
  rows.push(row2);

  rows.push([
    Markup.button.callback((selectedProvider === 'vaplayer' ? '✅ ' : '◻️ ') + 'vaplayer', `srv:${imdbId}:vaplayer:${season}:${episode}`),
    Markup.button.callback((selectedProvider === 'vidapi' ? '✅ ' : '◻️ ') + 'vidapi', `srv:${imdbId}:vidapi:${season}:${episode}`),
    Markup.button.callback((selectedProvider === 'vidsrc' ? '✅ ' : '◻️ ') + 'vidsrc', `srv:${imdbId}:vidsrc:${season}:${episode}`)
  ]);
  rows.push([Markup.button.callback('🔙 الحلقات', `season:${season}`)]);
  return { inline_keyboard: rows };
}

function resultsKeyboard(results) {
  return {
    inline_keyboard: results.map((r, i) => [
      Markup.button.callback(`${r.type === 'series' ? '📺' : '🎬'} ${r.name}${r.year ? ` (${r.year})` : ''}`.slice(0, 60), `pick:${i}`)
    ])
  };
}

function seasonsKeyboard(videos) {
  const seasons = {};
  videos.forEach(v => { if (v.season > 0) seasons[v.season] = (seasons[v.season] || 0) + 1; });
  const rows = Object.keys(seasons).map(Number).sort((a, b) => a - b).map(s => [
    Markup.button.callback(`الموسم ${s}  •  ${seasons[s]} حلقة`, `season:${s}`)
  ]);
  rows.push([Markup.button.callback('🔙 رجوع للنتائج', 'back_results')]);
  return { inline_keyboard: rows };
}

function episodesKeyboard(videos, season) {
  const eps = videos.filter(v => v.season === season).sort((a, b) => a.episode - b.episode);
  const rows = eps.slice(0, 40).map(v => [
    Markup.button.callback(`الحلقة ${v.episode}${v.name ? ` — ${v.name.slice(0, 35)}` : ''}`, `ep:${season}:${v.episode}`)
  ]);
  rows.push([Markup.button.callback('🔙 المواسم', 'back_seasons')]);
  return { inline_keyboard: rows };
}

/* ================= Bot Flow ================= */
bot.use(async (ctx, next) => { await trackUser(ctx); return next(); });

bot.start((ctx) => {
  ctx.session = {};
  ctx.reply('🎬 *CineMax Bot*\n\nابحث عن أي فيلم أو مسلسل، وسأجلبه لك مباشرة.\n\nأرسل اسم الفيلم الآن 👇', { parse_mode: 'Markdown' });
});

bot.command('mylist', async (ctx) => {
  try {
    const res = await db.query('SELECT * FROM watchlist WHERE telegram_id = $1 ORDER BY added_at DESC', [ctx.from.id]);
    if (!res.rows.length) return ctx.reply('📭 قائمتك فارغة حالياً. ابحث عن فيلم وأضفه!');
    
    const buttons = res.rows.map(item => [Markup.button.callback(`🎬 ${item.title}`, `open_wl:${item.imdb_id}`)]);
    ctx.reply('🍿 *قائمة مشاهدتك:*', { parse_mode: 'Markdown', reply_markup: { inline_keyboard: buttons } });
  } catch (e) { ctx.reply('حدث خطأ.'); }
});

bot.on('text', async (ctx) => {
  const q = (ctx.message.text || '').trim();
  if (!q || q.startsWith('/')) return;
  if (q.length < 2) return ctx.reply('⚠️ اكتب حرفين على الأقل.');

  const loading = await ctx.reply('🔎 جاري البحث...');
  try {
    const results = await searchAll(q);
    if (!results.length) return ctx.telegram.editMessageText(ctx.chat.id, loading.message_id, undefined, `❌ لا توجد نتائج لـ "${q}"`);

    ctx.session = ctx.session || {};
    ctx.session.results = results.slice(0, 10);
    ctx.session.query = q;

    ctx.telegram.editMessageText(ctx.chat.id, loading.message_id, undefined, `🔍 نتائج البحث عن *"${q}"*\nاختر ما تريد:`, { parse_mode: 'Markdown', reply_markup: resultsKeyboard(ctx.session.results) });
  } catch (e) {
    ctx.telegram.editMessageText(ctx.chat.id, loading.message_id, undefined, '⚠️ حدث خطأ أثناء البحث.');
  }
});

bot.action(/^pick:(\d+)$/, async (ctx) => {
  ctx.answerCbQuery().catch(() => {});
  const idx = parseInt(ctx.match[1], 10);
  const item = ctx.session?.results?.[idx];
  if (!item) return ctx.editMessageText('انتهت الصلاحية، ابحث من جديد.');

  let imdbId = item.imdb_id || item.id;
  const type = item.type === 'series' ? 'series' : 'movie';

  if (!imdbId || !String(imdbId).startsWith('tt')) {
    if (item.tmdb_id) {
      const loadingMsg = await ctx.reply('⏳ جاري تجهيز الفيلم...');
      try {
        const tmdbKey = await getSetting('TMDB_API_KEY');
        const tmdbType = type === 'series' ? 'tv' : 'movie';
        const ext = await fetchJson(`https://api.themoviedb.org/3/${tmdbType}/${item.tmdb_id}/external_ids?api_key=${tmdbKey}`);
        if (ext.imdb_id) {
          imdbId = ext.imdb_id;
          item.imdb_id = imdbId;
        } else {
          await ctx.telegram.deleteMessage(ctx.chat.id, loadingMsg.message_id);
          return ctx.editMessageText('❌ لا يوجد معرّف IMDb لهذا الفيلم.');
        }
        await ctx.telegram.deleteMessage(ctx.chat.id, loadingMsg.message_id);
      } catch (e) {
        await ctx.telegram.deleteMessage(ctx.chat.id, loadingMsg.message_id);
        return ctx.editMessageText('❌ فشل جلب بيانات الفيلم.');
      }
    } else {
      return ctx.editMessageText('❌ لا يوجد معرّف IMDb صالح.');
    }
  }

  try {
    await db.query(`
      INSERT INTO views (imdb_id, title, type, count) VALUES ($1, $2, $3, 1) 
      ON CONFLICT(imdb_id) DO UPDATE SET count = views.count + 1, last_watched = CURRENT_TIMESTAMP
    `, [imdbId, item.name, item.type]);
  } catch (e) {}

  ctx.session.currentItem = item;
  ctx.session.imdbId = imdbId;

  if (item.type === 'movie') {
    const caption = `🎬 *${item.name}*${item.year ? ` (${item.year})` : ''}\n\n⭐ IMDb: ${item.imdbRating || item.rating || 'N/A'}\n🎭 ${(item.genres || []).join(' · ') || '—'}\n\n${(item.description || '').slice(0, 300)}...`;
    try { await ctx.deleteMessage(); } catch {}
    if (item.poster) {
      try { await ctx.replyWithPhoto(item.poster, { caption, parse_mode: 'Markdown', reply_markup: movieKeyboard(item, imdbId) }); } 
      catch (e) { await ctx.reply(caption, { parse_mode: 'Markdown', reply_markup: movieKeyboard(item, imdbId) }); }
    } else {
      await ctx.reply(caption, { parse_mode: 'Markdown', reply_markup: movieKeyboard(item, imdbId) });
    }
  } else {
    try {
      const meta = await fetchJson(`${CINEMETA}/meta/series/${imdbId}.json`);
      const videos = meta?.meta?.videos || [];
      if (!videos.length) return ctx.editMessageText('❌ لا توجد حلقات متاحة.');
      ctx.session.videos = videos;
      ctx.editMessageText(`📺 *${item.name}*\n\nاختر الموسم:`, { parse_mode: 'Markdown', reply_markup: seasonsKeyboard(videos) });
    } catch (e) {
      ctx.editMessageText('⚠️ فشل جلب الحلقات.');
    }
  }
});

bot.action(/^season:(\d+)$/, async (ctx) => {
  ctx.answerCbQuery().catch(() => {});
  const season = parseInt(ctx.match[1], 10);
  const videos = ctx.session?.videos || [];
  if (!videos.some(v => v.season === season)) return ctx.editMessageText('❌ لا توجد حلقات في هذا الموسم.');
  ctx.editMessageText(`📺 *${ctx.session.currentItem.name}* — الموسم ${season}\nاختر الحلقة:`, { parse_mode: 'Markdown', reply_markup: episodesKeyboard(videos, season) });
});

bot.action(/^ep:(\d+):(\d+)$/, async (ctx) => {
  ctx.answerCbQuery().catch(() => {});
  const season = parseInt(ctx.match[1], 10), episode = parseInt(ctx.match[2], 10);
  const item = ctx.session?.currentItem, imdbId = ctx.session?.imdbId;
  if (!item || !imdbId) return ctx.editMessageText('انتهت الصلاحية.');
  ctx.editMessageText(`▶️ *${item.name}* — S${season}E${episode}\n\nاختر طريقة المشاهدة:`, { parse_mode: 'Markdown', reply_markup: episodeKeyboard(item, imdbId, season, episode) });
});

bot.action(/^srv:([^:]+):(\w+)(?::(\d+):(\d+))?$/, async (ctx) => {
  ctx.answerCbQuery().catch(() => {});
  const imdbId = ctx.match[1], provider = ctx.match[2];
  const season = ctx.match[3] ? parseInt(ctx.match[3], 10) : null;
  const episode = ctx.match[4] ? parseInt(ctx.match[4], 10) : null;
  const item = ctx.session?.currentItem;
  if (!item) return;
  const kb = (season !== null) ? episodeKeyboard(item, imdbId, season, episode, provider) : movieKeyboard(item, imdbId, provider);
  try { await ctx.editMessageReplyMarkup(kb); } catch (e) {}
});

bot.action(/^add_wl:([^:]+)$/, async (ctx) => {
  ctx.answerCbQuery().catch(() => {});
  const imdbId = ctx.match[1], item = ctx.session?.currentItem;
  if (!item) return;
  try {
    await db.query(`INSERT INTO watchlist (telegram_id, imdb_id, title, poster, type) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`, [ctx.from.id, imdbId, item.name, item.poster, item.type]);
    ctx.answerCbQuery('✅ تمت الإضافة إلى قائمتك!');
  } catch (e) { ctx.answerCbQuery('❌ حدث خطأ.'); }
});

bot.action(/^open_wl:([^:]+)$/, async (ctx) => {
  ctx.answerCbQuery().catch(() => {});
  const imdbId = ctx.match[1];
  try {
    const res = await db.query('SELECT * FROM watchlist WHERE imdb_id = $1', [imdbId]);
    const item = res.rows[0];
    if (!item) return;
    
    ctx.session.currentItem = { name: item.title, poster: item.poster, type: item.type };
    ctx.session.imdbId = imdbId;
    
    if (item.type === 'movie') {
      const caption = `🎬 *${item.title}*\n\nتم فتحه من قائمتك.`;
      ctx.editMessageText(caption, { parse_mode: 'Markdown', reply_markup: movieKeyboard(ctx.session.currentItem, imdbId) });
    } else {
      const meta = await fetchJson(`${CINEMETA}/meta/series/${imdbId}.json`);
      const videos = meta?.meta?.videos || [];
      ctx.session.videos = videos;
      ctx.editMessageText(`📺 *${item.title}*\n\nاختر الموسم:`, { parse_mode: 'Markdown', reply_markup: seasonsKeyboard(videos) });
    }
  } catch (e) {}
});

bot.action('back_results', async (ctx) => {
  ctx.answerCbQuery().catch(() => {});
  const results = ctx.session?.results || [];
  if (!results.length) return ctx.editMessageText('انتهت الصلاحية.');
  ctx.editMessageText(`🔍 نتائج البحث عن *"${ctx.session.query}"*:`, { parse_mode: 'Markdown', reply_markup: resultsKeyboard(results) });
});

bot.action('back_seasons', async (ctx) => {
  ctx.answerCbQuery().catch(() => {});
  const videos = ctx.session?.videos || [], item = ctx.session?.currentItem;
  if (!item || !videos.length) return;
  ctx.editMessageText(`📺 *${item.name}*\n\nاختر الموسم:`, { parse_mode: 'Markdown', reply_markup: seasonsKeyboard(videos) });
});

bot.catch((err, ctx) => { console.error('Bot error:', err); });
bot.launch().then(() => console.log('🤖 Bot started'));

process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));
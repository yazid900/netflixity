# 🎬 CineMax — Streaming + Telegram Bot

منصة بث أفلام/مسلسلات مع بوت تلجرام لمشاهدة المحتوى داخل تلجرام مباشرة عبر Mini App.

## ✨ المزايا

- 🔍 بحث فوري عبر Cinemeta (IMDb metadata)
- 🎬 مشغّل داخل تلجرام (Mini App)
- 🌐 فتح في المتصفح كخطة بديلة
- 📺 دعم كامل للمسلسلات (مواسم/حلقات)
- 🔄 3 سيرفرات قابلة للتبديل
- ⬇️ زر تحميل (OmniSave redirect)
- 🎛️ لوحة أدمن للتحكم بالمحتوى والإعدادات
- 📊 إحصائيات مستخدمي البوت

## 📋 المتطلبات

- **Node.js 22+** (لأن `node:sqlite` stable من 22.5+)
- **دومين مع HTTPS** (إجباري لتلجرام Mini App)
- **بوت من @BotFather**

## 🚀 التثبيت

```bash
# 1. استنسخ المشروع
git clone <your-repo> cinemax && cd cinemax

# 2. ثبّت الاعتماديات
npm install

# 3. انسخ ملف البيئة وعدّله
cp .env.example .env
nano .env   # ← املأ القيم المطلوبة، واستخدم أسراراً قوية وفريدة

# 4. شغّل السيرفر
npm start

# 5. في طرفية أخرى، شغّل البوت
npm run bot
```

## ⚙️ إعداد @BotFather (إجباري للمشاهدة داخل تلجرام)

1. افتح [@BotFather](https://t.me/BotFather) → `/newbot` → انسخ الـ token إلى `.env`
2. `/mybots` → اختر بوتك → **Bot Settings**
3. **Menu Button** → **Configure menu button** → أضف:
   - URL: `https://yourdomain.com/watch.html`
   - Text: `🎬 CineMax`
4. **Domain** (لو متاح): أضف `yourdomain.com`

> ⚠️ بدون هذه الخطوة، زر "▶️ شاهد داخل تلجرام" سيرمي خطأ `BUTTON_TYPE_INVALID`. لكن زر "🌐 فتح في المتصفح" يعمل دائماً.

## 🐳 النشر في الإنتاج (PM2 + Nginx)

```bash
npm install -g pm2
pm2 start ecosystem.config.js
pm2 save
pm2 startup
```

### مثال Nginx (reverse proxy + HTTPS)

```nginx
server {
    listen 443 ssl http2;
    server_name yourdomain.com;

    ssl_certificate     /etc/letsencrypt/live/yourdomain.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/yourdomain.com/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
    }
}
```

## 🔐 إعداد لوحة الأدمن

- URL: `https://yourdomain.com/admin/login.html`
- عيّن `ADMIN_USERNAME` و`ADMIN_PASSWORD` في `.env` قبل أول تشغيل؛ لا توجد كلمة مرور افتراضية.
- عيّن `JWT_SECRET` إلى قيمة عشوائية قوية وفريدة قبل تشغيل السيرفر.

## 📂 هيكل المشروع

```
cinemax/
├── db.js              ← قاعدة بيانات SQLite + إعدادات
├── server.js          ← Express API + static
├── bot.js             ← Telegram bot
├── lib/
│   ├── embeds.js      ← بناء روابط المشغّلات
│   └── logger.js      ← نظام تسجيل
├── public/
│   ├── watch.html     ← Mini App المشغّل
│   ├── index.html     ← واجهتك الحالية
│   ├── app.js         ← فرونتك الحالي
│   └── admin/         ← لوحة الأدمن
└── cinemax.db         ← قاعدة البيانات (تُنشأ تلقائياً)
```

## 🐛 استكشاف الأخطاء

| المشكلة | الحل |
|---|---|
| `BUTTON_TYPE_INVALID` | لم تضبط Menu Button في BotFather |
| الفيديو لا يشتغل في WebView | استخدم "فتح في المتصفح" |
| `SQLITE_BUSY` | WAL mode مفعّل — تحقق من الصلاحيات على ملف .db |
| البوت يرسل poster فقط بلا نص | Cinemeta قد يرجع URL مكسور — تحقق من اتصالك |
| `Cannot find module 'node:sqlite'` | رقّي Node.js إلى 22+ |

## 📝 ملاحظات أمنية

- لا ترفع `.env` أو قاعدة البيانات أو أي أسرار إلى GitHub.
- استخدم قيماً قوية وفريدة لـ `JWT_SECRET` و`ADMIN_PASSWORD`، ولا تشارك `BOT_TOKEN`.

## 📄 الترخيص

MIT
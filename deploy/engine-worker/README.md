# عاملُ البناء في الخلفيّة — PalNovaa Engine

عمليّةٌ دائمة على `data.palnovaa.com` تبني مشاريع المحرّك بدل Vercel:

- **بلا حدّ 300 ثانية**، والبناء **يكمل لو أغلق المستخدم صفحته** ويجد نتيجته عند عودته («اكتمل بناؤك أثناء غيابك»).
- طابورٌ عادل: حدٌّ لكلّ مستخدم (مجّانيّ 1، Pro 3)، وترتيبٌ ظاهر للمنتظرين.
- **رجوعٌ تلقائيّ:** إن توقّف العامل (نبضه أقدم من 30 ثانية) يبني المحرّك مباشرةً على Vercel كما كان — لا يتوقّف شيءٌ أبداً.

```
الواجهة ─POST /api/engine/jobs─▶ Vercel ─(مهمّة)─▶ engine_jobs (قاعدة المحرّك)
   ▲                                                   │
   └──── GET /jobs/:id/stream (أحداثٌ قابلةٌ للاستئناف) ◀─┤
                                                       ▼
                         data.palnovaa.com: palnovaa-engine-worker ─▶ مزوّد الذكاء
```

## التثبيت (مرّةً واحدة، كـ root على الخادم)

```bash
# 1) سحب الكود الجديد وتشغيل السكربت (يُنشئ ملفّ البيئة أوّل مرّة ثمّ يتوقّف)
cd /opt/palnovaa && sudo -u palnovaa git pull
sudo bash /opt/palnovaa/deploy/engine-worker/install.sh

# 2) املأ القيم (نفس قيم Vercel): DATABASE_URL ومفاتيح الموديل
sudo nano /etc/palnovaa/engine-worker.env

# 3) أعد تشغيل السكربت — يفحص الاتّصال بالقاعدة ثمّ يشغّل الخدمة
sudo bash /opt/palnovaa/deploy/engine-worker/install.sh
```

> **مهمّ:** `DATABASE_URL` هنا هي **قاعدة المحرّك نفسها التي يستعملها Vercel** — لا `palnovaa_geo` المحلّيّة.
> العامل يقرأ ملفّ البيئة هذا فقط (`ENGINE_WORKER_ENV`)، فلا يختلط بإعدادات خدمات البيانات على الخادم.

## التشغيل اليوميّ

| الأمر | ما يفعله |
|---|---|
| `journalctl -u palnovaa-engine-worker -f` | متابعةٌ حيّة (claim / done / failed) |
| `systemctl status palnovaa-engine-worker` | الحالة |
| `systemctl restart palnovaa-engine-worker` | إعادة تشغيل (ينتظر البناءات الجارية حتى 4 دقائق) |
| `sudo bash /opt/palnovaa/deploy/engine-worker/install.sh` | **تحديث** بعد أيّ تعديل في الكود (pull + اعتماديّات + إعادة تشغيل) |

لوحة الحالة للأدمن على الموقع: `GET /api/engine/queue`.

## الموارد
- `ENGINE_WORKER_CONCURRENCY=6` بناءاتٍ متزامنة (البناء انتظارٌ للمزوّد: شبكةٌ لا معالج — بضعة ميغابايت لكلّ بناء).
- الخدمة مسقوفة: `MemoryMax=900M` و`CPUQuota=120%` لحماية Postgres وValhalla على الخادم نفسه.
- لرفع السعة: زِد `ENGINE_WORKER_CONCURRENCY` وأضِف مفاتيح للتدوير (`PALNOVAA_GEMINI_KEYS`) — الحدُّ الحقيقيّ هو حصّة مزوّد الذكاء، لا الخادم.

## الإيقاف المؤقّت
`systemctl stop palnovaa-engine-worker` — خلال 30 ثانية يعود المحرّك تلقائيّاً للبناء المباشر على Vercel.

---

# PalNovaa Functions — كودُ خادمٍ معزولٌ لكلّ تطبيق

خدمةٌ ثانية على الخادم نفسه (`palnovaa-fn-runtime`، المنفذ 127.0.0.1:8091). كلُّ تطبيقٍ يبنيه المحرّك
يمكن أن يحوي ملفّات `server/<name>.js`؛ يستدعيها التطبيق بـ `PN.fn("<name>", body)` على
`https://<slug>.palnovaa.com/__pn/fn/<name>` ← الـWorker ← `https://data.palnovaa.com/fn/<slug>/<name>`.

**العزل:** كلُّ استدعاءٍ يعمل في محرّك JavaScript منفصل (QuickJS مُجمَّعاً إلى WebAssembly — بلا تجميعٍ أصليّ، يعمل على ARM64):
لا Node ولا require ولا ملفّات ولا شبكة إلا `pn.fetch` المحميّ من SSRF؛ ذاكرة 32MB، معالجة 1.5ث، مهلة 15ث؛
سياقٌ جديد لكلّ طلب. البيانات عبر `pn.data` تمرّ **باسم المستخدم نفسه** — لا رفعَ صلاحيّات.

**التفعيل:** يثبّته `install.sh` مع العامل تلقائيّاً. يبقى سطرا Caddy (يطبعهما السكربت إن لم يجدهما):
```
handle /fn/* { reverse_proxy 127.0.0.1:8091 }
handle /fn-preview { reverse_proxy 127.0.0.1:8091 }
```
ثمّ أعِد نشر `cloudflare-subdomain/worker.js` (فيه تمريرُ `/__pn/fn/*` وحجبُ `/server/*`).

تحقّق: `curl https://data.palnovaa.com/fn/health` ← `{"ok":true,...}`

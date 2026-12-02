/* ═══════════════════════════════════════════════════════════════════════════
   المشاريعُ المحلّيّة — نسخٌ من تطبيقات المحرّك محفوظةٌ على جهاز المستخدم
   ─────────────────────────────────────────────────────────────────────────────
   المكان: Documents\PalNovaa Engine\Projects\<id>\
       index.html     — التطبيقُ كما بناه المحرّك
       project.json   — العنوان، المعرّفُ على palnovaa.com، تاريخُ الحفظ، وحالةُ الجاهزيّة دون اتّصال
   المجلّدُ مرئيٌّ ومفهوم للمستخدم عن قصد: يستطيع نسخه أو مشاركته أو فتحه بمتصفّح.
   ═══════════════════════════════════════════════════════════════════════════ */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ID_RE = /^[a-z0-9][a-z0-9-]{2,63}$/;
const MAX_HTML = 15 * 1024 * 1024;

class ProjectStore {
    constructor(root) { this.root = root; fs.mkdirSync(root, { recursive: true }); }

    dirOf(id) {
        if (!ID_RE.test(String(id || ''))) throw new Error('معرّفُ مشروعٍ غير صالح');
        const d = path.join(this.root, id);
        if (path.dirname(d) !== this.root) throw new Error('مسارٌ غير صالح');
        return d;
    }

    readMeta(id) {
        try { return JSON.parse(fs.readFileSync(path.join(this.dirOf(id), 'project.json'), 'utf8')); } catch { return null; }
    }

    list() {
        let names = [];
        try { names = fs.readdirSync(this.root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name); } catch { /* */ }
        return names.filter((n) => ID_RE.test(n)).map((id) => {
            const m = this.readMeta(id);
            const f = path.join(this.root, id, 'index.html');
            if (!m || !fs.existsSync(f)) return null;
            return { ...m, id, bytes: fs.statSync(f).size };
        }).filter(Boolean).sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
    }

    /* حفظٌ أو تحديث: المشروعُ نفسُه على palnovaa.com (slug) يُحدِّث نسختَه بدل أن يتكرّر */
    save({ slug, title, html }) {
        const h = String(html || '');
        if (!/<html[\s>]/i.test(h)) throw new Error('لا يوجد تطبيقٌ لحفظه بعد');
        if (Buffer.byteLength(h) > MAX_HTML) throw new Error('التطبيقُ أكبر من الحدّ (15MB)');
        const clean = String(slug || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40);
        const existing = clean ? this.list().find((p) => p.slug === clean) : null;
        const id = existing?.id || (clean && ID_RE.test(clean) ? clean : 'app-' + crypto.randomBytes(5).toString('hex'));
        const d = this.dirOf(id);
        fs.mkdirSync(d, { recursive: true });
        fs.writeFileSync(path.join(d, 'index.html'), h, 'utf8');
        const prev = this.readMeta(id) || {};
        const meta = {
            id, slug: clean || null,
            title: String(title || prev.title || 'تطبيق PalNovaa').slice(0, 160),
            savedAt: Date.now(), createdAt: prev.createdAt || Date.now(),
            offline: prev.offline && prev.offline.htmlHash === hash(h) ? prev.offline : null,   // تغيّرُ التطبيق يُبطل الجاهزيّة السابقة
        };
        fs.writeFileSync(path.join(d, 'project.json'), JSON.stringify(meta, null, 2));
        return { ...meta, bytes: Buffer.byteLength(h), updated: !!existing };
    }

    setOffline(id, info) {
        const m = this.readMeta(id); if (!m) throw new Error('المشروع غير موجود');
        const h = fs.readFileSync(path.join(this.dirOf(id), 'index.html'), 'utf8');
        m.offline = { ...info, htmlHash: hash(h), at: Date.now() };
        fs.writeFileSync(path.join(this.dirOf(id), 'project.json'), JSON.stringify(m, null, 2));
        return m;
    }

    remove(id) {
        const d = this.dirOf(id);
        if (!fs.existsSync(d)) return false;
        fs.rmSync(d, { recursive: true, force: true });
        return true;
    }

    /* ملفٌّ داخل مشروع — لبروتوكول pne-app://. يمنع الخروج من مجلّد المشروع */
    resolveFile(id, rel) {
        const d = this.dirOf(id);
        const p = path.normalize(path.join(d, decodeURIComponent(rel || 'index.html')));
        if (!p.startsWith(d + path.sep) && p !== d) return null;
        return fs.existsSync(p) && fs.statSync(p).isFile() ? p : null;
    }
}
const hash = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 16);

module.exports = { ProjectStore };

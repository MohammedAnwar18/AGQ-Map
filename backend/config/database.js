const { Pool } = require('pg');
require('dotenv').config();

/* ============================================================================
   بِركةُ اتّصالات Postgres
   ----------------------------------------------------------------------------
   الملفُّ نفسُه يخدم بيئتين مختلفتين تماماً، فالإعدادُ يتبع البيئة:

   • Vercel (عديمُ الحالة): كلُّ دفعةِ طلباتٍ متزامنةٍ تُشغّل نسخةً جديدة، ولكلّ
     نسخةٍ بِركتُها. فالعددُ الكلّيُّ = سقفُ البِركة × عددُ النسخ، وهو ما يصطدم
     بـmax_connections عند الازدحام. سقفٌ صغيرٌ ومهلةُ خمولٍ قصيرةٌ هنا ضرورة.
   • خادمُ البيانات (عمليّةٌ واحدةٌ طويلةُ العمر): العكس — بِركةٌ أوسعُ وأطولُ
     عمراً أفضل، ولا نريدها أن تُفرَّغ مع كلّ فترةِ هدوء.

   والعلاجُ الجذريُّ لمشكلة الاتّصالات ليس هنا بل في سلسلة الاتّصال: مُجمِّعُ
   Supabase (Supavisor، منفذ 6543، وضعيّةُ المعاملة) يُلملِم مئاتِ الاتّصالات
   على حفنةٍ حقيقيّة. هذا الملفُّ يكشف إن كان مستعمَلاً (انظر poolInfo).
   ============================================================================ */

const dbUrl = process.env.DATABASE_URL || '';
const isServerless = !!(process.env.VERCEL || process.env.VERCEL_ENV);

/* وصفٌ آمنٌ للوجهة — بلا كلمة المرور أبداً */
function describe(u) {
    try {
        const x = new URL(u);
        const port = x.port || '5432';
        return {
            host: x.hostname,
            port,
            database: (x.pathname || '').replace(/^\//, '') || null,
            // Supavisor يعمل على pooler.supabase.com، ووضعيّةُ المعاملة على 6543
            pooled: /pooler\.supabase\.com$/i.test(x.hostname) || port === '6543',
        };
    } catch {
        return { host: null, port: null, database: null, pooled: false };
    }
}

const target = describe(dbUrl);

console.log('🔌 Initializing database connection...');
console.log('NODE_ENV:', process.env.NODE_ENV);
if (!dbUrl) {
    console.error('❌ DATABASE_URL is missing in environment variables!');
} else {
    console.log(`DATABASE_URL: ${dbUrl.replace(/:([^:@]+)@/, ':****@')}`);
    if (isServerless && !target.pooled) {
        console.warn('⚠️  اتّصالٌ مباشرٌ بالقاعدة من بيئةٍ عديمة الحالة.'
            + ' استعمل مُجمِّعَ Supabase (منفذ 6543) وإلّا تراكمت الاتّصالاتُ عند الازدحام.');
    }
}

const pool = new Pool({
    connectionString: dbUrl,
    ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false,

    /* سقفُ الاتّصالات. على Vercel: صغيرٌ لأنّه يُضرَب في عدد النسخ.
       ولا ينزل عن 2 بحالٍ — فالعاملُ (migrate.js) يحتاج اتّصالاً ثانياً
       ليقرأ علمَ الإلغاء من خارج معاملته. */
    max: parseInt(process.env.PG_POOL_MAX, 10) || (isServerless ? 3 : 10),

    /* خمولٌ قصيرٌ على Vercel: النسخةُ تتجمّد بعد الطلب، فلا معنى لإبقاء
       اتّصالاتٍ محجوزةً في القاعدة لا أحدَ يستعملها. */
    idleTimeoutMillis: isServerless ? 10000 : 30000,

    /* نفشل بسرعةٍ ورسالةٍ مفهومةٍ بدل التعلّق حتّى تنتهي مهلةُ الدالّة */
    connectionTimeoutMillis: 8000,

    /* تسمح للدالّة عديمة الحالة أن تتجمّد نظيفةً بلا اتّصالاتٍ معلّقة.
       على الخادم الطويل العمر: لا — نريد البِركةَ قائمة. */
    allowExitOnIdle: isServerless,
    keepAlive: !isServerless,
});

pool.on('connect', () => {
    if (!isServerless) console.log('✅ Connected to PostgreSQL database');
});

/* كان هنا process.exit(-1).
   قطعُ اتّصالٍ خاملٍ حدثٌ عاديٌّ تماماً — خصوصاً خلف مُجمِّعٍ يُنظّف الاتّصاتِ
   الراكدة، أو بعد إعادة تشغيل القاعدة. وكان ذلك يُسقِط العمليّةَ كلَّها:
   على خادم البيانات يقتل palnovaa-api ومعه كلُّ طلبٍ جارٍ (ثمّ يُعيده systemd)،
   وعلى Vercel يُفشِل الاستدعاء. البِركةُ تتعافى وحدَها باتّصالٍ جديد،
   فالصوابُ أن نُسجّل ونمضي. */
pool.on('error', (err) => {
    console.error('⚠️  خطأٌ في اتّصالٍ خاملٍ بالبِركة (أُهمل، والبِركةُ تتعافى):', err.message);
});

/* تشخيصٌ بلا أسرار — تستعمله مساراتُ الأدمن للتحقّق من أثر التحويل للمُجمِّع */
pool.poolInfo = () => ({
    host: target.host,
    port: target.port,
    database: target.database,
    pooled: target.pooled,
    mode: isServerless ? 'serverless' : 'long-running',
    max: pool.options.max,
    total: pool.totalCount,
    idle: pool.idleCount,
    waiting: pool.waitingCount,
});

module.exports = pool;

#!/usr/bin/env bash
# PalNovaa Engine worker — تثبيت/تحديث على data.palnovaa.com
# الاستعمال (كـ root):  bash /opt/palnovaa/deploy/engine-worker/install.sh
set -euo pipefail
APP=/opt/palnovaa
ENVF=/etc/palnovaa/engine-worker.env
UNIT=/etc/systemd/system/palnovaa-engine-worker.service
SRC="$APP/deploy/engine-worker"

[ "$(id -u)" = 0 ] || { echo "شغّله كـ root (sudo)."; exit 1; }
command -v node >/dev/null || { echo "Node.js غير مثبّت."; exit 1; }
NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]')
[ "$NODE_MAJOR" -ge 18 ] || { echo "يلزم Node 18+ (الموجود $(node -v))."; exit 1; }

echo "① تحديث الكود…"
sudo -u palnovaa git -C "$APP" pull --ff-only

echo "② اعتماديّات الخادم (backend)…"
sudo -u palnovaa bash -c "cd $APP/backend && npm ci --omit=dev --no-audit --no-fund"

echo "③ ملفّ البيئة…"
mkdir -p /etc/palnovaa
if [ ! -f "$ENVF" ]; then
  cp "$SRC/engine-worker.env.example" "$ENVF"
  chown root:palnovaa "$ENVF"; chmod 640 "$ENVF"
  echo
  echo "⚠  أُنشئ $ENVF — املأ DATABASE_URL ومفاتيح الموديل (نفس قيم Vercel) ثمّ أعد تشغيل هذا السكربت."
  exit 0
fi
grep -qE '^DATABASE_URL=.+' "$ENVF" || { echo "⚠  DATABASE_URL فارغ في $ENVF"; exit 1; }

echo "④ فحص الاتّصال بقاعدة المحرّك…"
sudo -u palnovaa bash -c "cd $APP/backend && node -e \"
require('dotenv').config({ path: '$ENVF' });
const p=require('./config/database');
p.query('SELECT 1').then(()=>{console.log('   ✓ قاعدة المحرّك متّصلة');process.exit(0)}).catch(e=>{console.error('   ✗',e.message);process.exit(1)});\""

echo "⑤ خدمة systemd…"
install -m 644 "$SRC/palnovaa-engine-worker.service" "$UNIT"
systemctl daemon-reload
systemctl enable palnovaa-engine-worker >/dev/null
systemctl restart palnovaa-engine-worker
sleep 4
systemctl --no-pager --lines=0 status palnovaa-engine-worker | head -5
echo
journalctl -u palnovaa-engine-worker -n 8 --no-pager
echo
echo "✓ تمّ. تحقّق من الموقع: البناءات الجديدة تمرّ عبر العامل (يظهر في السجلّ: claim/done)."
echo "  متابعة حيّة:  journalctl -u palnovaa-engine-worker -f"

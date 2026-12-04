#!/usr/bin/env bash
# بوّابة الدومينات — تثبيت/تحديث على data.palnovaa.com
# الاستعمال (كـ root):  bash /opt/palnovaa/deploy/domain-gateway/install.sh
# آمنٌ للتكرار: لا يضيف كتل Caddy مرّتين، ويأخذ نسخةً احتياطيّة ويتراجع إن فشل التحقّق.
set -euo pipefail
APP=/opt/palnovaa
SRC="$APP/deploy/domain-gateway"
UNIT=/etc/systemd/system/palnovaa-domain-gw.service
CADDY=/etc/caddy/Caddyfile

[ "$(id -u)" = 0 ] || { echo "شغّله كـ root (sudo)."; exit 1; }
[ -f /etc/palnovaa/engine-worker.env ] || { echo "يلزم /etc/palnovaa/engine-worker.env (من تثبيت عامل البناء)."; exit 1; }

echo "① خدمة البوّابة…"
install -m 644 "$SRC/palnovaa-domain-gw.service" "$UNIT"
systemctl daemon-reload
systemctl enable palnovaa-domain-gw >/dev/null
systemctl restart palnovaa-domain-gw
sleep 1
curl -fsS http://127.0.0.1:8092/__health >/dev/null && echo "   ✓ البوّابة تعمل على 127.0.0.1:8092" || { echo "   ✗ البوّابة لا تستجيب — journalctl -u palnovaa-domain-gw"; exit 1; }

echo "② Caddy: شهاداتٌ عند الطلب + موقعٌ جامعٌ للدومينات الخاصّة…"
# caddy validate يعمل كـroot فينجح، لكنّ الخدمة تعمل كمستخدم caddy ولا تستطيع إنشاء
# ملفّ السجلّ ⇒ يفشل reload. ننشئه مسبقاً بالمالك الصحيح.
mkdir -p /var/log/caddy
touch /var/log/caddy/domains.log
chown caddy:caddy /var/log/caddy/domains.log 2>/dev/null || true
if grep -q "127.0.0.1:8092/ask" "$CADDY"; then
  echo "   ✓ الإعداد موجودٌ مسبقاً"
else
  BAK="$CADDY.bak-$(date +%Y%m%d-%H%M%S)"
  cp -p "$CADDY" "$BAK"
  TMP=$(mktemp)
  {
    # الكتلة العامّة يجب أن تكون أوّل ما في الملفّ
    if head -n 5 "$CADDY" | grep -q '^{'; then
      echo "⚠  الملفّ يبدأ بكتلةٍ عامّة — أضِف on_demand_tls يدويّاً." >&2; rm -f "$TMP"; exit 1
    fi
    cat <<'EOF'
{
	# بوّابة الدومينات: لا شهادةَ إلّا لدومينٍ مُتحقَّقٍ منه في جدول engine_domains
	on_demand_tls {
		ask http://127.0.0.1:8092/ask
	}
}

EOF
    cat "$CADDY"
    cat <<'EOF'

# ── دومينات تطبيقات المحرّك الخاصّة (أيُّ مضيفٍ غير ما سبق) ──
https:// {
	tls {
		on_demand
	}
	reverse_proxy 127.0.0.1:8092
	log {
		output file /var/log/caddy/domains.log {
			roll_size 10mb
			roll_keep 3
		}
	}
}
http:// {
	redir https://{host}{uri} 308
}
EOF
  } > "$TMP"
  if caddy validate --config "$TMP" --adapter caddyfile >/dev/null 2>&1; then
    install -m 644 "$TMP" "$CADDY"; rm -f "$TMP"
    systemctl reload caddy
    echo "   ✓ أُضيف الإعداد (نسخةٌ احتياطيّة: $BAK)"
  else
    echo "   ✗ فشل التحقّق — لم يُغيَّر شيء. التفاصيل:"; caddy validate --config "$TMP" --adapter caddyfile || true; rm -f "$TMP"; exit 1
  fi
fi

echo "③ فحص: data.palnovaa.com ما زال يعمل…"
curl -fsS -o /dev/null https://data.palnovaa.com/fn/health && echo "   ✓ data.palnovaa.com سليم" || echo "   ✗ تحقّق من Caddy: journalctl -u caddy -n 50"
echo "✓ تمّ."

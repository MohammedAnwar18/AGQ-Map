#!/usr/bin/env bash
# عاملُ الراستر — تثبيت/تحديث على data.palnovaa.com
# الاستعمال (كـ root):  bash /opt/palnovaa/deploy/raster-worker/install.sh
# آمنٌ للتكرار: لا يضيف كتلة Caddy مرّتين، ويأخذ نسخةً احتياطيّة ويتراجع إن فشل التحقّق.
set -euo pipefail
APP=/opt/palnovaa
SRC="$APP/deploy/raster-worker"
UNIT=/etc/systemd/system/palnovaa-raster.service
CADDY=/etc/caddy/Caddyfile

[ "$(id -u)" = 0 ] || { echo "شغّله كـ root (sudo)."; exit 1; }
[ -f /etc/palnovaa/engine-worker.env ] || { echo "يلزم /etc/palnovaa/engine-worker.env (من تثبيت عامل البناء)."; exit 1; }

echo "① GDAL…"
if ! command -v gdal2tiles >/dev/null || ! command -v gdalwarp >/dev/null; then
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq gdal-bin python3-gdal >/dev/null
fi
gdalinfo --version

echo "② الخدمة…"
install -m 644 "$SRC/palnovaa-raster.service" "$UNIT"
systemctl daemon-reload
systemctl enable palnovaa-raster >/dev/null
systemctl restart palnovaa-raster
sleep 2
systemctl is-active --quiet palnovaa-raster && echo "   ✓ palnovaa-raster يعمل" || { echo "   ✗ journalctl -u palnovaa-raster"; exit 1; }

echo "③ Caddy: خدمة /rasters/* من القرص…"
if grep -q "palnovaa-rasters" "$CADDY"; then
  echo "   ✓ الإعداد موجودٌ مسبقاً"
else
  BAK="$CADDY.bak-$(date +%Y%m%d-%H%M%S)"
  cp -p "$CADDY" "$BAK"
  TMP=$(mktemp)
  # يُدرَج قبل أوّل «handle /fn/*» داخل كتلة data.palnovaa.com
  awk '
    !done && /handle \/fn\/\*/ {
      print "    # صور الراستر المعالَجة (palnovaa-raster): COG + بلاطات — طلبات نطاق + CORS للمتصفّح"
      print "    handle_path /rasters/* {"
      print "        root * /var/lib/palnovaa-rasters"
      print "        header Access-Control-Allow-Origin *"
      print "        header Access-Control-Allow-Methods \"GET, HEAD, OPTIONS\""
      print "        header Access-Control-Allow-Headers \"Range, If-None-Match\""
      print "        header Access-Control-Expose-Headers \"Content-Range, Accept-Ranges, Content-Length, ETag\""
      print "        @opt method OPTIONS"
      print "        respond @opt 204"
      print "        @meta path */meta.json"
      print "        header Cache-Control \"public, max-age=31536000, immutable\""
      print "        header @meta Cache-Control \"no-cache\""
      print "        file_server"
      print "    }"
      done = 1
    }
    { print }
  ' "$CADDY" > "$TMP"
  grep -q "palnovaa-rasters" "$TMP" || { echo "   ✗ لم أجد handle /fn/* — أضِف الكتلة يدويّاً."; rm -f "$TMP"; exit 1; }
  if caddy validate --config "$TMP" --adapter caddyfile >/dev/null 2>&1; then
    install -m 644 "$TMP" "$CADDY"; rm -f "$TMP"
    systemctl reload caddy
    echo "   ✓ أُضيف (نسخةٌ احتياطيّة: $BAK)"
  else
    echo "   ✗ فشل التحقّق — لم يُغيَّر شيء:"; caddy validate --config "$TMP" --adapter caddyfile || true; rm -f "$TMP"; exit 1
  fi
fi

echo "④ فحص: data.palnovaa.com ما زال يعمل…"
curl -fsS -o /dev/null https://data.palnovaa.com/fn/health && echo "   ✓ سليم" || echo "   ✗ journalctl -u caddy -n 50"
echo "✓ تمّ."

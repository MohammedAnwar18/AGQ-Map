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
if ! command -v gdal2tiles >/dev/null || ! command -v tippecanoe >/dev/null || ! command -v unzip >/dev/null; then
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq gdal-bin python3-gdal tippecanoe unzip >/dev/null
fi
gdalinfo --version; tippecanoe --version 2>&1 | head -1

echo "② الخدمة…"
install -m 644 "$SRC/palnovaa-raster.service" "$UNIT"
systemctl daemon-reload
systemctl enable palnovaa-raster >/dev/null
systemctl restart palnovaa-raster
sleep 2
systemctl is-active --quiet palnovaa-raster && echo "   ✓ palnovaa-raster يعمل" || { echo "   ✗ journalctl -u palnovaa-raster"; exit 1; }

echo "③ Caddy: خدمة /rasters/* و /vectors/* من القرص…"
# كتلةٌ لكلّ مجلّد؛ تُدرَج قبل أوّل «handle /fn/*» داخل كتلة data.palnovaa.com
add_block() {   # $1=المسار العامّ  $2=المجلّد  $3=نوع البلاطات
  local route="$1" dir="$2" tileext="$3"
  if grep -q "$dir" "$CADDY"; then echo "   ✓ /$route موجود"; return 0; fi
  local BAK="$CADDY.bak-$(date +%Y%m%d-%H%M%S)-$route"
  cp -p "$CADDY" "$BAK"
  local TMP; TMP=$(mktemp)
  awk -v route="$route" -v dir="$dir" -v tileext="$tileext" '
    !done && /handle \/fn\/\*/ {
      print "    # " route " المعالَجة (palnovaa-raster): طلبات نطاق + CORS للمتصفّح"
      print "    handle_path /" route "/* {"
      print "        root * " dir
      print "        header Access-Control-Allow-Origin *"
      print "        header Access-Control-Allow-Methods \"GET, HEAD, OPTIONS\""
      print "        header Access-Control-Allow-Headers \"Range, If-None-Match\""
      print "        header Access-Control-Expose-Headers \"Content-Range, Accept-Ranges, Content-Length, ETag\""
      print "        @opt method OPTIONS"
      print "        respond @opt 204"
      print "        @meta path */meta.json"
      print "        header Cache-Control \"public, max-age=31536000, immutable\""
      print "        header @meta Cache-Control \"no-cache\""
      if (tileext == "pbf") { print "        @pbf path *.pbf"; print "        header @pbf Content-Type application/x-protobuf" }
      print "        file_server"
      print "    }"
      done = 1
    }
    { print }
  ' "$CADDY" > "$TMP"
  grep -q "$dir" "$TMP" || { echo "   ✗ لم أجد handle /fn/* — أضِف /$route يدويّاً."; rm -f "$TMP"; return 1; }
  if caddy validate --config "$TMP" --adapter caddyfile >/dev/null 2>&1; then
    install -m 644 "$TMP" "$CADDY"; rm -f "$TMP"; systemctl reload caddy
    echo "   ✓ أُضيف /$route (نسخةٌ احتياطيّة: $BAK)"
  else
    echo "   ✗ فشل التحقّق — لم يُغيَّر شيء:"; caddy validate --config "$TMP" --adapter caddyfile || true; rm -f "$TMP"; return 1
  fi
}
add_block rasters /var/lib/palnovaa-rasters webp
add_block vectors /var/lib/palnovaa-vectors pbf

echo "③ب Data API (خادم الخرائط /api/v)…"
systemctl restart palnovaa-api && sleep 2 && curl -fsS -o /dev/null http://127.0.0.1:8080/health && echo "   ✓ palnovaa-api" || echo "   ✗ journalctl -u palnovaa-api"

echo "④ فحص: data.palnovaa.com ما زال يعمل…"
curl -fsS -o /dev/null https://data.palnovaa.com/fn/health && echo "   ✓ سليم" || echo "   ✗ journalctl -u caddy -n 50"
echo "✓ تمّ."

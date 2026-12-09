#!/bin/bash
# تثبيت/تحديث «عين المحرّك» على خادم البيانات: bash /opt/palnovaa/backend/eye/install.sh
set -e
S="$(dirname "$(readlink -f "$0")")/server.js"
H=/opt/palnovaa-eye
id palnovaa-eye &>/dev/null || useradd --system --no-create-home --shell /usr/sbin/nologin palnovaa-eye
mkdir -p $H; cd $H; [ -f package.json ] || echo '{"private":true}' > package.json
[ -d node_modules/playwright-core ] || npm i playwright-core --no-audit --no-fund
export PLAYWRIGHT_BROWSERS_PATH=$H/browsers
ls browsers/chromium_headless_shell-* &>/dev/null || npx playwright-core install --with-deps chromium-headless-shell
cp "$S" $H/server.js
# صندوقُ Chromium الأمنيّ يحتاج userns الذي تقيّده Ubuntu — نأذن لهذا الملفّ التنفيذيّ وحده
if [ -d /etc/apparmor.d ]; then
cat > /etc/apparmor.d/palnovaa-eye <<A
abi <abi/4.0>,
include <tunables/global>
profile palnovaa-eye $H/browsers/chromium_headless_shell-*/*/chrome-headless-shell flags=(unconfined) {
  userns,
}
A
apparmor_parser -r /etc/apparmor.d/palnovaa-eye
fi
cat > /etc/systemd/system/palnovaa-eye.service <<U
[Unit]
Description=PalNovaa engine eye (headless preview)
After=network-online.target
[Service]
User=palnovaa-eye
Environment=EYE_HOME=$H PLAYWRIGHT_BROWSERS_PATH=$H/browsers HOME=/tmp NODE_ENV=production
ExecStart=/usr/bin/env node $H/server.js
RuntimeDirectory=palnovaa-eye
Restart=always
RestartSec=5
MemoryMax=1100M
CPUQuota=120%
TasksMax=300
OOMScoreAdjust=700
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
InaccessiblePaths=-/etc/palnovaa -/opt/palnovaa -/var/lib/postgresql -/run/postgresql
# لا شبكةَ داخليّة: فقط الإنترنت العامّ ومحلِّلُ الأسماء
IPAddressDeny=localhost link-local 10.0.0.0/8 172.16.0.0/12 192.168.0.0/16 100.64.0.0/10 fc00::/7
IPAddressAllow=127.0.0.53
[Install]
WantedBy=multi-user.target
U
systemctl daemon-reload; systemctl enable -q palnovaa-eye; systemctl restart palnovaa-eye; sleep 2; systemctl is-active palnovaa-eye

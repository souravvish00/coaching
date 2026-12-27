#!/bin/sh
cd "$(dirname "$0")" || exit 1
c="docker compose -f docker-compose.local.yml"
echo "Starting. The first run downloads software and can take several minutes..."
$c up -d --build || { echo "Is Docker running?"; exit 1; }
i=0
until $c exec -T app cat /data/ADMIN-LOGIN.txt > ADMIN-LOGIN.txt 2>/dev/null; do
  i=$((i+1)); [ $i -ge 100 ] && { echo "Start failed. Run: $c logs app"; exit 1; }
  sleep 3
done
$c cp app:/data/credentials.csv credentials.csv >/dev/null
chmod 600 ADMIN-LOGIN.txt credentials.csv
cat ADMIN-LOGIN.txt
echo "Open http://localhost:3000"

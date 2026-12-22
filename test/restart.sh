#!/bin/bash
# Reinicia el servidor de juego de forma segura
export PATH="$HOME/.nvm/versions/node/v20.20.2/bin:$PATH"
cd "$(dirname "$0")/.."
for pid in $(pgrep -x node); do
  if tr '\0' ' ' < /proc/$pid/cmdline 2>/dev/null | grep -q "server/server.js"; then
    kill "$pid" 2>/dev/null
  fi
done
sleep 1
nohup env NODE_ENV=test node server/server.js > /tmp/pjv-server.log 2>&1 &
disown
sleep 1
curl -s -o /dev/null -w "restart http: %{http_code}\n" http://localhost:3000/

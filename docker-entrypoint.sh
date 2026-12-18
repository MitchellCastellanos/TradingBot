#!/bin/sh
# Arranca como root solo para dejar /data (volumen montado) escribible por el usuario "app"; el servidor corre como "app".
set -e
mkdir -p /data
chown app:app /data
exec runuser -u app -- "$@"

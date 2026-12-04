#!/usr/bin/env bash
set -euo pipefail
umask 077
export RESTIC_CACHE_DIR=/var/cache/sinstock-restic
root=/var/backups/sinstock
test -d "$root"
# systemd serializes timer executions; flock also protects manual invocations.
exec 9>"$root/.lock"
flock -n 9 || exit 1
run="$root/$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -m 700 "$run"
node /opt/sinstock/current/backend/scripts/mysql-backup.cjs backup "$run"
# Encryption and authentication use root-owned EnvironmentFile, never CLI secrets.
restic backup "$run" --tag sinstock --host sinstock-vm
restic forget --tag sinstock --host sinstock-vm --group-by host,tags --keep-daily 7 --keep-weekly 4 --prune
restic check
# Cleanup only this fixed backup root, after off-VM copy and verification succeed.
find "$root" -mindepth 1 -maxdepth 1 -type d -mtime +2 -exec rm -rf -- {} +

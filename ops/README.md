# KO demo recovery

The timer runs at 04:10 UTC. The systemd service runs the script as root.
Install ko-demo-backup under /usr/local/sbin with mode 0700 and both units under /etc/systemd/system.
Run systemctl daemon-reload and systemctl enable --now ko-demo-backup.timer.

Each timestamped directory in /var/backups/ko-demo/daily contains a PostgreSQL custom dump, uploads, a release path and SHA-256 checksums. Keep these private. No automatic deletion or off-host replication is configured. Check free disk space regularly.

For a drill, run sha256sum -c SHA256SUMS from a snapshot directory. Restore db.dump via pg_restore --exit-on-error into an empty disposable database on the same cluster (5542) with matching roles. Extract uploads.tar.gz into an empty directory, verify the files and compare record counts. Do not restore over a running database or active uploads. The snapshot does not include service secrets or machine configuration.

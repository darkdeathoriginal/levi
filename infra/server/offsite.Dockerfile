# restic encrypts the backups and keeps their history, rclone reaches the place where they go.
FROM rclone/rclone:1.76.1 AS rclone
FROM restic/restic:0.20.0
COPY --from=rclone /usr/local/bin/rclone /usr/local/bin/rclone
LABEL levi.part=platform

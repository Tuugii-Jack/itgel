#!/usr/bin/env bash
# GitHub runner (Ubuntu) дээр pg_dump 17, age суулгана. pg_dump нь серверийн хувилбараас доошгүй байх ёстой.
# aws CLI runner-д урьдчилан суусан байдаг.
set -euo pipefail
sudo apt-get -qq update
sudo apt-get -qq install -y --no-install-recommends age postgresql-common > /dev/null
sudo /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y > /dev/null
sudo apt-get -qq install -y --no-install-recommends postgresql-client-17 > /dev/null
[ -n "${GITHUB_PATH:-}" ] && echo /usr/lib/postgresql/17/bin >> "$GITHUB_PATH"
/usr/lib/postgresql/17/bin/pg_dump --version
age --version
aws --version

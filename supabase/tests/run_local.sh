#!/usr/bin/env bash
# Lokalni test: čista baza → stub → migracije → testovi pristupa
set -euo pipefail
cd "$(dirname "$0")/.."
PSQL="psql -h ${PGHOST:-/tmp} -p ${PGPORT:-5544} -U postgres"
$PSQL -q -c "drop database if exists fin_test" -c "create database fin_test"
$PSQL -d fin_test -v ON_ERROR_STOP=1 -q -f tests/local_stub.sql $(printf -- '-f %s ' migrations/*.sql)
$PSQL -d fin_test -f tests/rls_test.sql
$PSQL -q -c "drop database if exists fin_test2" -c "create database fin_test2"
$PSQL -d fin_test2 -v ON_ERROR_STOP=1 -q -f tests/local_stub.sql $(printf -- "-f %s " migrations/*.sql)
$PSQL -d fin_test2 -f tests/sekcije_test.sql

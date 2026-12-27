#!/usr/bin/env bash
# Testa o esquema num Postgres local (precisa de psql + servidor com btree_gist).
# Uso: PGHOST=/tmp/pg PGPORT=5544 PGUSER=postgres supabase/tests/run.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
psql -q -c "drop database if exists jornada_test" -c "create database jornada_test" >/dev/null 2>&1
psql -q -d jornada_test -v ON_ERROR_STOP=1 -f supabase/tests/stub_supabase.sql -f supabase/migrations/001_init.sql -f supabase/migrations/002_aprovacao.sql -f supabase/migrations/003_banco_horas.sql -f supabase/migrations/004_vigencias.sql -f supabase/migrations/005_carga_diaria.sql -f supabase/migrations/006_compensacao_mes.sql -f supabase/tests/grants.sql >/dev/null 2>&1
out=$(psql -q -d jornada_test -v ON_ERROR_STOP=1 -f supabase/tests/db_test.sql 2>&1) || { echo "$out" | grep -E 'NOTICE|ERROR' ; exit 1; }
out2=$(psql -q -d jornada_test -v ON_ERROR_STOP=1 -f supabase/tests/db_test_aprovacao.sql 2>&1) || { echo "$out2" | grep -E 'NOTICE|ERROR' ; exit 1; }
out3=$(psql -q -d jornada_test -v ON_ERROR_STOP=1 -f supabase/tests/db_test_banco.sql 2>&1) || { echo "$out3" | grep -E 'NOTICE|ERROR' ; exit 1; }
out5=$(psql -q -d jornada_test -v ON_ERROR_STOP=1 -f supabase/tests/db_test_compensacao.sql 2>&1) || { echo "$out5" | grep -E 'NOTICE|ERROR' ; exit 1; }
out4=$(psql -q -d jornada_test -v ON_ERROR_STOP=1 -f supabase/tests/db_test_vigencias.sql 2>&1) || { echo "$out4" | grep -E 'NOTICE|ERROR' ; exit 1; }
echo "$out" | grep -oE 'OK  .*'
echo "$out2" | grep -oE 'OK  .*'
echo "$out3" | grep -oE 'OK  .*'
echo "$out4" | grep -oE 'OK  .*'
echo "$out5" | grep -oE 'OK  .*'
echo "Banco: todos os testes passaram."

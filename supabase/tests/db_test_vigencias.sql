\set ON_ERROR_STOP 1
create or replace function pg_temp.expect_error(q text, label text) returns void language plpgsql as $$
begin
  begin execute q; set constraints all immediate; set constraints all deferred; exception when others then raise notice 'OK  % -> %', label, sqlerrm; return; end;
  raise exception 'FALHOU (esperava erro): %', label;
end $$;
create or replace function pg_temp.expect_ok(q text, label text) returns void language plpgsql as $$
begin execute q; set constraints all immediate; set constraints all deferred; raise notice 'OK  %', label; end $$;
create or replace function pg_temp.cnt() returns int language sql as $$ select count(*)::int from settings_versions $$;

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
-- conta B: base 2000 + duplicata em 2026-12-09 + vigência futura 2027-03 diferente; dezembro/2026 fechado
insert into settings_versions(effective_from, monthly_fee_cents, divisor_hours, schedule) values ('2000-01-01', 1600000, 168, '[1]'), ('2026-12-09', 1600000, 168, '[1]'), ('2027-03-01', 2000000, 168, '[1]');
insert into month_closures(month, status, snapshot) values ('2026-12', 'fechado', '{}');
select pg_temp.expect_ok($q$delete from settings_versions where effective_from = '2026-12-09'$q$, 'exclui vigência duplicada mesmo com mês fechado');
do $$ begin if pg_temp.cnt() <> 2 then raise exception 'FALHOU: duplicata não excluída'; end if; end $$;
select pg_temp.expect_error($q$update settings_versions set monthly_fee_cents = 1700000 where effective_from = '2000-01-01'$q$, 'alterar vigência usada por mês fechado bloqueado');
select pg_temp.expect_ok($q$update settings_versions set monthly_fee_cents = 2100000 where effective_from = '2027-03-01'$q$, 'altera vigência futura');
select pg_temp.expect_error($q$update settings_versions set effective_from = '2026-12-01' where effective_from = '2027-03-01'$q$, 'mover vigência para dentro de mês fechado bloqueado');
select pg_temp.expect_ok($q$delete from settings_versions where effective_from = '2027-03-01'$q$, 'exclui vigência futura');
select pg_temp.expect_error($q$delete from settings_versions where effective_from = '2000-01-01'$q$, 'não exclui a única vigência');
reset role;
do $$ begin
  if not exists (select 1 from audit_log where action = 'exclusao_vigencia') or not exists (select 1 from audit_log where action = 'alteracao_vigencia') then raise exception 'FALHOU: audit vigência'; end if;
  raise notice 'OK  alterações e exclusões de vigência ficam no histórico';
end $$;
-- carga diária (005): simula base antiga (tudo 'faixas') e roda a migração de novo
set session_replication_role = replica;
update settings_versions set rule = 'faixas';
set session_replication_role = default;
\i supabase/migrations/005_carga_diaria.sql
do $$ begin
  if (select rule from settings_versions where user_id = '00000000-0000-0000-0000-00000000000b' and effective_from = '2000-01-01') <> 'faixas' then
    raise exception 'FALHOU: vigência usada por mês fechado não deveria mudar de regra';
  end if;
  raise notice 'OK  vigência usada por mês fechado mantém a regra por faixas';
end $$;
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
insert into settings_versions(effective_from, monthly_fee_cents, divisor_hours, schedule) values ('2027-02-01', 1600000, 168, '[1]');
reset role;
do $$ begin
  if (select rule from settings_versions where effective_from = '2027-02-01') <> 'diaria' then raise exception 'FALHOU: padrão diaria'; end if;
  raise notice 'OK  nova vigência usa carga diária por padrão';
end $$;

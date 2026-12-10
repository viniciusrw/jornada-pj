-- Testes do banco: rode após stub_supabase.sql + migração + grants.sql
\set ON_ERROR_STOP 1
insert into auth.users values ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b');

create or replace function pg_temp.expect_error(q text, label text) returns void language plpgsql as $$
begin
  begin execute q; set constraints all immediate; set constraints all deferred; exception when others then raise notice 'OK  % -> %', label, sqlerrm; return; end;
  raise exception 'FALHOU (esperava erro): %', label;
end $$;
create or replace function pg_temp.expect_ok(q text, label text) returns void language plpgsql as $$
begin execute q; set constraints all immediate; set constraints all deferred; raise notice 'OK  %', label; end $$;

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);

select pg_temp.expect_ok($q$insert into work_sessions(id, kind, started_at, ended_at) values
  ('10000000-0000-0000-0000-000000000001','jornada','2026-12-07 08:30-03','2026-12-07 18:00-03')$q$, 'insere jornada');
select pg_temp.expect_error($q$insert into work_sessions(id, kind, started_at, ended_at) values
  ('10000000-0000-0000-0000-000000000002','adicional','2026-12-07 17:00-03','2026-12-07 19:00-03')$q$, 'sobreposição bloqueada');
select pg_temp.expect_error($q$insert into work_sessions(id, kind, started_at, ended_at) values
  ('10000000-0000-0000-0000-000000000001','jornada','2026-12-08 08:30-03','2026-12-08 18:00-03')$q$, 'id duplicado bloqueado');
select pg_temp.expect_ok($q$insert into work_sessions(id, kind, started_at) values
  ('10000000-0000-0000-0000-000000000003','adicional','2026-12-07 20:00-03')$q$, 'abre atividade adicional');
select pg_temp.expect_error($q$insert into work_sessions(id, kind, started_at) values
  ('10000000-0000-0000-0000-000000000004','adicional','2026-12-09 20:00-03')$q$, 'duas sessões abertas bloqueadas');
select pg_temp.expect_ok($q$insert into breaks(id, session_id, kind, started_at, ended_at) values
  ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','almoco','2026-12-07 12:00-03','2026-12-07 13:30-03')$q$, 'insere almoço');
select pg_temp.expect_error($q$insert into breaks(id, session_id, kind, started_at, ended_at) values
  ('20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','outra','2026-12-07 13:00-03','2026-12-07 14:00-03')$q$, 'pausas sobrepostas bloqueadas');
select pg_temp.expect_error($q$insert into breaks(id, session_id, kind, started_at, ended_at) values
  ('20000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000001','outra','2026-12-07 17:30-03','2026-12-07 18:30-03')$q$, 'pausa fora da sessão bloqueada');
select pg_temp.expect_ok($q$update work_sessions set ended_at = '2026-12-07 22:00-03', change_reason = null
  where id = '10000000-0000-0000-0000-000000000003'$q$, 'encerra sessão aberta sem motivo');
select pg_temp.expect_error($q$update work_sessions set started_at = '2026-12-07 08:00-03', change_reason = null
  where id = '10000000-0000-0000-0000-000000000001'$q$, 'correção sem motivo bloqueada');
select pg_temp.expect_ok($q$update work_sessions set started_at = '2026-12-07 08:00-03', change_reason = 'Esqueci de registrar'
  where id = '10000000-0000-0000-0000-000000000001'$q$, 'correção com motivo');
select pg_temp.expect_error($q$update work_sessions set ended_at = '2026-12-07 12:30-03', change_reason = 'teste'
  where id = '10000000-0000-0000-0000-000000000001'$q$, 'sessão não pode deixar pausa de fora');
select pg_temp.expect_error($q$insert into work_sessions(id, kind, started_at, ended_at, is_manual) values
  ('10000000-0000-0000-0000-000000000005','jornada','2026-12-08 08:30-03','2026-12-08 18:00-03', true)$q$, 'inclusão manual sem motivo bloqueada');

do $$ begin
  if (select count(*) from audit_log where entity_id = '10000000-0000-0000-0000-000000000001' and action = 'correcao'
      and (old_data->>'started_at')::timestamptz = '2026-12-07 08:30-03' and (new_data->>'started_at')::timestamptz = '2026-12-07 08:00-03' and reason = 'Esqueci de registrar') <> 1
  then raise exception 'FALHOU: histórico da correção'; end if;
  raise notice 'OK  histórico guarda valor anterior, novo e motivo';
end $$;

-- Correção atômica: move a sessão para mais tarde junto com o almoço (exige verificação adiada)
select pg_temp.expect_ok($q$select save_session(
  '{"id":"10000000-0000-0000-0000-000000000001","kind":"jornada","start":"2026-12-07T10:00:00-03:00","end":"2026-12-07T19:00:00-03:00","note":"ajustada"}',
  '[{"id":"20000000-0000-0000-0000-000000000001","kind":"almoco","start":"2026-12-07T14:00:00-03:00","end":"2026-12-07T15:00:00-03:00","note":""}]',
  '{}', 'Horários corrigidos', false)$q$, 'save_session move sessão e pausa juntas');
select pg_temp.expect_error($q$select save_session(
  '{"id":"10000000-0000-0000-0000-000000000001","kind":"jornada","start":"2026-12-07T10:00:00-03:00","end":"2026-12-07T13:00:00-03:00","note":""}',
  '[]', '{}', 'teste', false)$q$, 'save_session rejeita pausa fora da sessão');
select pg_temp.expect_error($q$select save_session(
  '{"id":"10000000-0000-0000-0000-000000000007","kind":"jornada","start":"2026-12-08T08:30:00-03:00","end":"2026-12-08T18:00:00-03:00"}',
  '[]', '{}', '', true)$q$, 'save_session exige motivo');
select pg_temp.expect_ok($q$select save_session(
  '{"id":"10000000-0000-0000-0000-000000000007","kind":"jornada","start":"2026-12-08T08:30:00-03:00","end":"2026-12-08T18:00:00-03:00"}',
  '[{"id":"20000000-0000-0000-0000-000000000007","kind":"almoco","start":"2026-12-08T12:00:00-03:00","end":"2026-12-08T13:00:00-03:00"}]',
  '{}', 'Esqueci de registrar', true)$q$, 'save_session inclui registro esquecido com pausa');
select pg_temp.expect_error($q$select save_session(
  '{"id":"10000000-0000-0000-0000-000000000008","kind":"adicional","start":"2026-12-08T17:00:00-03:00","end":"2026-12-08T19:00:00-03:00"}',
  '[]', '{}', 'x', true)$q$, 'save_session rejeita inclusão sobreposta');

-- Fechamento
select pg_temp.expect_ok($q$insert into month_closures(month, status, snapshot) values ('2026-12','fechado','{}')$q$, 'fecha dezembro');
select pg_temp.expect_error($q$update work_sessions set note = 'x', ended_at = '2026-12-07 21:00-03', change_reason = 'ajuste'
  where id = '10000000-0000-0000-0000-000000000003'$q$, 'mês fechado bloqueia alteração');
select pg_temp.expect_error($q$insert into work_sessions(id, kind, started_at, ended_at, is_manual, change_reason) values
  ('10000000-0000-0000-0000-000000000006','jornada','2026-11-30 23:00-03','2026-12-01 01:00-03', true, 'esqueci')$q$, 'sessão atravessando para mês fechado bloqueada');
select pg_temp.expect_error($q$insert into settings_versions(effective_from, monthly_fee_cents, divisor_hours, schedule) values ('2026-12-15', 2000000, 168, '[]')$q$, 'vigência dentro de mês fechado bloqueada');
select pg_temp.expect_error($q$update month_closures set status = 'reaberto' where month = '2026-12'$q$, 'reabertura sem motivo bloqueada');
select pg_temp.expect_ok($q$update month_closures set status = 'reaberto', reopen_reason = 'Correção solicitada' where month = '2026-12'$q$, 'reabre com motivo');
select pg_temp.expect_ok($q$update work_sessions set ended_at = '2026-12-07 21:00-03', change_reason = 'ajuste'
  where id = '10000000-0000-0000-0000-000000000003'$q$, 'altera após reabrir');

-- Isolamento entre contas
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
do $$ begin
  if (select count(*) from work_sessions) <> 0 or (select count(*) from audit_log) <> 0 then raise exception 'FALHOU: RLS'; end if;
  raise notice 'OK  outra conta não vê os dados';
end $$;
select pg_temp.expect_error($q$insert into work_sessions(id, user_id, kind, started_at) values
  ('10000000-0000-0000-0000-000000000009','00000000-0000-0000-0000-00000000000a','jornada','2026-12-10 08:30-03')$q$, 'não grava em nome de outra conta');
update work_sessions set note = 'invasão' where id = '10000000-0000-0000-0000-000000000001';
reset role;
do $$ begin
  if (select note from work_sessions where id = '10000000-0000-0000-0000-000000000001') = 'invasão' then raise exception 'FALHOU: update cruzado'; end if;
  raise notice 'OK  outra conta não altera os dados';
end $$;

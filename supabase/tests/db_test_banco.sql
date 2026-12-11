-- Testes do banco de horas (rode após os demais)
\set ON_ERROR_STOP 1
create or replace function pg_temp.expect_error(q text, label text) returns void language plpgsql as $$
begin
  begin execute q; set constraints all immediate; set constraints all deferred; exception when others then raise notice 'OK  % -> %', label, sqlerrm; return; end;
  raise exception 'FALHOU (esperava erro): %', label;
end $$;
create or replace function pg_temp.expect_ok(q text, label text) returns void language plpgsql as $$
begin execute q; set constraints all immediate; set constraints all deferred; raise notice 'OK  %', label; end $$;

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
select pg_temp.expect_ok($q$insert into month_closures(month, status, snapshot, paid_percent, credit_seconds) values ('2026-10','fechado','{}', 50, 18000)$q$, 'fecha outubro com 5h para o banco');
select pg_temp.expect_error($q$insert into month_closures(month, status, snapshot, paid_percent) values ('2026-09','fechado','{}', 120)$q$, 'percentual acima de 100% bloqueado');
select pg_temp.expect_error($q$insert into month_closures(month, status, snapshot, redeem_seconds) values ('2026-09','fechado','{}', 3600)$q$, 'resgate sem saldo anterior bloqueado');
select pg_temp.expect_ok($q$update month_closures set status = 'reaberto', reopen_reason = 'resgate' where month = '2026-11'$q$, 'reabre novembro');
select pg_temp.expect_ok($q$update month_closures set status = 'fechado', reopen_reason = null, redeem_seconds = 14400 where month = '2026-11'$q$, 'novembro resgata 4h');
select pg_temp.expect_error($q$update month_closures set status = 'reaberto', reopen_reason = 'x' where month = '2026-10'$q$, 'reabrir outubro deixaria saldo negativo');
select pg_temp.expect_error($q$insert into bank_adjustments(adj_date, seconds, reason) values ('2026-11-15', -7200, 'folga')$q$, 'ajuste negativo além do saldo bloqueado');
select pg_temp.expect_error($q$insert into bank_adjustments(adj_date, seconds, reason) values ('2026-12-15', 3600, ' ')$q$, 'ajuste exige motivo');
select pg_temp.expect_ok($q$insert into bank_adjustments(adj_date, seconds, reason) values ('2026-12-15', -3600, 'acerto com o cliente')$q$, 'ajuste manual com motivo');
select pg_temp.expect_error($q$insert into month_closures(month, status, snapshot, deduct_seconds) values ('2027-01','fechado','{}', 60)$q$, 'abater falta sem saldo bloqueado');
select pg_temp.expect_ok($q$insert into month_closures(month, status, snapshot, paid_percent, credit_seconds, deduct_seconds) values ('2027-01','fechado','{}', 0, 3600, 3600)$q$, 'falta abatida das horas creditadas no próprio mês');
select pg_temp.expect_error($q$insert into month_closures(month, status, snapshot, deduct_seconds) values ('2027-01','fechado','{}', -1) on conflict (user_id, month) do update set deduct_seconds = -1$q$, 'abatimento negativo bloqueado');
update bank_adjustments set seconds = 1;
delete from bank_adjustments;
reset role;
do $$ begin
  if (select seconds from bank_adjustments where reason = 'acerto com o cliente') <> -3600 then raise exception 'FALHOU: ajuste alterado'; end if;
  raise notice 'OK  ajuste não pode ser alterado nem apagado';
end $$;
do $$ begin
  if not exists (select 1 from audit_log where action = 'ajuste_banco' and reason = 'acerto com o cliente') then raise exception 'FALHOU: audit ajuste'; end if;
  if not exists (select 1 from audit_log where entity = 'month_closures' and entity_id = '2026-11' and (new_data->>'redeem_seconds')::int = 14400) then raise exception 'FALHOU: audit fechamento'; end if;
  raise notice 'OK  ajustes e resgates ficam no histórico';
end $$;

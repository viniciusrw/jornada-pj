-- Testes da aprovação por link (rode após db_test.sql, que deixa dezembro reaberto)
\set ON_ERROR_STOP 1
create or replace function pg_temp.expect_error(q text, label text) returns void language plpgsql as $$
begin
  begin execute q; set constraints all immediate; set constraints all deferred; exception when others then raise notice 'OK  % -> %', label, sqlerrm; return; end;
  raise exception 'FALHOU (esperava erro): %', label;
end $$;
create or replace function pg_temp.expect_ok(q text, label text) returns void language plpgsql as $$
begin execute q; set constraints all immediate; set constraints all deferred; raise notice 'OK  %', label; end $$;
create or replace function pg_temp.h(t text) returns text language sql as $$ select encode(sha256(convert_to(t, 'UTF8')), 'hex') $$;

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
select pg_temp.expect_error(format($q$insert into approval_requests(month, token_hash, snapshot) values ('2026-12', %L, '{}')$q$, pg_temp.h('tok1')), 'envio exige mês fechado');
select pg_temp.expect_ok($q$update month_closures set status = 'fechado', reopen_reason = null where month = '2026-12'$q$, 'fecha dezembro de novo');
select pg_temp.expect_ok(format($q$insert into approval_requests(month, token_hash, snapshot, approver_name) values ('2026-12', %L, '{"x":1}', 'Gestor')$q$, pg_temp.h('tok1')), 'envia para aprovação');
select pg_temp.expect_error(format($q$insert into approval_requests(month, token_hash, snapshot) values ('2026-12', %L, '{}')$q$, pg_temp.h('tok2')), 'só um pedido pendente por mês');
select pg_temp.expect_error($q$update approval_requests set status = 'aprovado' where month = '2026-12'$q$, 'dono não pode se autoaprovar');

-- Aprovador anônimo
reset role; set role anon;
select set_config('request.jwt.claim.sub', '', false);
do $$ begin
  if (select count(*) from approval_requests) is not null then null; end if;
exception when insufficient_privilege then raise notice 'OK  anônimo não lê a tabela diretamente'; end $$;
do $$ begin
  if public.get_approval('errado') is not null then raise exception 'FALHOU: token errado'; end if;
  if public.get_approval('tok1')->>'status' <> 'pendente' then raise exception 'FALHOU: get_approval'; end if;
  raise notice 'OK  link mostra o relatório só com o token certo';
end $$;
select pg_temp.expect_error($q$select decide_approval('tok1', 'ajuste_solicitado', 'Gestor', '')$q$, 'ajuste exige descrição');
select pg_temp.expect_error($q$select decide_approval('tok1', 'aprovado', '', '')$q$, 'decisão exige nome');
select pg_temp.expect_ok($q$select decide_approval('tok1', 'ajuste_solicitado', 'Gestor', 'Faltou o chamado do dia 07')$q$, 'aprovador solicita ajuste');
select pg_temp.expect_error($q$select decide_approval('tok1', 'aprovado', 'Gestor', '')$q$, 'link não pode ser respondido duas vezes');
reset role;
do $$ begin
  if (select status from month_closures where month = '2026-12') <> 'reaberto' then raise exception 'FALHOU: ajuste deveria reabrir'; end if;
  if not exists (select 1 from audit_log where action = 'ajuste_solicitado' and reason like 'Faltou%') then raise exception 'FALHOU: histórico do ajuste'; end if;
  raise notice 'OK  ajuste reabre o mês e fica no histórico';
end $$;

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
select pg_temp.expect_ok($q$update month_closures set status = 'fechado', reopen_reason = null where month = '2026-12'$q$, 'fecha após ajuste');
select pg_temp.expect_ok(format($q$insert into approval_requests(month, token_hash, snapshot) values ('2026-12', %L, '{}')$q$, pg_temp.h('tok3')), 'reenvia');
select pg_temp.expect_ok($q$select decide_approval('tok3', 'aprovado', 'Gestor', 'ok')$q$, 'aprova');
reset role;
do $$ begin
  if (select status from month_closures where month = '2026-12') <> 'fechado' then raise exception 'FALHOU: aprovação não deve reabrir'; end if;
  raise notice 'OK  mês aprovado continua fechado';
end $$;
-- reabrir cancela pendentes
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
insert into month_closures(month, status, snapshot) values ('2026-11', 'fechado', '{}');
insert into approval_requests(month, token_hash, snapshot) values ('2026-11', pg_temp.h('tok4'), '{}');
update month_closures set status = 'reaberto', reopen_reason = 'correção' where month = '2026-11';
do $$ begin
  if (select status from approval_requests where month = '2026-11') <> 'cancelado' then raise exception 'FALHOU: cancelamento'; end if;
  raise notice 'OK  reabrir cancela pedido pendente';
end $$;
-- isolamento
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
do $$ begin
  if (select count(*) from approval_requests) <> 0 then raise exception 'FALHOU: RLS aprovação'; end if;
  raise notice 'OK  outra conta não vê pedidos de aprovação';
end $$;

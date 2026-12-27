-- Testes das horas compensadas no mês (rode após db_test_banco.sql e antes de db_test_vigencias.sql, que reaplica a 005)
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
select pg_temp.expect_error($q$insert into bank_adjustments(adj_date, seconds, reason) values ('2027-03-10', -360000, 'x')$q$, 'débito comum além do saldo continua bloqueado');
select pg_temp.expect_ok($q$insert into bank_adjustments(adj_date, seconds, reason, scope) values ('2027-03-10', -360000, 'compensado', 'mes')$q$, 'compensação do mês não depende do saldo');
select pg_temp.expect_error($q$insert into bank_adjustments(adj_date, seconds, reason, scope) values ('2027-03-10', -60, 'x', 'outro')$q$, 'tipo de ajuste inválido bloqueado');
select pg_temp.expect_error($q$insert into bank_adjustments(adj_date, seconds, reason, scope) values ('2027-01-10', -60, 'x', 'mes')$q$, 'compensação em mês fechado bloqueada');
reset role;

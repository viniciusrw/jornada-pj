-- Horas compensadas abatidas das adicionais do próprio mês, quando o banco de horas não tem saldo.
-- Rode no SQL Editor do Supabase após 005_carga_diaria.sql. Pode ser executado de novo.

-- 'banco' = movimenta o saldo (comportamento de sempre); 'mes' = abate das horas adicionais do mês da data
alter table public.bank_adjustments add column if not exists scope text not null default 'banco';
alter table public.bank_adjustments drop constraint if exists bank_adjustments_scope_check;
alter table public.bank_adjustments add constraint bank_adjustments_scope_check check (scope in ('banco', 'mes'));

-- O relatório fechado usa a cópia do fechamento: não aceita compensação nova em mês fechado
create or replace function public.trg_bank_adj_month_open() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.scope = 'mes' and exists (select 1 from month_closures c where c.user_id = new.user_id
      and c.month = to_char(new.adj_date, 'YYYY-MM') and c.status = 'fechado') then
    raise exception 'Mês fechado: reabra o mês antes de alterar as horas compensadas.' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists bank_adjustments_month_open on public.bank_adjustments;
create trigger bank_adjustments_month_open before insert on public.bank_adjustments
  for each row execute function public.trg_bank_adj_month_open();

-- Compensações do mês não entram no saldo do banco
create or replace function public.check_bank(uid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare bal bigint := 0; e record;
begin
  for e in
    select k, delta from (
      select month || '-98' as k, -redeem_seconds::bigint as delta from month_closures where user_id = uid and status = 'fechado' and redeem_seconds > 0
      union all
      select month || '-99', credit_seconds from month_closures where user_id = uid and status = 'fechado' and credit_seconds > 0
      union all
      select month || '-99d', -deduct_seconds::bigint from month_closures where user_id = uid and status = 'fechado' and deduct_seconds > 0
      union all
      select to_char(adj_date, 'YYYY-MM-DD'), seconds from bank_adjustments where user_id = uid and scope = 'banco'
    ) t order by k, delta desc
  loop
    bal := bal + e.delta;
    if bal < 0 then
      raise exception 'Saldo do banco de horas ficaria negativo (em %). Ajuste os resgates.', left(e.k, 7) using errcode = 'P0001';
    end if;
  end loop;
end $$;

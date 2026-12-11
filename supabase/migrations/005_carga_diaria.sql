-- Regra de carga diária: as faixas passam a ser sugestão; até a carga do dia (ex. 8h) é regular e o excedente é adicional.
-- Também: faltas da carga diária abatidas do banco de horas no fechamento (deduct_seconds).
-- Rode no SQL Editor do Supabase após 004_vigencias.sql. Pode ser executado de novo.

alter table public.settings_versions add column if not exists rule text not null default 'faixas';
alter table public.settings_versions add column if not exists extra_always boolean not null default false;
alter table public.settings_versions alter column extra_always set default false;
alter table public.settings_versions drop constraint if exists settings_versions_rule_check;
alter table public.settings_versions add constraint settings_versions_rule_check check (rule in ('faixas', 'diaria'));
-- novas vigências usam a carga diária por padrão
alter table public.settings_versions alter column rule set default 'diaria';

create or replace function public.settings_same(a settings_versions, b settings_versions) returns boolean
language sql immutable as $$
  select a.monthly_fee_cents = b.monthly_fee_cents and a.divisor_hours = b.divisor_hours
     and a.timezone = b.timezone and a.schedule = b.schedule and a.rule = b.rule and a.extra_always = b.extra_always
$$;

-- Vigências que não valem para nenhum mês fechado passam para a regra de carga diária.
-- Meses fechados continuam com a regra da época (os relatórios fechados usam a cópia gravada no fechamento).
do $$
declare v record;
begin
  for v in select * from settings_versions where rule = 'faixas' or extra_always loop
    if not public.settings_range_closed(v.user_id, v.id, v.effective_from) then
      update settings_versions set rule = 'diaria', extra_always = false where id = v.id;
    end if;
  end loop;
end $$;

-- Faltas da carga diária abatidas do banco de horas no fechamento (nunca reduzem o pagamento)
alter table public.month_closures add column if not exists deduct_seconds integer not null default 0;
alter table public.month_closures drop constraint if exists month_closures_deduct_check;
alter table public.month_closures add constraint month_closures_deduct_check check (deduct_seconds >= 0);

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
      select to_char(adj_date, 'YYYY-MM-DD'), seconds from bank_adjustments where user_id = uid
    ) t order by k, delta desc
  loop
    bal := bal + e.delta;
    if bal < 0 then
      raise exception 'Saldo do banco de horas ficaria negativo (em %). Ajuste os resgates.', left(e.k, 7) using errcode = 'P0001';
    end if;
  end loop;
end $$;

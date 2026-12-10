-- Banco de horas: percentual pago no fechamento, créditos, resgates e ajustes manuais.
-- Rode no SQL Editor do Supabase após 002_aprovacao.sql. Pode ser executado de novo.

alter table public.month_closures add column if not exists paid_percent numeric(6,3) not null default 100;
alter table public.month_closures add column if not exists credit_seconds integer not null default 0;
alter table public.month_closures add column if not exists redeem_seconds integer not null default 0;
alter table public.month_closures add column if not exists credit_rate_num text;   -- valor de origem (centavos/segundo), fração exata
alter table public.month_closures add column if not exists credit_rate_den text;
alter table public.month_closures drop constraint if exists month_closures_bank_check;
alter table public.month_closures add constraint month_closures_bank_check
  check (paid_percent between 0 and 100 and credit_seconds >= 0 and redeem_seconds >= 0);

-- Feriados: nacionais (padrão ligado), pontos facultativos (opcional) e feriados cadastrados (municipais etc.)
alter table public.profiles add column if not exists holiday_config jsonb not null
  default '{"national": true, "optionalPoints": false, "custom": []}'::jsonb;

alter table public.profiles add column if not exists default_paid_percent numeric(6,3) not null default 100
  check (default_paid_percent between 0 and 100);

create table if not exists public.bank_adjustments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  adj_date date not null,
  seconds integer not null check (seconds <> 0),
  reason text not null check (trim(reason) <> ''),
  rate_num text,
  rate_den text,
  created_at timestamptz not null default now()
);
alter table public.bank_adjustments enable row level security;
drop policy if exists own_bank_adj_select on public.bank_adjustments;
create policy own_bank_adj_select on public.bank_adjustments for select to authenticated using (user_id = auth.uid());
drop policy if exists own_bank_adj_insert on public.bank_adjustments;
create policy own_bank_adj_insert on public.bank_adjustments for insert to authenticated with check (user_id = auth.uid());
-- sem update/delete: correções são feitas com um novo ajuste de sinal contrário

-- Saldo nunca pode ficar negativo em nenhum ponto da linha do tempo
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
      select to_char(adj_date, 'YYYY-MM-DD'), seconds from bank_adjustments where user_id = uid
    ) t order by k, delta desc
  loop
    bal := bal + e.delta;
    if bal < 0 then
      raise exception 'Saldo do banco de horas ficaria negativo (em %). Ajuste os resgates.', left(e.k, 7) using errcode = 'P0001';
    end if;
  end loop;
end $$;

create or replace function public.trg_check_bank() returns trigger
language plpgsql security definer set search_path = public as $$
begin perform check_bank(new.user_id); return null; end $$;

drop trigger if exists month_closures_bank on public.month_closures;
create constraint trigger month_closures_bank after insert or update on public.month_closures
  deferrable initially deferred for each row execute function public.trg_check_bank();
drop trigger if exists bank_adjustments_check on public.bank_adjustments;
create constraint trigger bank_adjustments_check after insert on public.bank_adjustments
  deferrable initially deferred for each row execute function public.trg_check_bank();

create or replace function public.trg_bank_adj_audit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into audit_log(user_id, entity, entity_id, action, new_data, reason)
    values (new.user_id, 'bank_adjustments', new.id::text, 'ajuste_banco', to_jsonb(new), new.reason);
  return new;
end $$;
drop trigger if exists bank_adjustments_audit on public.bank_adjustments;
create trigger bank_adjustments_audit before insert on public.bank_adjustments
  for each row execute function public.trg_bank_adj_audit();

do $$ begin
  begin alter publication supabase_realtime add table public.bank_adjustments; exception when others then null; end;
end $$;

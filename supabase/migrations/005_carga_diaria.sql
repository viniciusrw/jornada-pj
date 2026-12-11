-- Regra de carga diária: as faixas passam a ser sugestão; até a carga do dia (ex. 8h) é regular e o excedente é adicional.
-- Rode no SQL Editor do Supabase após 004_vigencias.sql. Pode ser executado de novo.

alter table public.settings_versions add column if not exists rule text not null default 'faixas';
alter table public.settings_versions add column if not exists extra_always boolean not null default true;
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
  for v in select * from settings_versions where rule = 'faixas' loop
    if not public.settings_range_closed(v.user_id, v.id, v.effective_from) then
      update settings_versions set rule = 'diaria' where id = v.id;
    end if;
  end loop;
end $$;

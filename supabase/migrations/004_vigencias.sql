-- Gestão de vigências: editar e excluir sem afetar meses fechados.
-- Rode no SQL Editor do Supabase após 003_banco_horas.sql. Pode ser executado de novo.

create or replace function public.settings_same(a settings_versions, b settings_versions) returns boolean
language sql immutable as $$
  select a.monthly_fee_cents = b.monthly_fee_cents and a.divisor_hours = b.divisor_hours
     and a.timezone = b.timezone and a.schedule = b.schedule
$$;

-- Há mês fechado no período em que a vigência valeria (de effective_from até a próxima vigência)?
create or replace function public.settings_range_closed(uid uuid, sid uuid, from_date date) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare next_from date; first_from date;
begin
  select min(effective_from) into next_from from settings_versions where user_id = uid and id <> sid and effective_from > from_date;
  select min(effective_from) into first_from from settings_versions where user_id = uid and id <> sid;
  -- a primeira vigência vale também para todas as datas anteriores a ela
  if first_from is null or from_date < first_from then from_date := '0001-01-01'; end if;
  return exists (select 1 from month_closures c where c.user_id = uid and c.status = 'fechado'
    and (c.month || '-01')::date + interval '1 month' > from_date
    and (next_from is null or (c.month || '-01')::date < next_from));
end $$;

create or replace function public.trg_settings_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare prev settings_versions; nxt settings_versions; redundant boolean;
begin
  select * into prev from settings_versions where user_id = old.user_id and id <> old.id and effective_from < old.effective_from order by effective_from desc limit 1;
  select * into nxt from settings_versions where user_id = old.user_id and id <> old.id and effective_from > old.effective_from order by effective_from limit 1;
  if tg_op = 'DELETE' then
    if prev.id is null and nxt.id is null then
      raise exception 'Não é possível excluir a única vigência.' using errcode = 'P0001';
    end if;
    -- excluir uma vigência idêntica à anterior (ou, se for a primeira, à seguinte) não muda nenhum cálculo
    redundant := (prev.id is not null and settings_same(old, prev)) or (prev.id is null and settings_same(old, nxt));
    if not redundant and settings_range_closed(old.user_id, old.id, old.effective_from) then
      raise exception 'Esta vigência é usada por mês fechado. Reabra o mês antes de excluí-la.' using errcode = 'P0001';
    end if;
    insert into audit_log(user_id, entity, entity_id, action, old_data)
      values (old.user_id, 'settings_versions', old.id::text, 'exclusao_vigencia', to_jsonb(old));
    return old;
  end if;
  if new.user_id <> old.user_id then raise exception 'Alteração não permitida.'; end if;
  if not (settings_same(old, new) and old.effective_from = new.effective_from) then
    if settings_range_closed(old.user_id, old.id, old.effective_from) or settings_range_closed(new.user_id, new.id, new.effective_from) then
      raise exception 'Esta vigência é usada por mês fechado. Reabra o mês antes de alterá-la, ou crie uma nova vigência a partir de uma data posterior.' using errcode = 'P0001';
    end if;
  end if;
  insert into audit_log(user_id, entity, entity_id, action, old_data, new_data)
    values (new.user_id, 'settings_versions', new.id::text, 'alteracao_vigencia', to_jsonb(old), to_jsonb(new));
  return new;
end $$;

drop trigger if exists settings_change on public.settings_versions;
create trigger settings_change before update or delete on public.settings_versions
  for each row execute function public.trg_settings_change();

drop policy if exists own_settings_update on public.settings_versions;
create policy own_settings_update on public.settings_versions for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists own_settings_delete on public.settings_versions;
create policy own_settings_delete on public.settings_versions for delete to authenticated using (user_id = auth.uid());

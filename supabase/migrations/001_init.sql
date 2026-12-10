-- Registro de jornada PJ — esquema inicial (Supabase / Postgres)
-- Rode no SQL Editor do Supabase (ou `supabase db push`).

create extension if not exists btree_gist;

-- ---------- Perfil ----------
create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade default auth.uid(),
  professional_name text not null default '',
  client_name text not null default '',
  updated_at timestamptz not null default now()
);

-- ---------- Parâmetros contratuais com vigência ----------
create table if not exists public.settings_versions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  effective_from date not null,
  monthly_fee_cents bigint not null check (monthly_fee_cents >= 0),
  divisor_hours numeric(10,3) not null check (divisor_hours > 0),
  timezone text not null default 'America/Sao_Paulo',
  schedule jsonb not null,
  note text,
  created_at timestamptz not null default now(),
  unique (user_id, effective_from)
);

-- ---------- Sessões de trabalho ----------
create table if not exists public.work_sessions (
  id uuid primary key,                       -- gerado no cliente: evita duplicidade em reenvios
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  kind text not null check (kind in ('jornada','adicional')),
  started_at timestamptz not null,
  ended_at timestamptz,
  note text,
  is_manual boolean not null default false,
  change_reason text,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ended_at is null or ended_at > started_at)
);

-- Impede sessões sobrepostas (inclusive entre PC e celular), considerando sessões abertas até o infinito.
alter table public.work_sessions drop constraint if exists work_sessions_no_overlap;
alter table public.work_sessions add constraint work_sessions_no_overlap
  exclude using gist (user_id with =, tstzrange(started_at, coalesce(ended_at, 'infinity'::timestamptz), '[)') with &&)
  where (deleted_at is null) deferrable initially deferred;

-- No máximo uma sessão aberta por conta.
create unique index if not exists work_sessions_one_open
  on public.work_sessions (user_id) where ended_at is null and deleted_at is null;

-- ---------- Pausas ----------
create table if not exists public.breaks (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  session_id uuid not null references public.work_sessions(id) on delete cascade,
  kind text not null check (kind in ('almoco','outra')),
  started_at timestamptz not null,
  ended_at timestamptz,
  note text,
  is_manual boolean not null default false,
  change_reason text,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ended_at is null or ended_at > started_at)
);
alter table public.breaks drop constraint if exists breaks_no_overlap;
alter table public.breaks add constraint breaks_no_overlap
  exclude using gist (session_id with =, tstzrange(started_at, coalesce(ended_at, 'infinity'::timestamptz), '[)') with &&)
  where (deleted_at is null) deferrable initially deferred;

-- ---------- Fechamento mensal ----------
create table if not exists public.month_closures (
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  month text not null check (month ~ '^\d{4}-\d{2}$'),
  status text not null check (status in ('fechado','reaberto')),
  snapshot jsonb,
  closed_at timestamptz,
  reopened_at timestamptz,
  reopen_reason text,
  updated_at timestamptz not null default now(),
  primary key (user_id, month),
  check (status = 'fechado' or coalesce(trim(reopen_reason), '') <> '')
);

-- ---------- Histórico de alterações ----------
create table if not exists public.audit_log (
  id bigserial primary key,
  user_id uuid not null,
  entity text not null,
  entity_id text not null,
  action text not null,
  old_data jsonb,
  new_data jsonb,
  reason text,
  changed_at timestamptz not null default now()
);
create index if not exists audit_log_entity on public.audit_log (user_id, entity_id);

-- ---------- Funções auxiliares ----------
create or replace function public.local_month(ts timestamptz) returns text
language sql immutable as $$ select to_char(ts at time zone 'America/Sao_Paulo', 'YYYY-MM') $$;

create or replace function public.month_is_closed(uid uuid, a timestamptz, b timestamptz) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare m text; last text;
begin
  if a is null then return false; end if;
  m := local_month(a);
  last := local_month(coalesce(b, a));
  loop
    if exists (select 1 from month_closures c where c.user_id = uid and c.month = m and c.status = 'fechado') then
      return true;
    end if;
    exit when m >= last;
    m := to_char((m || '-01')::date + interval '1 month', 'YYYY-MM');
  end loop;
  return false;
end $$;

-- Valida motivo, mês fechado e grava histórico (sessões e pausas)
create or replace function public.trg_track_changes() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  reason text := nullif(trim(coalesce(new.change_reason, '')), '');
  act text;
  manual_change boolean := false;
begin
  if tg_op = 'INSERT' then
    if new.is_manual and reason is null then
      raise exception 'Informe o motivo para inclusão manual.' using errcode = 'P0001';
    end if;
    if month_is_closed(new.user_id, new.started_at, new.ended_at) then
      raise exception 'Mês fechado: reabra o mês antes de alterar registros.' using errcode = 'P0001';
    end if;
    act := case when new.is_manual then 'inclusao_manual' else 'registro' end;
    insert into audit_log(user_id, entity, entity_id, action, old_data, new_data, reason)
      values (new.user_id, tg_table_name, new.id::text, act, null, to_jsonb(new) - 'change_reason', reason);
    return new;
  end if;

  -- UPDATE
  if new.user_id <> old.user_id or new.id <> old.id then
    raise exception 'Alteração não permitida.';
  end if;
  manual_change := (new.started_at is distinct from old.started_at)
    or (old.ended_at is not null and new.ended_at is distinct from old.ended_at)
    or (new.deleted_at is distinct from old.deleted_at)
    or (new.kind is distinct from old.kind);
  if manual_change and reason is null then
    raise exception 'Informe o motivo da alteração manual.' using errcode = 'P0001';
  end if;
  if month_is_closed(old.user_id, old.started_at, old.ended_at)
     or month_is_closed(new.user_id, new.started_at, new.ended_at) then
    raise exception 'Mês fechado: reabra o mês antes de alterar registros.' using errcode = 'P0001';
  end if;
  act := case
    when new.deleted_at is not null and old.deleted_at is null then 'exclusao'
    when manual_change then 'correcao'
    else 'registro' end;
  insert into audit_log(user_id, entity, entity_id, action, old_data, new_data, reason)
    values (new.user_id, tg_table_name, new.id::text, act, to_jsonb(old) - 'change_reason', to_jsonb(new) - 'change_reason', reason);
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists work_sessions_track on public.work_sessions;
create trigger work_sessions_track before insert or update on public.work_sessions
  for each row execute function public.trg_track_changes();
drop trigger if exists breaks_track on public.breaks;
create trigger breaks_track before insert or update on public.breaks
  for each row execute function public.trg_track_changes();

-- Pausas precisam estar dentro da sessão. Verificação adiada para o fim da transação
-- (permite corrigir sessão e pausas juntas) e feita sobre o estado atual das linhas.
create or replace function public.check_session_breaks(sid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s work_sessions;
begin
  select * into s from work_sessions where id = sid;
  if s.id is null or s.deleted_at is not null then
    if exists (select 1 from breaks b where b.session_id = sid and b.deleted_at is null and s.id is null) then
      raise exception 'Sessão inválida.' using errcode = 'P0001';
    end if;
    return;
  end if;
  if exists (select 1 from breaks b where b.session_id = sid and b.deleted_at is null and (
      b.user_id <> s.user_id
      or b.started_at < s.started_at
      or (s.ended_at is not null and (b.ended_at is null or b.ended_at > s.ended_at)))) then
    raise exception 'A pausa deve estar dentro do período da sessão.' using errcode = 'P0001';
  end if;
  if exists (select 1 from breaks b where b.session_id = sid and b.deleted_at is null and b.ended_at is null
             and exists (select 1 from breaks b2 where b2.session_id = sid and b2.deleted_at is null and b2.started_at > b.started_at)) then
    raise exception 'Há uma pausa sem retorno antes de outra pausa.' using errcode = 'P0001';
  end if;
end $$;

create or replace function public.trg_check_breaks_from_break() returns trigger
language plpgsql security definer set search_path = public as $$
begin perform check_session_breaks(new.session_id); return null; end $$;
create or replace function public.trg_check_breaks_from_session() returns trigger
language plpgsql security definer set search_path = public as $$
begin perform check_session_breaks(new.id); return null; end $$;

drop trigger if exists breaks_within on public.breaks;
create constraint trigger breaks_within after insert or update on public.breaks
  deferrable initially deferred for each row execute function public.trg_check_breaks_from_break();
drop trigger if exists work_sessions_contains on public.work_sessions;
create constraint trigger work_sessions_contains after update on public.work_sessions
  deferrable initially deferred for each row execute function public.trg_check_breaks_from_session();

-- Salva uma sessão e suas pausas de uma vez (inclusão manual ou correção), numa única transação.
create or replace function public.save_session(p_session jsonb, p_breaks jsonb, p_deleted_breaks uuid[], p_reason text, p_is_new boolean)
returns void language plpgsql security invoker set search_path = public as $$
declare
  sid uuid := (p_session->>'id')::uuid;
  b jsonb;
begin
  if coalesce(trim(p_reason), '') = '' then
    raise exception 'Informe o motivo da inclusão/alteração.' using errcode = 'P0001';
  end if;
  if p_is_new then
    insert into work_sessions(id, kind, started_at, ended_at, note, is_manual, change_reason)
    values (sid, p_session->>'kind', (p_session->>'start')::timestamptz, (p_session->>'end')::timestamptz,
            nullif(p_session->>'note', ''), true, p_reason);
  else
    update work_sessions set kind = p_session->>'kind', started_at = (p_session->>'start')::timestamptz,
      ended_at = (p_session->>'end')::timestamptz, note = nullif(p_session->>'note', ''), change_reason = p_reason
    where id = sid and deleted_at is null
      and (kind, started_at, ended_at, coalesce(note, '')) is distinct from
          (p_session->>'kind', (p_session->>'start')::timestamptz, (p_session->>'end')::timestamptz, coalesce(p_session->>'note', ''));
    if not exists (select 1 from work_sessions where id = sid and deleted_at is null) then
      raise exception 'Registro não encontrado.' using errcode = 'P0001';
    end if;
  end if;
  update breaks set deleted_at = now(), change_reason = p_reason
    where session_id = sid and id = any(coalesce(p_deleted_breaks, '{}')) and deleted_at is null;
  for b in select * from jsonb_array_elements(coalesce(p_breaks, '[]'::jsonb)) loop
    if exists (select 1 from breaks where id = (b->>'id')::uuid) then
      update breaks set kind = b->>'kind', started_at = (b->>'start')::timestamptz, ended_at = (b->>'end')::timestamptz,
        note = nullif(b->>'note', ''), change_reason = p_reason
      where id = (b->>'id')::uuid and session_id = sid and deleted_at is null
        and (kind, started_at, ended_at, coalesce(note, '')) is distinct from
            (b->>'kind', (b->>'start')::timestamptz, (b->>'end')::timestamptz, coalesce(b->>'note', ''));
    else
      insert into breaks(id, session_id, kind, started_at, ended_at, note, is_manual, change_reason)
      values ((b->>'id')::uuid, sid, b->>'kind', (b->>'start')::timestamptz, (b->>'end')::timestamptz,
              nullif(b->>'note', ''), true, p_reason);
    end if;
  end loop;
end $$;

-- Histórico de fechamentos/reaberturas
create or replace function public.trg_closure_audit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.status = 'reaberto' and old.status = 'fechado' then
    new.reopened_at := now();
  elsif new.status = 'fechado' then
    new.closed_at := now();
  end if;
  new.updated_at := now();
  insert into audit_log(user_id, entity, entity_id, action, old_data, new_data, reason)
    values (new.user_id, 'month_closures', new.month,
            case when new.status = 'fechado' then 'fechamento' else 'reabertura' end,
            case when tg_op = 'UPDATE' then to_jsonb(old) - 'snapshot' else null end,
            to_jsonb(new) - 'snapshot', new.reopen_reason);
  return new;
end $$;
drop trigger if exists month_closures_audit on public.month_closures;
create trigger month_closures_audit before insert or update on public.month_closures
  for each row execute function public.trg_closure_audit();

-- Parâmetros: não podem entrar em vigor dentro de um mês fechado
create or replace function public.trg_settings_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from month_closures c where c.user_id = new.user_id and c.status = 'fechado'
             and c.month >= to_char(new.effective_from, 'YYYY-MM')) then
    raise exception 'Há mês fechado a partir dessa vigência. Reabra-o ou escolha uma data posterior.' using errcode = 'P0001';
  end if;
  insert into audit_log(user_id, entity, entity_id, action, new_data)
    values (new.user_id, 'settings_versions', new.id::text, 'nova_vigencia', to_jsonb(new));
  return new;
end $$;
drop trigger if exists settings_guard on public.settings_versions;
create trigger settings_guard before insert on public.settings_versions
  for each row execute function public.trg_settings_guard();

-- ---------- Segurança por conta (RLS) ----------
alter table public.profiles enable row level security;
alter table public.settings_versions enable row level security;
alter table public.work_sessions enable row level security;
alter table public.breaks enable row level security;
alter table public.month_closures enable row level security;
alter table public.audit_log enable row level security;

drop policy if exists own_profiles on public.profiles;
create policy own_profiles on public.profiles for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists own_settings_select on public.settings_versions;
create policy own_settings_select on public.settings_versions for select to authenticated using (user_id = auth.uid());
drop policy if exists own_settings_insert on public.settings_versions;
create policy own_settings_insert on public.settings_versions for insert to authenticated with check (user_id = auth.uid());

-- Sessões e pausas: sem DELETE físico (exclusão é lógica, com motivo e histórico)
drop policy if exists own_sessions_select on public.work_sessions;
create policy own_sessions_select on public.work_sessions for select to authenticated using (user_id = auth.uid());
drop policy if exists own_sessions_insert on public.work_sessions;
create policy own_sessions_insert on public.work_sessions for insert to authenticated with check (user_id = auth.uid());
drop policy if exists own_sessions_update on public.work_sessions;
create policy own_sessions_update on public.work_sessions for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists own_breaks_select on public.breaks;
create policy own_breaks_select on public.breaks for select to authenticated using (user_id = auth.uid());
drop policy if exists own_breaks_insert on public.breaks;
create policy own_breaks_insert on public.breaks for insert to authenticated with check (user_id = auth.uid());
drop policy if exists own_breaks_update on public.breaks;
create policy own_breaks_update on public.breaks for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists own_closures_select on public.month_closures;
create policy own_closures_select on public.month_closures for select to authenticated using (user_id = auth.uid());
drop policy if exists own_closures_insert on public.month_closures;
create policy own_closures_insert on public.month_closures for insert to authenticated with check (user_id = auth.uid());
drop policy if exists own_closures_update on public.month_closures;
create policy own_closures_update on public.month_closures for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists own_audit_select on public.audit_log;
create policy own_audit_select on public.audit_log for select to authenticated using (user_id = auth.uid());

-- ---------- Tempo real (sincronização entre dispositivos) ----------
do $$
begin
  begin alter publication supabase_realtime add table public.work_sessions; exception when others then null; end;
  begin alter publication supabase_realtime add table public.breaks; exception when others then null; end;
  begin alter publication supabase_realtime add table public.settings_versions; exception when others then null; end;
  begin alter publication supabase_realtime add table public.month_closures; exception when others then null; end;
  begin alter publication supabase_realtime add table public.profiles; exception when others then null; end;
end $$;

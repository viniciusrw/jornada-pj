-- Aprovação do relatório mensal por link (sem conta para o aprovador)
-- Rode no SQL Editor do Supabase após 001_init.sql. Pode ser executado de novo.

alter table public.profiles add column if not exists approver_name text not null default '';
alter table public.profiles add column if not exists approver_email text not null default '';
alter table public.profiles add column if not exists cc_emails text not null default '';
alter table public.profiles add column if not exists email_subject text not null default '';
alter table public.profiles add column if not exists email_body text not null default '';

create table if not exists public.approval_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  month text not null check (month ~ '^\d{4}-\d{2}$'),
  token_hash text not null unique,            -- sha256 do token do link; o token em si nunca é gravado
  snapshot jsonb not null,                    -- relatório congelado enviado ao aprovador
  status text not null default 'pendente' check (status in ('pendente','aprovado','ajuste_solicitado','cancelado')),
  approver_name text,
  approver_email text,
  sent_at timestamptz not null default now(),
  decided_at timestamptz,
  decider_name text,
  decision_comment text,
  created_at timestamptz not null default now()
);
create index if not exists approval_requests_month on public.approval_requests (user_id, month, sent_at desc);
create unique index if not exists approval_requests_one_pending on public.approval_requests (user_id, month) where status = 'pendente';

alter table public.approval_requests enable row level security;
drop policy if exists own_approvals_select on public.approval_requests;
create policy own_approvals_select on public.approval_requests for select to authenticated using (user_id = auth.uid());
drop policy if exists own_approvals_insert on public.approval_requests;
create policy own_approvals_insert on public.approval_requests for insert to authenticated
  with check (user_id = auth.uid() and status = 'pendente' and decided_at is null);
-- o dono só pode cancelar um pedido pendente (decisão é do aprovador)
drop policy if exists own_approvals_update on public.approval_requests;
create policy own_approvals_update on public.approval_requests for update to authenticated
  using (user_id = auth.uid() and status = 'pendente') with check (user_id = auth.uid() and status = 'cancelado');

-- Só envia mês fechado
create or replace function public.trg_approval_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if not exists (select 1 from month_closures c where c.user_id = new.user_id and c.month = new.month and c.status = 'fechado') then
      raise exception 'Feche o mês antes de enviar para aprovação.' using errcode = 'P0001';
    end if;
    insert into audit_log(user_id, entity, entity_id, action, new_data)
      values (new.user_id, 'approval_requests', new.month, 'envio_aprovacao',
              jsonb_build_object('id', new.id, 'approver_name', new.approver_name, 'approver_email', new.approver_email));
  elsif new.status is distinct from old.status then
    if old.status <> 'pendente' then raise exception 'Pedido já finalizado.' using errcode = 'P0001'; end if;
    insert into audit_log(user_id, entity, entity_id, action, new_data, reason)
      values (new.user_id, 'approval_requests', new.month,
              case new.status when 'aprovado' then 'aprovacao' when 'ajuste_solicitado' then 'ajuste_solicitado' else 'cancelamento_envio' end,
              jsonb_build_object('id', new.id, 'decider_name', new.decider_name), new.decision_comment);
  end if;
  return new;
end $$;
drop trigger if exists approval_guard on public.approval_requests;
create trigger approval_guard before insert or update on public.approval_requests
  for each row execute function public.trg_approval_guard();

-- Reabrir o mês cancela pedidos pendentes
create or replace function public.trg_closure_cancel_pending() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'reaberto' and old.status = 'fechado' then
    update approval_requests set status = 'cancelado', decision_comment = coalesce(decision_comment, 'Mês reaberto: ' || coalesce(new.reopen_reason, ''))
      where user_id = new.user_id and month = new.month and status = 'pendente';
  end if;
  return null;
end $$;
drop trigger if exists month_closures_cancel_pending on public.month_closures;
create trigger month_closures_cancel_pending after update on public.month_closures
  for each row execute function public.trg_closure_cancel_pending();

-- Funções públicas usadas pela página de aprovação (acesso só com o token do link)
create or replace function public.get_approval(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r approval_requests;
begin
  select * into r from approval_requests where token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex');
  if r.id is null then return null; end if;
  return jsonb_build_object('month', r.month, 'status', r.status, 'snapshot', r.snapshot, 'sent_at', r.sent_at,
    'decided_at', r.decided_at, 'decider_name', r.decider_name, 'decision_comment', r.decision_comment,
    'approver_name', r.approver_name);
end $$;

create or replace function public.decide_approval(p_token text, p_decision text, p_name text, p_comment text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r approval_requests;
begin
  if p_decision not in ('aprovado', 'ajuste_solicitado') then raise exception 'Decisão inválida.' using errcode = 'P0001'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Informe seu nome.' using errcode = 'P0001'; end if;
  if p_decision = 'ajuste_solicitado' and coalesce(trim(p_comment), '') = '' then
    raise exception 'Descreva o ajuste solicitado.' using errcode = 'P0001';
  end if;
  select * into r from approval_requests where token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex') for update;
  if r.id is null then raise exception 'Link inválido.' using errcode = 'P0001'; end if;
  if r.status <> 'pendente' then raise exception 'Este pedido já foi respondido ou cancelado.' using errcode = 'P0001'; end if;
  update approval_requests set status = p_decision, decided_at = now(), decider_name = left(trim(p_name), 120),
    decision_comment = left(nullif(trim(coalesce(p_comment, '')), ''), 2000)
    where id = r.id;
  if p_decision = 'ajuste_solicitado' then
    update month_closures set status = 'reaberto',
      reopen_reason = 'Ajuste solicitado por ' || left(trim(p_name), 120) || ': ' || left(trim(p_comment), 1500)
      where user_id = r.user_id and month = r.month and status = 'fechado';
  end if;
  return public.get_approval(p_token);
end $$;

revoke all on function public.get_approval(text) from public;
revoke all on function public.decide_approval(text, text, text, text) from public;
grant execute on function public.get_approval(text) to anon, authenticated;
grant execute on function public.decide_approval(text, text, text, text) to anon, authenticated;

do $$ begin
  begin alter publication supabase_realtime add table public.approval_requests; exception when others then null; end;
end $$;

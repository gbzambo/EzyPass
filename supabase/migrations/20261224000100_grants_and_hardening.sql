-- EzyPass: GRANTs versionados + endurecimento (DT-08, DT-11, base para RN-04)
-- Aditiva e compatível com o app atual (v0.1): o cliente continua inserindo
-- attempts/attempt_answers e atualizando study_plan_items, mas perde DELETE.
-- Faça backup antes de aplicar em produção: o passo 4 apaga linhas duplicadas.

-- 1. anon não lê nem grava nada do schema public (Supabase concede ALL por padrão)
revoke all on all tables in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;

-- 2. authenticated: mínimo necessário para o app atual
revoke all on all tables in schema public from authenticated;

grant select on public.exam_profiles, public.topics, public.topic_resources, public.questions
  to authenticated;
grant select, insert, update on public.profiles to authenticated;
grant select, insert on public.attempts to authenticated;
grant select, insert, update on public.attempt_answers to authenticated;   -- upsert precisa de update
grant select, insert, update on public.study_plan_items to authenticated;

-- 3. Guarda de billing também cobre weekly_reset_at (DT-11)
create or replace function public.guard_profile_billing()
returns trigger language plpgsql as $$
begin
  if current_user = 'authenticated' then
    if tg_op = 'INSERT' then
      new.plan := 'free';
      new.plan_expires_at := null;
      new.weekly_questions_used := 0;
      new.weekly_reset_at := null;
    elsif new.plan is distinct from old.plan
       or new.plan_expires_at is distinct from old.plan_expires_at
       or new.weekly_questions_used is distinct from old.weekly_questions_used
       or new.weekly_reset_at is distinct from old.weekly_reset_at then
      raise exception 'plan, plan_expires_at, weekly_questions_used e weekly_reset_at são gerenciados pelo servidor';
    end if;
  end if;
  return new;
end $$;

-- 4. Plano: um item por (usuário, tópico) (DT-04)
-- Mantém o item de maior progresso (concluido > em_andamento > pendente) e, no empate,
-- o de maior prioridade. Os demais são duplicatas criadas pelo bug de reinserção.
with ranked as (
  select id, row_number() over (
    partition by user_id, topic_id
    order by case status when 'concluido' then 0 when 'em_andamento' then 1 else 2 end,
             priority_score desc, id
  ) as rn
  from public.study_plan_items
)
delete from public.study_plan_items s
using ranked r
where r.id = s.id and r.rn > 1;

alter table public.study_plan_items
  add constraint study_plan_items_user_topic_key unique (user_id, topic_id);

alter table public.study_plan_items
  add column created_at timestamptz not null default now(),
  add column completed_at timestamptz;

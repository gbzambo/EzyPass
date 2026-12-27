-- RN-01: motor único no servidor.
-- Subconjunto da migration de referência da seção 3.6 (itens 1, 2 [só goal_id] e 5),
-- mais a função transacional da RN-04. NÃO move gabarito nem fecha a escrita de attempts.
-- Suba junto com o código: o índice único rejeita as inserções duplicadas do código antigo.

begin;

-- 0. Confere os nomes de coluna que o código usa. Se algo faltar, aborta sem alterar nada.
do $$
declare
  v_missing text;
  v_unfilled text;
begin
  select string_agg(format('%s.%s', r.t, r.c), ', ') into v_missing
  from (values
    ('exam_profiles','id'), ('exam_profiles','scoring_model'), ('exam_profiles','target_seconds_per_question'),
    ('topics','id'), ('topics','subject'), ('topics','subtopic'), ('topics','exam_weight'),
    ('questions','id'), ('questions','topic_id'), ('questions','difficulty_estimate'),
    ('attempts','id'), ('attempts','user_id'), ('attempts','exam_id'), ('attempts','started_at'),
    ('attempt_answers','attempt_id'), ('attempt_answers','question_id'), ('attempt_answers','is_correct'),
    ('attempt_answers','confidence'), ('attempt_answers','time_spent_seconds'),
    ('profiles','user_id'),
    ('study_plan_items','id'), ('study_plan_items','user_id'), ('study_plan_items','topic_id'),
    ('study_plan_items','priority_score'), ('study_plan_items','scheduled_week'), ('study_plan_items','status')
  ) as r(t, c)
  where not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = r.t and column_name = r.c
  );
  if v_missing is not null then
    raise exception 'Colunas esperadas e não encontradas: %', v_missing;
  end if;

  select string_agg(column_name, ', ') into v_unfilled
  from information_schema.columns
  where table_schema = 'public' and table_name = 'study_plan_items'
    and is_nullable = 'NO' and column_default is null and is_identity = 'NO'
    and column_name not in ('id','user_id','topic_id','priority_score','scheduled_week','status');
  if v_unfilled is not null then
    raise exception 'study_plan_items tem colunas obrigatórias que apply_study_plan não preenche: %', v_unfilled;
  end if;
end $$;

-- 1. Metas
create table if not exists public.goal_profiles (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references public.exam_profiles(id) on delete cascade,
  institution text not null,
  course text not null,
  campus text,
  admission_route text not null,
  quota_modality text not null default 'AC',
  competition_tier text check (competition_tier in ('moderate','high','ultra_high')),
  area_weights jsonb not null,
  min_scores jsonb not null default '{}'::jsonb,
  cutoff_score numeric,
  cutoff_year int,
  cutoff_stage text,
  keywords text[] not null default '{}',
  source_url text not null,
  verified_at date not null
);
alter table public.goal_profiles enable row level security;
drop policy if exists "catalog_read" on public.goal_profiles;
create policy "catalog_read" on public.goal_profiles
  for select to anon, authenticated using (true);
grant select on public.goal_profiles to anon, authenticated;

alter table public.profiles
  add column if not exists goal_id uuid references public.goal_profiles(id) on delete set null;

-- 2. Plano sem duplicatas e com histórico
alter table public.study_plan_items
  add column if not exists is_active boolean not null default true,
  add column if not exists source_attempt_id uuid references public.attempts(id) on delete set null,
  add column if not exists evidence_count int not null default 0,
  add column if not exists reason text,
  add column if not exists completed_at timestamptz,
  add column if not exists created_at timestamptz not null default now();

with ranked as (
  select id, row_number() over (
    partition by user_id, topic_id
    order by case status when 'concluido' then 0 when 'em_andamento' then 1 else 2 end,
             priority_score desc, id
  ) as rn
  from public.study_plan_items
  where is_active
)
update public.study_plan_items s set is_active = false
from ranked r where r.id = s.id and r.rn > 1;

create unique index if not exists study_plan_one_active_per_topic
  on public.study_plan_items (user_id, topic_id) where is_active;

-- O aluno só muda o status; score, semana e criação de itens são do servidor.
revoke insert, update, delete on public.study_plan_items from anon, authenticated;
grant update (status) on public.study_plan_items to authenticated;

-- 3. Grava o plano calculado pelo motor. Uma chamada = uma transação (RN-04).
-- p_items: [{ topic_id, score, need, evidence_count, position }]
create or replace function public.apply_study_plan(
  p_user_id uuid,
  p_attempt_id uuid,
  p_items jsonb,
  p_topics_per_week int default 3
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_kept_week int;
  v_archived int;
  v_created int;
begin
  -- Dois recálculos do mesmo aluno ao mesmo tempo entram em fila.
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));

  -- em_andamento: fica na semana em que está; só o score muda.
  update public.study_plan_items s
  set priority_score = i.score,
      evidence_count = i.evidence_count,
      source_attempt_id = p_attempt_id
  from jsonb_to_recordset(p_items) as i(topic_id uuid, score numeric, evidence_count int)
  where s.user_id = p_user_id and s.topic_id = i.topic_id
    and s.is_active and s.status = 'em_andamento';
  get diagnostics v_kept_week = row_count;

  -- pendente, ou concluido com Necessidade >= 0,60: arquiva para recriar.
  update public.study_plan_items s
  set is_active = false
  from jsonb_to_recordset(p_items) as i(topic_id uuid, need numeric)
  where s.user_id = p_user_id and s.topic_id = i.topic_id and s.is_active
    and (s.status = 'pendente' or (s.status = 'concluido' and i.need >= 0.6));
  get diagnostics v_archived = row_count;

  -- Cria os que ficaram sem item ativo. Semana provisória até a RN-03:
  -- p_topics_per_week por semana, na ordem do motor, descontando o que já está em andamento.
  insert into public.study_plan_items
    (user_id, topic_id, priority_score, evidence_count, scheduled_week, status, source_attempt_id)
  select p_user_id, i.topic_id, i.score, i.evidence_count,
         (row_number() over (order by i.position) - 1 + v_kept_week) / p_topics_per_week + 1,
         'pendente', p_attempt_id
  from jsonb_to_recordset(p_items)
    as i(topic_id uuid, score numeric, evidence_count int, position int)
  where not exists (
    select 1 from public.study_plan_items s
    where s.user_id = p_user_id and s.topic_id = i.topic_id and s.is_active
  );
  get diagnostics v_created = row_count;

  return jsonb_build_object('created', v_created, 'archived', v_archived, 'in_progress', v_kept_week);
end $$;

-- Só o servidor executa: senão o aluno gravaria o próprio score.
revoke execute on function public.apply_study_plan(uuid, uuid, jsonb, int) from public, anon, authenticated;
grant execute on function public.apply_study_plan(uuid, uuid, jsonb, int) to service_role;

-- Os GRANT não estão versionados (DT-08); garante os que o recálculo precisa.
grant usage on schema public to service_role;
grant select on public.exam_profiles, public.topics, public.questions, public.attempts,
  public.attempt_answers, public.profiles, public.goal_profiles to service_role;
grant select, insert, update on public.study_plan_items to service_role;

commit;

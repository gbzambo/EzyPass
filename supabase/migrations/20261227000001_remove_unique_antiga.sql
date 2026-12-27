-- Ajustes da RN-01 encontrados ao aplicar no banco real.
begin;

-- 1. Regra antiga, fora do schema.sql: uma linha por tópico para sempre. Impedia o histórico
--    da RN-04. study_plan_one_active_per_topic já garante um único item ATIVO por tópico.
alter table public.study_plan_items drop constraint if exists study_plan_items_user_topic_key;
drop index if exists public.study_plan_items_user_topic_key;

-- 2. Itens concluídos ficavam com o score da escala antiga.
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

  -- pendente, ou concluido com Necessidade >= 0,60: arquiva para recriar.
  update public.study_plan_items s
  set is_active = false
  from jsonb_to_recordset(p_items) as i(topic_id uuid, need numeric)
  where s.user_id = p_user_id and s.topic_id = i.topic_id and s.is_active
    and (s.status = 'pendente' or (s.status = 'concluido' and i.need >= 0.6));
  get diagnostics v_archived = row_count;

  -- O que continua ativo (em andamento, ou concluído e dominado) mantém semana e status;
  -- só score e evidência são atualizados.
  update public.study_plan_items s
  set priority_score = i.score,
      evidence_count = i.evidence_count,
      source_attempt_id = p_attempt_id
  from jsonb_to_recordset(p_items) as i(topic_id uuid, score numeric, evidence_count int)
  where s.user_id = p_user_id and s.topic_id = i.topic_id and s.is_active;

  select count(*) into v_kept_week
  from public.study_plan_items
  where user_id = p_user_id and is_active and status = 'em_andamento';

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

commit;
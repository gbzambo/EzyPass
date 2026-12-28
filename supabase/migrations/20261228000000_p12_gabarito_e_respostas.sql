-- P1.2, parte 1 de 2: gabarito em tabela privada e respostas gravadas pelo servidor (DT-09, 12, 13).
-- Rode ANTES de subir o código novo. O código antigo continua funcionando depois dela.
-- A parte 2 (20261228000001) fecha a escrita do cliente e apaga questions.correct_option.

begin;

-- 0. O gabarito do banco nunca tinha sido usado: a correção vinha do questions.json.
--    Confere o formato antes de confiar nele. Se algo falhar, aborta sem alterar nada.
do $$
declare
  v_bad text;
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'questions' and column_name = 'correct_option') then
    execute $q$
      select string_agg(format('%s (gabarito: %s)', left(statement, 40), correct_option), '; ')
      from public.questions
      where case when jsonb_typeof(options_json) = 'object'
                 then not options_json ? upper(trim(correct_option))
                 else true end
    $q$ into v_bad;
    if v_bad is not null then
      raise exception 'Questões com options_json fora do formato {"A": "..."} ou gabarito que não é uma das letras: %', v_bad;
    end if;
  end if;
end $$;

-- 1. is_active: as questões que já existem ficam ativas; as próximas nascem inativas.
--    Repetir a migration não reativa nada, porque a coluna já existe.
alter table public.questions add column if not exists is_active boolean not null default true;
alter table public.questions alter column is_active set default false;

-- 2. Gabarito: sem policy e sem grant para o cliente. Só o servidor lê.
create table if not exists public.question_keys (
  question_id uuid primary key references public.questions(id) on delete cascade,
  correct_option text not null
);
alter table public.question_keys enable row level security;
revoke all on public.question_keys from public, anon, authenticated;
grant select on public.question_keys to service_role;

do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'questions' and column_name = 'correct_option') then
    execute $q$
      insert into public.question_keys (question_id, correct_option)
      select id, upper(trim(correct_option)) from public.questions
      on conflict (question_id) do nothing
    $q$;
  end if;
end $$;

-- 3. O cliente deixa de enxergar correct_option já agora, e só vê questão ativa.
--    questions_select_public existia no banco, mas não no repositório.
revoke select on public.questions from anon, authenticated;
grant select (id, exam_id, year, topic_id, difficulty_estimate, statement, options_json, is_active)
  on public.questions to authenticated;
drop policy if exists "questions_select_public" on public.questions;
drop policy if exists "catalog_read" on public.questions;
create policy "catalog_read" on public.questions for select to authenticated using (is_active);

-- 4. Tentativa aberta: guarda quais questões o servidor escolheu, para retomar em outro aparelho.
--    question_ids nulo = tentativa anterior à P1.2.
alter table public.attempts
  add column if not exists question_ids uuid[],
  add column if not exists discarded_at timestamptz;

create unique index if not exists attempts_one_open_per_mode
  on public.attempts (user_id, mode)
  where question_ids is not null and finished_at is null and discarded_at is null;

grant insert, update on public.attempts to service_role;
grant insert on public.attempt_answers to service_role; -- sem update: resposta gravada não muda (RN-04)

-- As funções usam os códigos PTxxx, que a API do Supabase devolve como status HTTP xxx.

-- 5. Devolve a tentativa aberta do aluno ou cria uma. Nulo = nenhuma questão ativa.
--    p_discard_attempt_id: "reiniciar do zero". Só descarta aquela tentativa, então repetir
--    o pedido não apaga uma tentativa mais nova.
create or replace function public.start_diagnostic(
  p_user_id uuid,
  p_exam_id uuid,
  p_discard_attempt_id uuid default null
) returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_attempt_id uuid;
  v_question_ids uuid[];
begin
  -- Dois aparelhos abrindo ao mesmo tempo entram em fila e recebem a mesma tentativa.
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));

  update public.attempts set discarded_at = now()
  where id = p_discard_attempt_id and user_id = p_user_id
    and question_ids is not null and finished_at is null and discarded_at is null;

  select id into v_attempt_id from public.attempts
  where user_id = p_user_id and mode = 'diagnostico'
    and question_ids is not null and finished_at is null and discarded_at is null;
  if found then return v_attempt_id; end if;

  -- Até 3 por área e 12 no total. Dentro da área: primeiro as não vistas há 30 dias,
  -- depois tópicos variados, depois sorteio.
  with candidates as (
    select q.id, t.subject, q.topic_id,
           exists (
             select 1 from public.attempt_answers r
             join public.attempts a on a.id = r.attempt_id
             where r.question_id = q.id and a.user_id = p_user_id
               and a.started_at > now() - interval '30 days'
           ) as seen,
           random() as luck
    from public.questions q
    join public.topics t on t.id = q.topic_id
    join public.question_keys k on k.question_id = q.id
    where q.exam_id = p_exam_id and q.is_active
  ), by_topic as (
    select *, row_number() over (partition by topic_id order by seen, luck) as topic_turn
    from candidates
  ), by_area as (
    select *, row_number() over (partition by subject order by seen, topic_turn, luck) as area_turn
    from by_topic
  ), chosen as (
    select id, subject, area_turn from by_area
    where area_turn <= 3
    order by area_turn, luck
    limit 12
  )
  select array_agg(id order by subject, area_turn) into v_question_ids from chosen;

  if v_question_ids is null then return null; end if;

  insert into public.attempts (user_id, exam_id, mode, question_ids)
  values (p_user_id, p_exam_id, 'diagnostico', v_question_ids)
  returning id into v_attempt_id;
  return v_attempt_id;
end $$;

-- 6. Corrige e grava uma resposta. Repetir não duplica nem altera: vale a primeira.
--    Devolve as questões já respondidas, para a tela ir à próxima mesmo com dois aparelhos.
create or replace function public.record_answer(
  p_user_id uuid,
  p_attempt_id uuid,
  p_question_id uuid,
  p_selected_option text,
  p_confidence text,
  p_time_spent_seconds int
) returns uuid[]
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_attempt public.attempts;
  v_correct_option text;
begin
  select * into v_attempt from public.attempts
  where id = p_attempt_id and user_id = p_user_id
  for update;
  if not found then
    raise exception 'Tentativa não encontrada.' using errcode = 'PT404';
  end if;

  if not exists (select 1 from public.attempt_answers
                 where attempt_id = p_attempt_id and question_id = p_question_id) then
    if v_attempt.question_ids is null or v_attempt.finished_at is not null or v_attempt.discarded_at is not null then
      raise exception 'Esta tentativa já foi encerrada.' using errcode = 'PT409';
    end if;

    select k.correct_option into v_correct_option
    from public.question_keys k
    join public.questions q on q.id = k.question_id
    where k.question_id = p_question_id
      and p_question_id = any (v_attempt.question_ids)
      and q.options_json ? p_selected_option;
    if not found or p_confidence is null then
      raise exception 'Resposta inválida.' using errcode = 'PT422';
    end if;

    insert into public.attempt_answers
      (attempt_id, question_id, selected_option, is_correct, confidence, time_spent_seconds)
    values
      (p_attempt_id, p_question_id, p_selected_option, p_selected_option = v_correct_option,
       p_confidence, greatest(p_time_spent_seconds, 0));
  end if;

  return array(select question_id from public.attempt_answers where attempt_id = p_attempt_id);
end $$;

-- 7. Fecha a tentativa e devolve o placar. Repetir devolve o mesmo placar.
create or replace function public.finish_attempt(p_user_id uuid, p_attempt_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_attempt public.attempts;
begin
  -- A mesma trava de record_answer: nenhuma resposta entra no meio do fechamento.
  select * into v_attempt from public.attempts
  where id = p_attempt_id and user_id = p_user_id
  for update;
  if not found then
    raise exception 'Tentativa não encontrada.' using errcode = 'PT404';
  end if;
  if v_attempt.question_ids is null or v_attempt.discarded_at is not null then
    raise exception 'Esta tentativa já foi encerrada.' using errcode = 'PT409';
  end if;

  if v_attempt.finished_at is null then
    if exists (
      select 1 from public.questions q
      where q.id = any (v_attempt.question_ids)
        and not exists (select 1 from public.attempt_answers r
                        where r.attempt_id = p_attempt_id and r.question_id = q.id)
    ) then
      raise exception 'Ainda há questões sem resposta.' using errcode = 'PT409';
    end if;
    update public.attempts set finished_at = now() where id = p_attempt_id;
  end if;

  return (
    select jsonb_build_object(
      'total', count(*),
      'correct', count(*) filter (where is_correct),
      'guesses', count(*) filter (where confidence = 'chute'),
      'seconds', coalesce(sum(time_spent_seconds), 0))
    from public.attempt_answers where attempt_id = p_attempt_id
  );
end $$;

-- Só o servidor executa: senão o aluno passaria o user_id de outra pessoa.
revoke execute on function public.start_diagnostic(uuid, uuid, uuid) from public, anon, authenticated;
revoke execute on function public.record_answer(uuid, uuid, uuid, text, text, int) from public, anon, authenticated;
revoke execute on function public.finish_attempt(uuid, uuid) from public, anon, authenticated;
grant execute on function public.start_diagnostic(uuid, uuid, uuid) to service_role;
grant execute on function public.record_answer(uuid, uuid, uuid, text, text, int) to service_role;
grant execute on function public.finish_attempt(uuid, uuid) to service_role;

commit;

-- A API do Supabase passa a enxergar as colunas e funções novas.
notify pgrst, 'reload schema';

-- Conferência: o enunciado e a resposta certa de cada questão, por área.
select t.subject as area, q.is_active as ativa, q.exam_id as prova,
       left(q.statement, 70) as enunciado,
       k.correct_option || ': ' || (q.options_json ->> k.correct_option) as resposta_certa
from public.questions q
left join public.topics t on t.id = q.topic_id
left join public.question_keys k on k.question_id = q.id
order by 1, 4;

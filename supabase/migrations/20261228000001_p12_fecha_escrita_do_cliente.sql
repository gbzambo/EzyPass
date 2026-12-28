-- P1.2, parte 2 de 2. Rode SÓ DEPOIS que o código novo estiver no ar e testado:
-- o código antigo grava attempts pelo navegador e para de funcionar aqui.

begin;

-- 1. Tentativas e respostas: o aluno lê as próprias, só o servidor grava.
drop policy if exists "attempts_all_own" on public.attempts;
drop policy if exists "attempts_select_own" on public.attempts;
create policy "attempts_select_own" on public.attempts
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "attempt_answers_all_own" on public.attempt_answers;
drop policy if exists "attempt_answers_select_own" on public.attempt_answers;
create policy "attempt_answers_select_own" on public.attempt_answers
  for select to authenticated using (exists (
    select 1 from public.attempts a where a.id = attempt_id and a.user_id = auth.uid()));

revoke all on public.attempts, public.attempt_answers from anon, authenticated;
grant select on public.attempts, public.attempt_answers to authenticated;

-- 2. Copia o gabarito de questões criadas depois da parte 1 e apaga a coluna.
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'questions' and column_name = 'correct_option') then
    execute $q$
      insert into public.question_keys (question_id, correct_option)
      select id, upper(trim(correct_option)) from public.questions
      on conflict (question_id) do nothing
    $q$;
    alter table public.questions drop column correct_option;
  end if;
end $$;

commit;

notify pgrst, 'reload schema';

-- Conferência: as três colunas precisam ser 0.
select
  (select count(*) from public.questions q
   where not exists (select 1 from public.question_keys k where k.question_id = q.id)) as questoes_sem_gabarito,
  (select count(*) from information_schema.columns
   where table_schema = 'public' and table_name = 'questions' and column_name = 'correct_option') as coluna_antiga,
  (select count(*) from information_schema.role_table_grants
   where table_schema = 'public' and table_name in ('attempts', 'attempt_answers')
     and grantee in ('anon', 'authenticated') and privilege_type <> 'SELECT') as escritas_do_cliente;

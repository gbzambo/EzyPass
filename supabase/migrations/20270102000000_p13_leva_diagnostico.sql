-- P1.3: leva o diagnóstico feito como visitante para uma conta que já existia (DT-05, RF-01).
-- Rode ANTES de subir o código novo. O código antigo não usa esta função.
-- Quem cria conta nova não passa por aqui: o próprio visitante vira conta, com o mesmo user_id.

begin;

-- Muda o dono das tentativas concluídas. O plano não é copiado: o servidor recalcula em seguida.
-- Repetir devolve 0 e não muda nada.
create or replace function public.transfer_diagnostic(p_visitor_id uuid, p_user_id uuid)
returns int
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_moved int;
begin
  if p_visitor_id is null or p_user_id is null or p_visitor_id = p_user_id then
    raise exception 'Contas inválidas.' using errcode = 'PT422';
  end if;

  -- As mesmas travas de start_diagnostic e apply_study_plan, sempre na mesma ordem.
  perform pg_advisory_xact_lock(hashtextextended(least(p_visitor_id, p_user_id)::text, 0));
  perform pg_advisory_xact_lock(hashtextextended(greatest(p_visitor_id, p_user_id)::text, 0));

  update public.attempts set user_id = p_user_id
  where user_id = p_visitor_id and question_ids is not null
    and finished_at is not null and discarded_at is null;
  get diagnostics v_moved = row_count;
  return v_moved;
end $$;

-- Só o servidor executa, depois de conferir as duas sessões.
revoke execute on function public.transfer_diagnostic(uuid, uuid) from public, anon, authenticated;
grant execute on function public.transfer_diagnostic(uuid, uuid) to service_role;

commit;

notify pgrst, 'reload schema';

-- Conferência: cliente_executa precisa ser false e servidor_executa, true.
select has_function_privilege('authenticated', 'public.transfer_diagnostic(uuid, uuid)', 'execute') as cliente_executa,
       has_function_privilege('service_role', 'public.transfer_diagnostic(uuid, uuid)', 'execute') as servidor_executa;

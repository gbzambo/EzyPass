-- Visitantes que nunca criaram conta e não usam o app há 30 dias.
-- Não é migration: rode quando quiser, no SQL Editor. Contas com e-mail nunca entram aqui.

-- 1. Veja quantos são. Só conta, não apaga.
select count(*) as visitantes_parados
from auth.users u
where u.is_anonymous
  and u.created_at < now() - interval '30 days'
  and not exists (select 1 from auth.sessions s
                  where s.user_id = u.id and s.updated_at > now() - interval '30 days');

-- 2. Para apagar, selecione só o comando abaixo, sem os "--", e rode.
--    Apaga também tentativas, respostas e plano desses visitantes. Não dá para desfazer.
-- delete from auth.users u
-- where u.is_anonymous
--   and u.created_at < now() - interval '30 days'
--   and not exists (select 1 from auth.sessions s
--                   where s.user_id = u.id and s.updated_at > now() - interval '30 days');

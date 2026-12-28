-- Mostra a estrutura REAL do banco. Só lê: não altera nada e não mostra dados de alunos.
-- Rode no SQL Editor, copie a única célula do resultado e salve em supabase/raio-x.txt.
with itens as (
select 'coluna' as tipo, table_name as tabela, column_name as nome,
       data_type || case when is_nullable = 'NO' then ' not null' else '' end || coalesce(' default ' || column_default, '') as detalhe
  from information_schema.columns where table_schema = 'public'
union all
select 'constraint', conrelid::regclass::text, conname, pg_get_constraintdef(oid)
  from pg_constraint where connamespace = 'public'::regnamespace and conrelid <> 0
union all
select 'indice', tablename, indexname, indexdef from pg_indexes where schemaname = 'public'
union all
select 'policy', tablename, policyname,
       concat_ws(' | ', cmd, roles::text, 'using ' || regexp_replace(qual, '\s+', ' ', 'g'), 'check ' || regexp_replace(with_check, '\s+', ' ', 'g'))
  from pg_policies where schemaname = 'public'
union all
select 'grant', table_name, grantee, string_agg(privilege_type, ', ' order by privilege_type)
  from information_schema.role_table_grants
  where table_schema = 'public' and grantee in ('anon', 'authenticated', 'service_role')
  group by table_name, grantee
union all
select 'grant_coluna', table_name, grantee || '.' || column_name, string_agg(privilege_type, ', ' order by privilege_type)
  from information_schema.column_privileges
  where table_schema = 'public' and table_name = 'study_plan_items' and grantee = 'authenticated' and privilege_type = 'UPDATE'
  group by table_name, grantee, column_name
union all
select 'rls', relname, 'ativo', relrowsecurity::text
  from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'
union all
select 'trigger', event_object_table, trigger_name, action_timing || ' ' || event_manipulation
  from information_schema.triggers where trigger_schema = 'public'
union all
select 'funcao', '-', p.proname, pg_get_function_identity_arguments(p.oid)
  from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
    and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
)
select string_agg(concat_ws(' | ', tipo, tabela, nome, detalhe), E'\n' order by tipo, tabela, nome, detalhe) as raio_x
from itens;

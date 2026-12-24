# Banco de dados (Supabase)

As migrations em `migrations/` são a fonte da verdade do schema. Não edite o banco pelo painel sem criar uma migration.

| Arquivo | O que faz |
| --- | --- |
| `20261224000000_baseline.sql` | Schema v0.1, igual ao que já roda em produção |
| `20261224000100_grants_and_hardening.sql` | GRANTs mínimos, `anon` sem acesso, guarda de billing com `weekly_reset_at`, plano sem duplicatas |

## Testes

```bash
cd supabase/tests
npm ci
npm test
```

Rodam num Postgres em memória (PGlite) e verificam RLS, GRANTs, guarda de billing e deduplicação do plano. O PGlite não reproduz os GRANTs padrão do Supabase; confira-os no projeto real com a consulta abaixo.

## Aplicar em produção (uma vez)

O baseline já existe no banco, então ele é marcado como aplicado, sem rodar:

```bash
npx supabase login
npx supabase link --project-ref <seu-project-ref>
npx supabase migration repair --status applied 20261224000000
npx supabase db push        # aplica só a 20261224000100
```

Antes do `db push`: faça backup (Database > Backups, ou `npx supabase db dump -f backup.sql`). A migration de endurecimento apaga itens duplicados do plano.

Para conferir os GRANTs depois:

```sql
select grantee, table_name, string_agg(privilege_type, ', ' order by privilege_type)
from information_schema.role_table_grants
where table_schema = 'public' and grantee in ('anon', 'authenticated')
group by 1, 2 order by 1, 2;
```

// Postgres de verdade em memória (PGlite), montado como o banco real:
// schema.sql + o que o raio-x mostra e o schema.sql não tem + migrations em ordem.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

export const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (file) => readFileSync(path.join(repoRoot, 'supabase', file), 'utf8');

export const EXAM = 'e79a1e97-ea7a-40f1-b3bd-37c02ad616c9';
export const A = 'aaaaaaaa-0000-4000-8000-000000000001';
export const B = 'bbbbbbbb-0000-4000-8000-000000000002';
export const V = 'cccccccc-0000-4000-8000-000000000003'; // visitante: sessão anônima do Supabase

// O que o Supabase já traz pronto.
const SUPABASE = `
  create role anon nologin; create role authenticated nologin;
  create role service_role nologin bypassrls;
  grant usage on schema public to anon, authenticated, service_role;
  create schema auth; grant usage on schema auth to anon, authenticated, service_role;
  create table auth.users (id uuid primary key, is_anonymous boolean not null default false);
  create function auth.uid() returns uuid language sql stable as
    $$ select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid $$;
`;

// Conferido em supabase/raio-x.txt de 28/12/2026.
const FORA_DO_SCHEMA = `
  create policy "questions_select_public" on public.questions for select to anon, authenticated using (true);
  grant select on public.exam_profiles, public.topics, public.topic_resources, public.questions to authenticated;
  grant select, insert, update on public.profiles, public.attempt_answers to authenticated;
  grant select, insert on public.attempts to authenticated;
  grant select on public.study_plan_items to authenticated;
`;

export const LAST_MIGRATION = '20270102000000_p13_leva_diagnostico.sql';

export async function criarBanco({ ate = LAST_MIGRATION } = {}) {
  const pg = new PGlite();
  await pg.exec(SUPABASE);
  await pg.exec(read('schema.sql').replace('create extension if not exists pgcrypto;', ''));
  await pg.exec(FORA_DO_SCHEMA);

  // Mesma distribuição do banco atual: Matemática 4, Linguagens 2, Natureza 3, Humanas 1.
  const seed = JSON.parse(readFileSync(path.join(repoRoot, 'data/seed/questions.json'), 'utf8'));
  const areas = {
    matematica: 'Matemática', linguagens: 'Linguagens',
    ciencias_natureza: 'Ciências da Natureza', humanas: 'Ciências Humanas',
  };
  await pg.query(`insert into auth.users values ($1, false), ($2, false), ($3, true)`, [A, B, V]);
  await pg.query(`insert into public.exam_profiles (id, name, category, scoring_model) values ($1, 'ENEM', 'vestibular', 'tri_consistency')`, [EXAM]);
  for (const t of seed.topics) {
    await pg.query(`insert into public.topics (subject, subtopic) values ($1, $2)`, [areas[t.subject], t.name]);
  }
  for (const q of seed.questions) {
    const topic = seed.topics.find((t) => t.id === q.topic_id);
    await pg.query(
      `insert into public.questions (exam_id, year, topic_id, difficulty_estimate, statement, options_json, correct_option)
       select $1, $2, id, $3, $4, $5, $6 from public.topics where subtopic = $7`,
      [EXAM, q.year, q.difficulty_estimate, q.statement, q.options_json, q.correct_option, topic.name]
    );
  }

  const files = readdirSync(path.join(repoRoot, 'supabase/migrations')).filter((f) => f <= ate).sort();
  for (const f of files) await pg.exec(read(`migrations/${f}`));
  return pg;
}

export const rodarMigration = (pg, file) => pg.exec(read(`migrations/${file}`));

// Roda como a API do Supabase rodaria: com o papel e o usuário do token.
export async function como(pg, role, userId, sql, params = [], claims = {}) {
  return pg.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [
      JSON.stringify(userId ? { sub: userId, role, ...claims } : { role }),
    ]);
    await tx.exec(`set local role ${role}`);
    return (await tx.query(sql, params)).rows;
  });
}

export const servidor = (pg, sql, params) => como(pg, 'service_role', null, sql, params);
export const aluno = (pg, userId, sql, params) => como(pg, 'authenticated', userId, sql, params);
// Sem sessão nenhuma: só a chave pública.
export const semSessao = (pg, sql, params) => como(pg, 'anon', null, sql, params);
// Visitante com sessão anônima: o Supabase usa o papel authenticated, com is_anonymous no token.
export const anonimo = (pg, sql, params) =>
  como(pg, 'authenticated', V, sql, params, { is_anonymous: true });

// Aplica as migrations num Postgres em memória (PGlite) e testa RLS, GRANTs e deduplicação.
// Simula o Supabase: papéis anon/authenticated e auth.uid() lido do JWT da sessão.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { beforeEach, describe, expect, it } from 'vitest';

const MIGRATIONS_DIR = join(import.meta.dirname, '..', 'migrations');
const migrations = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();

const A = '00000000-0000-0000-0000-00000000000a';
const B = '00000000-0000-0000-0000-00000000000b';
const TOPIC = '00000000-0000-0000-0000-0000000000f1';

const SUPABASE_STUBS = `
  create role anon nologin;
  create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema public, auth to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
`;

async function freshDb({ upTo = migrations.length } = {}) {
  const db = new PGlite();
  await db.exec(SUPABASE_STUBS);
  for (const file of migrations.slice(0, upTo)) {
    const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf8')
      .replace(/create extension if not exists pgcrypto;/i, ''); // gen_random_uuid já é nativo
    await db.exec(sql);
  }
  await db.exec(`
    insert into auth.users values ('${A}'), ('${B}');
    insert into public.topics (id, subject, subtopic) values ('${TOPIC}', 'matematica', 'Porcentagem');
  `);
  return db;
}

async function as(db, role, userId, sql) {
  await db.exec(`set role ${role}; select set_config('request.jwt.claim.sub', '${userId ?? ''}', false);`);
  try {
    return await db.query(sql);
  } finally {
    await db.exec('reset role;');
  }
}

describe('migrations', () => {
  let db;
  beforeEach(async () => {
    db = await freshDb();
    await db.exec(`
      insert into public.attempts (user_id, mode) values ('${A}', 'diagnostico'), ('${B}', 'diagnostico');
      insert into public.study_plan_items (user_id, topic_id) values ('${A}', '${TOPIC}'), ('${B}', '${TOPIC}');
    `);
  });

  it('isola tentativas e plano por usuário (RLS)', async () => {
    const attempts = await as(db, 'authenticated', A, 'select user_id from public.attempts');
    const plan = await as(db, 'authenticated', A, 'select user_id from public.study_plan_items');
    expect(attempts.rows).toEqual([{ user_id: A }]);
    expect(plan.rows).toEqual([{ user_id: A }]);
  });

  it('impede gravar tentativa em nome de outro usuário', async () => {
    await expect(
      as(db, 'authenticated', A, `insert into public.attempts (user_id, mode) values ('${B}', 'diagnostico')`),
    ).rejects.toThrow(/row-level security/);
  });

  it('nega tudo ao papel anon', async () => {
    await expect(as(db, 'anon', null, 'select * from public.attempts')).rejects.toThrow(/permission denied/);
    await expect(as(db, 'anon', null, 'select * from public.questions')).rejects.toThrow(/permission denied/);
  });

  it('não deixa o usuário apagar tentativas', async () => {
    await expect(as(db, 'authenticated', A, 'delete from public.attempts')).rejects.toThrow(/permission denied/);
  });

  it('bloqueia mudança de plano e contadores pelo cliente', async () => {
    await as(db, 'authenticated', A, `insert into public.profiles (user_id) values ('${A}')`);
    await expect(
      as(db, 'authenticated', A, `update public.profiles set weekly_reset_at = now() where user_id = '${A}'`),
    ).rejects.toThrow(/gerenciados pelo servidor/);
    await expect(
      as(db, 'authenticated', A, `update public.profiles set plan = 'pro' where user_id = '${A}'`),
    ).rejects.toThrow(/gerenciados pelo servidor/);
  });

  it('impede item duplicado no plano', async () => {
    await expect(
      as(db, 'authenticated', A, `insert into public.study_plan_items (user_id, topic_id) values ('${A}', '${TOPIC}')`),
    ).rejects.toThrow(/duplicate key/);
  });
});

describe('deduplicação do plano existente', () => {
  it('mantém o item de maior progresso e apaga as duplicatas', async () => {
    const db = await freshDb({ upTo: 1 }); // só o baseline, como em produção hoje
    await db.exec(`
      insert into public.study_plan_items (user_id, topic_id, status, priority_score) values
        ('${A}', '${TOPIC}', 'pendente', 9),
        ('${A}', '${TOPIC}', 'concluido', 1),
        ('${A}', '${TOPIC}', 'em_andamento', 5),
        ('${B}', '${TOPIC}', 'pendente', 2);
    `);
    for (const file of migrations.slice(1)) {
      await db.exec(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'));
    }
    const { rows } = await db.query(
      'select user_id, status from public.study_plan_items order by user_id',
    );
    expect(rows).toEqual([
      { user_id: A, status: 'concluido' },
      { user_id: B, status: 'pendente' },
    ]);
  });
});

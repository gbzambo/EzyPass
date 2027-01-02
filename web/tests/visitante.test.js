import { beforeEach, describe, expect, it, vi } from 'vitest';

import { A, B, EXAM, LAST_MIGRATION, V, aluno, anonimo, criarBanco, rodarMigration, semSessao, servidor } from './bancoLocal.js';
import { transferDiagnostic } from '../src/lib/server/transferDiagnostic.js';
import { safeNextPath } from '../src/lib/safeNextPath.js';

const negado = (promise) => expect(promise).rejects.toMatchObject({ code: '42501' });
const linhas = async (pg, sql, params) => (await pg.query(sql, params)).rows;

async function diagnostico(pg, user, { concluir = true } = {}) {
  const [{ id }] = await servidor(pg, `select public.start_diagnostic($1, $2) as id`, [user, EXAM]);
  const [{ question_ids: ids }] = await linhas(pg, `select question_ids from public.attempts where id = $1`, [id]);
  for (const q of concluir ? ids : ids.slice(0, 1)) {
    await servidor(pg, `select public.record_answer($1, $2, $3, 'A', 'chute', 20)`, [user, id, q]);
  }
  if (concluir) await servidor(pg, `select public.finish_attempt($1, $2)`, [user, id]);
  return { id, ids };
}

async function plano(pg, user, attempt) {
  await servidor(pg, `select public.apply_study_plan($1, $2, (
    select jsonb_agg(jsonb_build_object('topic_id', id, 'score', 50, 'need', 0.5, 'evidence_count', 1, 'position', n))
    from (select id, row_number() over (order by id) as n from public.topics) t))`, [user, attempt]);
}

describe('dois alunos e um visitante anônimo', () => {
  let pg, deA, deV;

  beforeEach(async () => {
    pg = await criarBanco();
    deA = await diagnostico(pg, A, { concluir: false });
    deV = await diagnostico(pg, V, { concluir: false });
    for (const [user, { id }] of [[A, deA], [V, deV]]) {
      await plano(pg, user, id);
      await pg.query(`insert into public.profiles (user_id, target_course) values ($1, 'Curso')`, [user]);
    }
  });

  it('o visitante lê o catálogo e só os próprios dados', async () => {
    expect(await anonimo(pg, `select id from public.questions`)).toHaveLength(10);
    expect((await anonimo(pg, `select id from public.topics`)).length).toBeGreaterThan(0);
    for (const table of ['attempts', 'study_plan_items', 'profiles']) {
      const rows = await anonimo(pg, `select user_id from public.${table}`);
      expect(new Set(rows.map((r) => r.user_id))).toEqual(new Set([V]));
    }
    expect(await anonimo(pg, `select attempt_id from public.attempt_answers`)).toEqual([{ attempt_id: deV.id }]);
  });

  it('os alunos não leem nada do visitante', async () => {
    for (const table of ['attempts', 'study_plan_items', 'profiles']) {
      for (const user of [A, B]) {
        expect(await aluno(pg, user, `select 1 from public.${table} where user_id = $1`, [V])).toEqual([]);
      }
    }
    expect(await aluno(pg, A, `select 1 from public.attempt_answers where attempt_id = $1`, [deV.id])).toEqual([]);
  });

  it('o visitante não altera nada de A', async () => {
    expect(await anonimo(pg, `update public.study_plan_items set status = 'concluido' where user_id = $1 returning id`, [A])).toEqual([]);
    expect(await anonimo(pg, `update public.profiles set target_course = 'x' where user_id = $1 returning id`, [A])).toEqual([]);
    await negado(anonimo(pg, `update public.profiles set user_id = $1 where user_id = $2`, [B, V]));
    await negado(anonimo(pg, `insert into public.profiles (user_id) values ($1)`, [B]));
  });

  it('o visitante muda o status do próprio plano, e mais nada', async () => {
    expect((await anonimo(pg, `update public.study_plan_items set status = 'em_andamento' returning id`)).length).toBeGreaterThan(0);
    await negado(anonimo(pg, `update public.study_plan_items set priority_score = 100`));
    await negado(anonimo(pg, `delete from public.study_plan_items`));
    await expect(anonimo(pg, `update public.profiles set plan = 'pro'`)).rejects.toThrow(/gerenciados pelo servidor/);
    for (const { id, ids } of [deA, deV]) {
      await negado(anonimo(pg, `update public.attempts set finished_at = now() where id = $1`, [id]));
      await negado(anonimo(pg, `delete from public.attempts where id = $1`, [id]));
      await negado(anonimo(pg, `insert into public.attempt_answers (attempt_id, question_id, is_correct) values ($1, $2, true)`, [id, ids[1]]));
      await negado(anonimo(pg, `update public.attempt_answers set is_correct = true where attempt_id = $1`, [id]));
    }
  });

  it('o visitante não lê o gabarito nem chama as funções do servidor', async () => {
    await negado(anonimo(pg, `select * from public.question_keys`));
    await negado(anonimo(pg, `select public.start_diagnostic($1, $2)`, [A, EXAM]));
    await negado(anonimo(pg, `select public.record_answer($1, $2, $3, 'A', 'chute', 1)`, [V, deV.id, deV.ids[1]]));
    await negado(anonimo(pg, `select public.finish_attempt($1, $2)`, [V, deV.id]));
    await negado(anonimo(pg, `select public.apply_study_plan($1, $2, '[]')`, [V, deV.id]));
    await negado(anonimo(pg, `select public.transfer_diagnostic($1, $2)`, [A, V]));
    await negado(aluno(pg, A, `select public.transfer_diagnostic($1, $2)`, [V, A]));
  });

  it('sem sessão, ninguém lê tentativa, plano nem perfil', async () => {
    for (const table of ['attempts', 'attempt_answers', 'study_plan_items', 'profiles']) {
      await negado(semSessao(pg, `select * from public.${table}`));
    }
  });
});

describe('levar o diagnóstico para uma conta que já existe', () => {
  const levar = async (pg, de, para) =>
    (await servidor(pg, `select public.transfer_diagnostic($1, $2) as n`, [de, para]))[0].n;
  const donos = (pg) => linhas(pg, `select id, user_id from public.attempts order by id`);

  it('move só o concluído, não mexe na tentativa aberta da conta e pode ser repetido', async () => {
    const pg = await criarBanco();
    const concluida = await diagnostico(pg, V);
    const abertaV = await diagnostico(pg, V, { concluir: false });
    const abertaA = await diagnostico(pg, A, { concluir: false });
    const deB = await diagnostico(pg, B);

    expect(await levar(pg, V, A)).toBe(1);
    expect(await levar(pg, V, A)).toBe(0);

    const esperado = [[concluida, A], [abertaV, V], [abertaA, A], [deB, B]]
      .map(([t, user_id]) => ({ id: t.id, user_id }))
      .sort((a, b) => (a.id < b.id ? -1 : 1));
    expect(await donos(pg)).toEqual(esperado);
    expect(await aluno(pg, A, `select 1 from public.attempt_answers where attempt_id = $1`, [concluida.id])).toHaveLength(concluida.ids.length);
    expect(await anonimo(pg, `select 1 from public.attempts where id = $1`, [concluida.id])).toEqual([]);
  });

  it('o plano da conta mantém o que está em andamento depois de recalculado', async () => {
    const pg = await criarBanco();
    await plano(pg, A, (await diagnostico(pg, A)).id);
    const [{ id }] = await aluno(pg, A, `update public.study_plan_items set status = 'em_andamento'
      where id = (select min(id::text)::uuid from public.study_plan_items) returning id`);
    const { id: levada } = await diagnostico(pg, V);
    await levar(pg, V, A);
    await plano(pg, A, levada);
    expect(await aluno(pg, A, `select status, is_active from public.study_plan_items where id = $1`, [id]))
      .toEqual([{ status: 'em_andamento', is_active: true }]);
  });

  it('recusa a mesma conta dos dois lados', async () => {
    const pg = await criarBanco();
    await expect(levar(pg, A, A)).rejects.toMatchObject({ code: 'PT422' });
  });

  it('rodar a migration de novo não quebra', async () => {
    const pg = await criarBanco();
    await rodarMigration(pg, LAST_MIGRATION);
    await negado(aluno(pg, A, `select public.transfer_diagnostic($1, $2)`, [V, A]));
  });
});

describe('rota que leva o diagnóstico', () => {
  const conta = { id: A, is_anonymous: false };
  const dbCom = (getUser) => ({ auth: { getUser: vi.fn().mockResolvedValue(getUser) }, rpc: vi.fn() });

  it('não aceita token de conta comum no lugar do visitante', async () => {
    const db = dbCom({ data: { user: { id: B, is_anonymous: false } }, error: null });
    await expect(transferDiagnostic(db, A, { visitorToken: 't' }, conta)).rejects.toMatchObject({ code: 'PT403' });
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it('não aceita visitante como destino, token ausente nem token inválido', async () => {
    const db = dbCom({ data: { user: null }, error: { status: 403 } });
    await expect(transferDiagnostic(db, V, { visitorToken: 't' }, { id: V, is_anonymous: true })).rejects.toMatchObject({ code: 'PT403' });
    await expect(transferDiagnostic(db, A, {}, conta)).rejects.toMatchObject({ code: 'PT422' });
    await expect(transferDiagnostic(db, A, { visitorToken: 't' }, conta)).rejects.toMatchObject({ code: 'PT403' });
    expect(db.rpc).not.toHaveBeenCalled();
  });
});

describe('?next=', () => {
  it('aceita só caminho interno', () => {
    expect(safeNextPath('/plano?x=1')).toBe('/plano?x=1');
    for (const bad of [null, '', 'https://evil.com', '//evil.com', '/\\evil.com', '/\t/evil.com', 'javascript:alert(1)']) {
      expect(safeNextPath(bad)).toBe('/simulado');
    }
  });
});

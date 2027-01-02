import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

import { A, B, EXAM, aluno, criarBanco, repoRoot, rodarMigration, semSessao, servidor } from './bancoLocal.js';

const PARTE_1 = '20261228000000_p12_gabarito_e_respostas.sql';
const PARTE_2 = '20261228000001_p12_fecha_escrita_do_cliente.sql';

const abrir = async (pg, user, descartar = null) =>
  (await servidor(pg, `select public.start_diagnostic($1, $2, $3) as id`, [user, EXAM, descartar]))[0].id;
const questoes = async (pg, attempt) =>
  (await pg.query(`select question_ids from public.attempts where id = $1`, [attempt])).rows[0].question_ids;
const responder = async (pg, user, attempt, question, option = 'A', confidence = 'conviccao', time = 30) =>
  (await servidor(pg, `select public.record_answer($1, $2, $3, $4, $5, $6) as ids`,
    [user, attempt, question, option, confidence, time]))[0].ids;
const fechar = async (pg, user, attempt) =>
  (await servidor(pg, `select public.finish_attempt($1, $2) as r`, [user, attempt]))[0].r;
const contar = async (pg, sql, params) => Number((await pg.query(sql, params)).rows[0].count);
const negado = (promise) => expect(promise).rejects.toMatchObject({ code: '42501' });

describe('dois alunos, com as duas migrations', () => {
  let pg, attemptA, attemptB, questionsB;

  beforeAll(async () => {
    pg = await criarBanco();
    attemptA = await abrir(pg, A);
    attemptB = await abrir(pg, B);
    questionsB = await questoes(pg, attemptB);
    await responder(pg, A, attemptA, (await questoes(pg, attemptA))[0]);
    await responder(pg, B, attemptB, questionsB[0]);
  });

  it('cada um lê só as próprias tentativas e respostas', async () => {
    expect(await aluno(pg, A, `select id from public.attempts`)).toEqual([{ id: attemptA }]);
    expect(await aluno(pg, B, `select id from public.attempts`)).toEqual([{ id: attemptB }]);
    expect(await aluno(pg, A, `select attempt_id from public.attempt_answers`)).toEqual([{ attempt_id: attemptA }]);
  });

  it('ninguém escreve em attempts e attempt_answers pelo cliente, nem nos próprios dados', async () => {
    for (const id of [attemptA, attemptB]) {
      await negado(aluno(pg, A, `update public.attempts set finished_at = now() where id = $1`, [id]));
      await negado(aluno(pg, A, `delete from public.attempts where id = $1`, [id]));
      await negado(aluno(pg, A, `update public.attempt_answers set is_correct = true where attempt_id = $1`, [id]));
      await negado(aluno(pg, A, `delete from public.attempt_answers where attempt_id = $1`, [id]));
      await negado(aluno(pg, A, `insert into public.attempt_answers (attempt_id, question_id, is_correct) values ($1, $2, true)`, [id, questionsB[1]]));
    }
    await negado(aluno(pg, A, `insert into public.attempts (user_id, mode) values ($1, 'diagnostico')`, [A]));
  });

  it('ninguém lê o gabarito', async () => {
    await negado(aluno(pg, A, `select * from public.question_keys`));
    await negado(semSessao(pg, `select * from public.question_keys`));
    await negado(semSessao(pg, `select id from public.questions`));
    await expect(aluno(pg, A, `select correct_option from public.questions`)).rejects.toThrow();
  });

  it('o cliente não chama as funções do servidor', async () => {
    await negado(aluno(pg, A, `select public.start_diagnostic($1, $2)`, [B, EXAM]));
    await negado(aluno(pg, A, `select public.record_answer($1, $2, $3, 'A', 'chute', 1)`, [B, attemptB, questionsB[1]]));
    await negado(aluno(pg, A, `select public.finish_attempt($1, $2)`, [B, attemptB]));
  });

  it('pelo servidor, A não responde nem fecha a tentativa de B', async () => {
    await expect(responder(pg, A, attemptB, questionsB[1])).rejects.toMatchObject({ code: 'PT404' });
    await expect(fechar(pg, A, attemptB)).rejects.toMatchObject({ code: 'PT404' });
    await abrir(pg, A, attemptB); // tentar descartar a de B não tem efeito
    expect(await abrir(pg, B)).toBe(attemptB);
  });
});

describe('escolha das questões', () => {
  it('com as 10 atuais: até 3 por área, então 9', async () => {
    const pg = await criarBanco();
    const ids = await questoes(pg, await abrir(pg, A));
    const areas = (await pg.query(
      `select t.subject, count(*)::int as n from public.questions q join public.topics t on t.id = q.topic_id
       where q.id = any ($1) group by 1 order by 1`, [ids])).rows;
    expect(areas).toEqual([
      { subject: 'Ciências Humanas', n: 1 },
      { subject: 'Ciências da Natureza', n: 3 },
      { subject: 'Linguagens', n: 2 },
      { subject: 'Matemática', n: 3 },
    ].sort((a, b) => (a.subject < b.subject ? -1 : 1)));
  });

  it('com banco cheio: 12, sem inativas, preferindo as que o aluno não viu', async () => {
    const pg = await criarBanco();
    await pg.exec(`
      with novas as (
        insert into public.questions (exam_id, topic_id, statement, options_json, is_active)
        select '${EXAM}', t.id, 'nova ' || n, '{"A": "x", "B": "y"}', n <= 5
        from public.topics t, generate_series(1, 7) n returning id)
      insert into public.question_keys select id, 'A' from novas;`);

    const seen = [];
    for (let round = 0; round < 2; round += 1) {
      const attempt = await abrir(pg, A);
      const ids = await questoes(pg, attempt);
      expect(ids).toHaveLength(12);
      expect(await contar(pg, `select count(*) from public.questions where id = any ($1) and not is_active`, [ids])).toBe(0);
      expect(ids.filter((id) => seen.includes(id))).toEqual([]);
      for (const id of ids) await responder(pg, A, attempt, id);
      await fechar(pg, A, attempt);
      seen.push(...ids);
    }
  });

  it('sem questão ativa, não cria tentativa', async () => {
    const pg = await criarBanco();
    await pg.exec(`update public.questions set is_active = false`);
    expect(await abrir(pg, A)).toBeNull();
    expect(await contar(pg, `select count(*) from public.attempts`)).toBe(0);
  });
});

describe('uma resposta por vez', () => {
  it('corrige no servidor, não duplica, retoma e fecha uma vez só', async () => {
    const pg = await criarBanco();
    const attempt = await abrir(pg, A);
    const ids = await questoes(pg, attempt);
    const keys = new Map((await pg.query(`select * from public.question_keys`)).rows.map((k) => [k.question_id, k.correct_option]));
    const wrong = (id) => (keys.get(id) === 'A' ? 'B' : 'A');

    await responder(pg, A, attempt, ids[0], keys.get(ids[0]));
    // Reenvio, mesmo com outra alternativa: vale a primeira.
    expect(await responder(pg, A, attempt, ids[0], wrong(ids[0]))).toEqual([ids[0]]);
    const [saved] = (await pg.query(`select selected_option, is_correct from public.attempt_answers`)).rows;
    expect(saved).toEqual({ selected_option: keys.get(ids[0]), is_correct: true });

    // Outro aparelho abre a mesma tentativa, com as mesmas questões.
    expect(await abrir(pg, A)).toBe(attempt);
    await expect(fechar(pg, A, attempt)).rejects.toMatchObject({ code: 'PT409' });

    for (const id of ids.slice(1)) await responder(pg, A, attempt, id, wrong(id), 'chute');
    const score = await fechar(pg, A, attempt);
    expect(score).toEqual({ total: ids.length, correct: 1, guesses: ids.length - 1, seconds: 30 * ids.length });
    expect(await fechar(pg, A, attempt)).toEqual(score);

    // Resposta repetida depois do fechamento é aceita e não muda nada.
    expect(await responder(pg, A, attempt, ids[1], keys.get(ids[1]))).toHaveLength(ids.length);
    expect(await fechar(pg, A, attempt)).toEqual(score);
    expect(await abrir(pg, A)).not.toBe(attempt);
  });

  it('recusa questão de fora, alternativa inexistente e tentativa descartada', async () => {
    const pg = await criarBanco();
    const attempt = await abrir(pg, A);
    const ids = await questoes(pg, attempt);
    const { rows: [outside] } = await pg.query(`select id from public.questions where id <> all ($1)`, [ids]);
    await expect(responder(pg, A, attempt, outside.id)).rejects.toMatchObject({ code: 'PT422' });
    await expect(responder(pg, A, attempt, ids[0], 'Z')).rejects.toMatchObject({ code: 'PT422' });

    const next = await abrir(pg, A, attempt);
    expect(next).not.toBe(attempt);
    expect(await abrir(pg, A, attempt)).toBe(next); // repetir o reinício não cria outra
    await expect(responder(pg, A, attempt, ids[0])).rejects.toMatchObject({ code: 'PT409' });
  });
});

describe('migrations', () => {
  it('entre a parte 1 e a 2, o código antigo ainda grava e o gabarito já está escondido', async () => {
    const pg = await criarBanco({ ate: PARTE_1 });
    await negado(aluno(pg, A, `select correct_option from public.questions`));
    expect(await aluno(pg, A, `select id, topic_id, statement, exam_id from public.questions`)).toHaveLength(10);
    const [{ id }] = await aluno(pg, A,
      `insert into public.attempts (user_id, exam_id, mode, finished_at) values ($1, $2, 'diagnostico', now()) returning id`, [A, EXAM]);
    await aluno(pg, A, `insert into public.attempt_answers (attempt_id, question_id, is_correct)
      select $1, id, true from public.questions limit 1`, [id]);
  });

  it('rodar de novo não quebra, não reativa questão e não muda gabarito', async () => {
    const pg = await criarBanco();
    await pg.exec(`update public.questions set is_active = false where statement like 'Para f(x)%'`);
    const snapshot = async () => (await pg.query(
      `select q.id, q.is_active, k.correct_option from public.questions q join public.question_keys k on k.question_id = q.id order by 1`)).rows;
    const before = await snapshot();
    expect(before).toHaveLength(10);
    await rodarMigration(pg, PARTE_1);
    await rodarMigration(pg, PARTE_2);
    expect(await snapshot()).toEqual(before);
    await negado(aluno(pg, A, `delete from public.attempts`));
  });

  it('aborta se um gabarito do banco não for uma das alternativas', async () => {
    const pg = await criarBanco({ ate: '20261227000001_remove_unique_antiga.sql' });
    await pg.exec(`update public.questions set correct_option = 'R$ 80' where statement like 'Um produto%'`);
    await expect(rodarMigration(pg, PARTE_1)).rejects.toThrow(/Um produto/);
    await pg.exec('rollback');
    expect(await contar(pg, `select count(*) from information_schema.tables where table_name = 'question_keys'`)).toBe(0);
  });
});

it('o código do app não cita o gabarito', () => {
  const src = path.join(repoRoot, 'web/src');
  const files = readdirSync(src, { recursive: true }).filter((f) => /\.(js|json)$/.test(f));
  expect(files.filter((f) => /correct_option|question_keys/.test(readFileSync(path.join(src, f), 'utf8')))).toEqual([]);
});

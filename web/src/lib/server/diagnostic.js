// SOMENTE SERVIDOR. `db` é service_role: toda função recebe o userId do token, nunca do corpo.
// Escolha das questões, correção e fechamento ficam no banco (migration 20261228000000).

const ENEM_EXAM_ID = 'e79a1e97-ea7a-40f1-b3bd-37c02ad616c9';
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function unwrap({ data, error }) {
  if (error) throw error;
  return data;
}

function invalid(message) {
  return Object.assign(new Error(message), { code: 'PT422' });
}

function requireUuid(value, name) {
  if (typeof value !== 'string' || !UUID.test(value)) throw invalid(`${name} inválido.`);
  return value;
}

// Abre ou retoma. O retorno vai para o navegador antes da resposta do aluno:
// não inclua gabarito nem is_correct aqui.
export async function startDiagnostic(db, userId, { discardAttemptId } = {}) {
  const attemptId = unwrap(
    await db.rpc('start_diagnostic', {
      p_user_id: userId,
      p_exam_id: ENEM_EXAM_ID,
      p_discard_attempt_id: discardAttemptId ? requireUuid(discardAttemptId, 'discardAttemptId') : null,
    })
  );
  if (!attemptId) return { attemptId: null, questions: [], answeredIds: [], elapsedSeconds: 0 };

  const attempt = unwrap(
    await db
      .from('attempts')
      .select('question_ids, attempt_answers ( question_id, time_spent_seconds )')
      .eq('id', attemptId)
      .eq('user_id', userId)
      .single()
  );
  const rows = unwrap(
    await db
      .from('questions')
      .select('id, statement, options_json, difficulty_estimate, topics ( subtopic )')
      .in('id', attempt.question_ids)
  );
  const byId = new Map(rows.map((q) => [q.id, q]));

  return {
    attemptId,
    questions: attempt.question_ids
      .filter((id) => byId.has(id))
      .map((id) => {
        const q = byId.get(id);
        return {
          id,
          statement: q.statement,
          options: q.options_json,
          difficulty: q.difficulty_estimate,
          topic: q.topics?.subtopic ?? null,
        };
      }),
    answeredIds: attempt.attempt_answers.map((r) => r.question_id),
    elapsedSeconds: attempt.attempt_answers.reduce((sum, r) => sum + (r.time_spent_seconds ?? 0), 0),
  };
}

export async function recordAnswer(db, userId, body) {
  const { attemptId, questionId, selectedOption, confidence, timeSpentSeconds } = body;
  if (typeof selectedOption !== 'string') throw invalid('Alternativa inválida.');
  if (!['conviccao', 'chute', 'nao_sabia'].includes(confidence)) throw invalid('Confiança inválida.');
  const validTime = Number.isInteger(timeSpentSeconds) && timeSpentSeconds >= 0 && timeSpentSeconds < 1e6;

  const answeredIds = unwrap(
    await db.rpc('record_answer', {
      p_user_id: userId,
      p_attempt_id: requireUuid(attemptId, 'attemptId'),
      p_question_id: requireUuid(questionId, 'questionId'),
      p_selected_option: selectedOption,
      p_confidence: confidence,
      p_time_spent_seconds: validTime ? timeSpentSeconds : null,
    })
  );
  return { answeredIds };
}

export async function finishAttempt(db, userId, { attemptId }) {
  return unwrap(
    await db.rpc('finish_attempt', {
      p_user_id: userId,
      p_attempt_id: requireUuid(attemptId, 'attemptId'),
    })
  );
}

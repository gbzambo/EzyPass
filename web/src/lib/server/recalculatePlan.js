// SOMENTE SERVIDOR. Lê as respostas gravadas, roda o motor da RN-01 e grava o plano.
// `db` precisa ser um cliente Supabase com service_role: toda consulta filtra por userId.
import { calculateStudyPriorities } from '../../../../src/core/priorityEngine.js';

function unwrap({ data, error }, step) {
  if (error) throw new Error(`${step}: ${error.message}`);
  return data;
}

export async function recalculatePlan(db, userId) {
  const [attemptRows, topicRows, profile] = await Promise.all([
    db
      .from('attempts')
      .select(
        `id, exam_id, started_at,
         exam_profiles ( scoring_model, target_seconds_per_question ),
         attempt_answers ( is_correct, confidence, time_spent_seconds,
           questions ( topic_id, difficulty_estimate ) )`
      )
      .eq('user_id', userId)
      // Diagnóstico aberto ou descartado não entra. question_ids nulo: anterior à P1.2.
      .or('finished_at.not.is.null,question_ids.is.null')
      .order('started_at', { ascending: false })
      .order('id', { ascending: false })
      .then((r) => unwrap(r, 'Ler tentativas')),
    db
      .from('topics')
      .select('id, subject, subtopic, exam_weight')
      .then((r) => unwrap(r, 'Ler tópicos')),
    db
      .from('profiles')
      .select('goal_profiles ( exam_id, area_weights )')
      .eq('user_id', userId)
      .maybeSingle()
      .then((r) => unwrap(r, 'Ler meta')),
  ]);

  // Tentativa sem respostas é salvamento antigo que falhou no meio (DT-12): não conta.
  const answered = attemptRows.filter((a) => a.attempt_answers.length > 0);
  if (answered.length === 0) return { priorities: [], plan: null };

  const latest = answered[0];
  const goal = profile?.goal_profiles;

  const { priorities, missingAreas } = calculateStudyPriorities({
    topics: topicRows.map((t) => ({
      id: t.id,
      name: t.subtopic,
      area: t.subject, // mesmas chaves de goal_profiles.area_weights
      examWeight: Number(t.exam_weight),
    })),
    attempts: answered
      .filter((a) => a.exam_id === latest.exam_id)
      .map((a) => ({
        answers: a.attempt_answers.map((r) => ({
          topicId: r.questions?.topic_id,
          isCorrect: r.is_correct,
          confidence: r.confidence,
          difficulty: r.questions?.difficulty_estimate,
          timeSpentSeconds: r.time_spent_seconds,
        })),
      })),
    areaWeights: goal?.exam_id === latest.exam_id ? goal.area_weights : null,
    exam: {
      isTri: latest.exam_profiles?.scoring_model === 'tri_consistency',
      targetSeconds: latest.exam_profiles?.target_seconds_per_question ?? undefined,
    },
  });

  if (missingAreas.length > 0) {
    console.warn(`[RN-01] áreas sem peso na meta, usando o menor: ${missingAreas.join(', ')}`);
  }

  const plan = unwrap(
    await db.rpc('apply_study_plan', {
      p_user_id: userId,
      p_attempt_id: latest.id,
      p_items: priorities.map((p, position) => ({
        topic_id: p.topicId,
        score: p.score,
        need: p.need,
        evidence_count: p.evidenceCount,
        position,
      })),
    }),
    'Gravar plano'
  );

  return { priorities, plan };
}

import { supabase } from '@/lib/supabase';

export async function saveDiagnosticAttempt({
  examId = null,
  startedAt,
  finishedAt = new Date().toISOString(),
  questions,
  answers,
  reviewTopics,
  topicIdMap = {} // ex: { 'brasil-colonia': '<uuid-do-banco>' }
}) {
  if (!supabase) {
    return { ok: false, error: 'Cliente Supabase não configurado.' };
  }

  const {
    data: { user },
    error: authError
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { ok: false, error: 'Usuário não autenticado para salvar tentativa.' };
  }

  // 1. Cria a tentativa
  const { data: attempt, error: attemptError } = await supabase
    .from('attempts')
    .insert({
      user_id: user.id,
      exam_id: examId,
      mode: 'diagnostico',
      started_at: startedAt,
      finished_at: finishedAt
    })
    .select('id')
    .single();

  if (attemptError) {
    return { ok: false, error: attemptError.message };
  }

  // 2. Insere respostas (apenas questões com UUID válido no banco)
  const answerRows = answers
    .map((ans) => {
      const q = questions.find((item) => item.id === ans.questionId);
      if (!q || !q.dbId) return null;

      return {
        attempt_id: attempt.id,
        question_id: q.dbId,
        selected_option: ans.selectedOption,
        is_correct: q.correct_option === ans.selectedOption,
        time_spent_seconds: ans.timeSpentSeconds ?? null,
        confidence: ans.confidence
      };
    })
    .filter(Boolean);

  if (answerRows.length > 0) {
    const { error: answersError } = await supabase
      .from('attempt_answers')
      .upsert(answerRows, { onConflict: 'attempt_id,question_id' });

    if (answersError) {
      return { ok: false, error: answersError.message };
    }
  }

  // 3. Salva prioridades iniciais no plano de estudos
  const planRows = (reviewTopics ?? [])
    .map((topic, idx) => {
      const dbTopicId = topic.dbId ?? topicIdMap[topic.topicId];
      if (!dbTopicId) return null;

      return {
        user_id: user.id,
        topic_id: dbTopicId,
        priority_score: Number(topic.priorityScore ?? 0),
        status: 'pendente',
        scheduled_week: idx < 3 ? 1 : 2
      };
    })
    .filter(Boolean);

  if (planRows.length > 0) {
    const { error: planError } = await supabase
      .from('study_plan_items')
      .insert(planRows);

    if (planError) {
      return { ok: false, error: planError.message };
    }
  }

  return { ok: true, attemptId: attempt.id };
}
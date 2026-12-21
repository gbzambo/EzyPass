import { supabase } from '@/lib/supabase';

const TOPIC_UUID_BY_SLUG = {
  porcentagem: '89d9f003-039b-4dbb-8274-3346186033ff',
  funcao_afim: 'd60fec70-e8fb-47bb-bc8b-8e5569477485',
  interpretacao_texto: '6e587286-cc61-4918-9c41-1bd8db6f3efd',
  ecologia: 'b87ea54b-b344-46a2-aef3-745ccd2ca8d8',
  termodinamica: 'f9d70682-b354-403d-98a4-45654cf0828d',
  brasil_colonia: '237f92ae-3ade-4276-a18d-e63ffa54f1e8'
};

async function resolveQuestionUuidMap(questions, examId, questionIdMap) {
  const map = { ...questionIdMap };
  const missingQuestions = (questions ?? []).filter(
    (q) => !q?.dbId && !map[q?.id]
  );

  if (missingQuestions.length === 0) {
    return map;
  }

  let query = supabase
    .from('questions')
    .select('id, topic_id, statement');

  if (examId) {
    query = query.eq('exam_id', examId);
  }

  const { data: dbQuestions, error } = await query;
  if (error || !Array.isArray(dbQuestions)) {
    return map;
  }

  const usedDbIds = new Set(Object.values(map));

  for (const q of missingQuestions) {
    const expectedTopicUuid = TOPIC_UUID_BY_SLUG[q.topic_id];
    const match = dbQuestions.find((row) => {
      if (usedDbIds.has(row.id)) return false;
      const sameTopic = expectedTopicUuid ? row.topic_id === expectedTopicUuid : true;
      const sameStatement =
        typeof q.statement === 'string' &&
        typeof row.statement === 'string' &&
        row.statement.trim() === q.statement.trim();
      return sameTopic && sameStatement;
    });

    if (match) {
      map[q.id] = match.id;
      usedDbIds.add(match.id);
    }
  }

  return map;
}

export async function saveDiagnosticAttempt({
  examId = null,
  startedAt,
  finishedAt = new Date().toISOString(),
  questions,
  answers,
  reviewTopics,
  questionIdMap = {},
  topicIdMap = {}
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

  // 2. Resolve UUIDs reais das questões e insere respostas
  const resolvedQuestionMap = await resolveQuestionUuidMap(
    questions,
    examId,
    questionIdMap
  );

  const answerRows = (answers ?? [])
    .map((ans) => {
      const q = (questions ?? []).find((item) => item.id === ans.questionId);
      const dbQuestionId = q?.dbId ?? resolvedQuestionMap[ans.questionId];
      if (!q || !dbQuestionId) return null;

      return {
        attempt_id: attempt.id,
        question_id: dbQuestionId,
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
      const dbTopicId =
        topic.dbId ??
        topicIdMap[topic.topicId] ??
        TOPIC_UUID_BY_SLUG[topic.topicId];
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

  return {
    ok: true,
    attemptId: attempt.id,
    savedAnswersCount: answerRows.length,
    savedPlanItemsCount: planRows.length
  };
}
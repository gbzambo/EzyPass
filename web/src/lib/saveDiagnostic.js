import { supabase } from '@/lib/supabase';

const TOPIC_UUID_BY_SLUG = {
  porcentagem: '89d9f003-039b-4dbb-8274-3346186033ff',
  funcao_afim: 'd60fec70-e8fb-47bb-bc8b-8e5569477485',
  interpretacao_texto: '6e587286-cc61-4918-9c41-1bd8db6f3efd',
  ecologia: 'b87ea54b-b344-46a2-aef3-745ccd2ca8d8',
  termodinamica: 'f9d70682-b354-403d-98a4-45654cf0828d',
  brasil_colonia: '237f92ae-3ade-4276-a18d-e63ffa54f1e8'
};

function normalizeText(value) {
  return typeof value === 'string'
    ? value.replace(/\s+/g, ' ').trim().toLowerCase()
    : '';
}

async function resolveQuestionUuidMap(questions, examId, questionIdMap) {
  const map = { ...questionIdMap };
  const missingQuestions = (questions ?? []).filter(
    (q) => !q?.dbId && !map[q?.id]
  );

  if (missingQuestions.length === 0) {
    return { map, debug: { source: 'already_mapped', count: Object.keys(map).length } };
  }

  let dbQuestions = [];
  let queryError = null;

  if (examId) {
    const byExam = await supabase
      .from('questions')
      .select('id, topic_id, statement, exam_id')
      .eq('exam_id', examId);

    queryError = byExam.error;
    if (!byExam.error && Array.isArray(byExam.data) && byExam.data.length > 0) {
      dbQuestions = byExam.data;
    }
  }

  if (dbQuestions.length === 0) {
    const allRes = await supabase
      .from('questions')
      .select('id, topic_id, statement, exam_id');

    queryError = allRes.error;
    if (!allRes.error && Array.isArray(allRes.data)) {
      dbQuestions = allRes.data;
    }
  }

  if (dbQuestions.length === 0) {
    return {
      map,
      debug: {
        dbCount: 0,
        queryError: queryError?.message ?? null
      }
    };
  }

  const usedDbIds = new Set(Object.values(map));

  for (const q of missingQuestions) {
    const expectedTopicUuid = TOPIC_UUID_BY_SLUG[q.topic_id];
    const qNorm = normalizeText(q.statement);

    // 1. Match exato por topic_id + statement
    let match = dbQuestions.find((row) => {
      if (usedDbIds.has(row.id)) return false;
      const sameTopic = expectedTopicUuid ? row.topic_id === expectedTopicUuid : true;
      return sameTopic && qNorm && normalizeText(row.statement) === qNorm;
    });

    // 2. Fallback: match só por statement normalizado
    if (!match && qNorm) {
      match = dbQuestions.find((row) => {
        if (usedDbIds.has(row.id)) return false;
        return normalizeText(row.statement) === qNorm;
      });
    }

    // 3. Fallback: match por início do enunciado (primeiros 60 chars)
    if (!match && qNorm.length >= 25) {
      const prefix = qNorm.slice(0, 60);
      match = dbQuestions.find((row) => {
        if (usedDbIds.has(row.id)) return false;
        return normalizeText(row.statement).startsWith(prefix);
      });
    }

    if (match) {
      map[q.id] = match.id;
      usedDbIds.add(match.id);
    }
  }

  return {
    map,
    debug: {
      dbCount: dbQuestions.length,
      matchedCount: Object.keys(map).length,
      queryError: queryError?.message ?? null
    }
  };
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
  const { map: resolvedQuestionMap, debug } = await resolveQuestionUuidMap(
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

  if (answerRows.length === 0) {
    return {
      ok: false,
      attemptId: attempt.id,
      savedAnswersCount: 0,
      savedPlanItemsCount: 0,
      error: `Nenhuma resposta conseguiu resolver o ID da questão no banco. (questions no banco: ${debug.dbCount ?? 0}${debug.queryError ? `, erro: ${debug.queryError}` : ''})`
    };
  }

  let { error: answersError } = await supabase
    .from('attempt_answers')
    .upsert(answerRows, { onConflict: 'attempt_id,question_id' });

  if (answersError && /no unique|on conflict/i.test(answersError.message || '')) {
    const insertRes = await supabase.from('attempt_answers').insert(answerRows);
    answersError = insertRes.error;
  }

  if (answersError) {
    return {
      ok: false,
      attemptId: attempt.id,
      savedAnswersCount: 0,
      error: `Erro ao salvar respostas: ${answersError.message}`
    };
  }

  // 3. Atualiza ou insere prioridades no plano sem duplicar tópicos do usuário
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

  let savedPlanItemsCount = 0;

  if (planRows.length > 0) {
    const topicIds = planRows.map((row) => row.topic_id);

    const { data: existingItems, error: fetchError } = await supabase
      .from('study_plan_items')
      .select('id, topic_id, status')
      .eq('user_id', user.id)
      .in('topic_id', topicIds);

    if (fetchError) {
      return {
        ok: false,
        attemptId: attempt.id,
        savedAnswersCount: answerRows.length,
        error: `Erro ao consultar plano existente: ${fetchError.message}`
      };
    }

    const existingByTopic = new Map();
    for (const item of existingItems ?? []) {
      if (!existingByTopic.has(item.topic_id)) {
        existingByTopic.set(item.topic_id, item);
      }
    }

    const toInsert = [];
    const toUpdate = [];

    for (const row of planRows) {
      const existing = existingByTopic.get(row.topic_id);
      if (existing) {
        toUpdate.push({
          id: existing.id,
          priority_score: row.priority_score,
          scheduled_week: row.scheduled_week
        });
      } else {
        toInsert.push(row);
      }
    }

    if (toInsert.length > 0) {
      const { error: insertError } = await supabase
        .from('study_plan_items')
        .insert(toInsert);

      if (insertError) {
        return {
          ok: false,
          attemptId: attempt.id,
          savedAnswersCount: answerRows.length,
          error: `Erro ao salvar novos itens no plano: ${insertError.message}`
        };
      }
      savedPlanItemsCount += toInsert.length;
    }

    for (const item of toUpdate) {
      const { error: updateError } = await supabase
        .from('study_plan_items')
        .update({
          priority_score: item.priority_score,
          scheduled_week: item.scheduled_week
        })
        .eq('id', item.id)
        .eq('user_id', user.id);

      if (updateError) {
        return {
          ok: false,
          attemptId: attempt.id,
          savedAnswersCount: answerRows.length,
          error: `Erro ao atualizar item do plano: ${updateError.message}`
        };
      }
      savedPlanItemsCount += 1;
    }
  }

  return {
    ok: true,
    attemptId: attempt.id,
    savedAnswersCount: answerRows.length,
    savedPlanItemsCount
  };
}
// Motor único de prioridade (Documento Mestre, RN-01).
// Funções puras: sem banco, sem relógio, sem aleatoriedade.
// O cálculo só é executado no servidor (web/src/lib/server/recalculatePlan.js).
// As telas podem importar priorityBand e evidenceLabel, que só traduzem valores já gravados.

const NEED = {
  wrong: { conviccao: 1.0, nao_sabia: 0.85, chute: 0.8 },
  correct: { nao_sabia: 0.6, chute: 0.55, conviccao: 0.05 },
};
const SLOW_CORRECT = 0.25;
const SLOW_FACTOR = 1.5;
const TRI = { easy: 1.15, medium: 1.0, hard: 0.8 };
const PRIOR = 0.5;

export const RECENCY = Object.freeze([1, 0.5, 0.25]);
export const MIN_TOPIC_WEIGHT = 0.3;
export const BAND_CUTOFFS = Object.freeze({ alta: 45, media: 25 });

// ---------- Passo 1: necessidade de cada resposta ----------

export function answerNeed(answer, { targetSeconds = 180, isTri = false } = {}) {
  const side = answer.isCorrect ? 'correct' : 'wrong';
  let need = NEED[side][answer.confidence] ?? NEED[side].chute;

  const slow = answer.timeSpentSeconds > SLOW_FACTOR * targetSeconds;
  if (answer.isCorrect && answer.confidence === 'conviccao' && slow) need = SLOW_CORRECT;

  if (isTri && need >= 0.5) need = Math.min(1, need * (TRI[answer.difficulty] ?? 1));
  return need;
}

// ---------- Passo 2: necessidade e score do tópico ----------

// answers: respostas do tópico; attemptAge 0 = tentativa mais recente.
// topicWeight e areaWeight já normalizados entre 0 e 1.
export function topicPriority({ answers = [], topicWeight = 1, areaWeight = 1, exam = {} } = {}) {
  let sum = PRIOR;
  let total = 1;

  for (const a of answers) {
    const w = RECENCY[a.attemptAge ?? 0] ?? 0;
    sum += w * answerNeed(a, exam);
    total += w;
  }

  const need = sum / total;
  const score = 100 * need * Math.max(MIN_TOPIC_WEIGHT, topicWeight) * areaWeight;
  return { need, score: Math.round(score), evidenceCount: answers.length };
}

export function priorityBand(score) {
  if (score >= BAND_CUTOFFS.alta) return 'alta';
  if (score >= BAND_CUTOFFS.media) return 'media';
  return 'baixa';
}

// RN-02: quanta evidência sustenta a prioridade.
export function evidenceLabel(evidenceCount) {
  if (!evidenceCount) return 'Não medido';
  return evidenceCount <= 2 ? 'Indício' : 'Consistente';
}

// ---------- Recência ----------

// attempts: da mais recente para a mais antiga, cada uma com answers[].
// A idade é contada POR TÓPICO: só envelhece quando o próprio tópico volta a ser
// testado. Se fosse global, 3 listas de Ecologia zerariam a evidência de Porcentagem,
// e o 4º bloco do diagnóstico completo apagaria o 1º.
export function groupEvidence(attempts = []) {
  const byTopic = new Map();
  const attemptsSeen = new Map();

  for (const attempt of attempts) {
    const topicsHere = new Set();

    for (const answer of attempt.answers ?? []) {
      if (answer?.topicId == null) continue;
      const attemptAge = attemptsSeen.get(answer.topicId) ?? 0;
      topicsHere.add(answer.topicId);

      if (attemptAge >= RECENCY.length) continue; // peso 0: não conta como evidência
      if (!byTopic.has(answer.topicId)) byTopic.set(answer.topicId, []);
      byTopic.get(answer.topicId).push({ ...answer, attemptAge });
    }

    for (const id of topicsHere) attemptsSeen.set(id, (attemptsSeen.get(id) ?? 0) + 1);
  }

  return byTopic;
}

// ---------- Passo 3: pesos ----------

const isWeight = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0;

// Peso da área ÷ maior peso da meta. Sem meta, todas as áreas valem 1 (RF-03).
function areaWeightResolver(areaWeights, topics) {
  const entries = Object.entries(areaWeights ?? {}).filter(([, v]) => isWeight(v));
  const max = Math.max(0, ...entries.map(([, v]) => v));
  if (max === 0) return { resolve: () => 1, missingAreas: [] };

  const weights = new Map(entries);
  const areas = [...new Set(topics.map((t) => t.area))];
  const missingAreas = areas.filter((area) => !weights.has(area));

  // Nenhuma chave bate: a meta seria ignorada em silêncio (era a DT-03). Melhor falhar.
  if (areas.length > 0 && missingAreas.length === areas.length) {
    throw new Error(
      `Nenhuma área dos tópicos (${areas.join(', ')}) existe em area_weights (${[...weights.keys()].join(', ')}).`
    );
  }

  // Área esquecida no cadastro da meta: usa o menor peso declarado, e avisa.
  const min = Math.min(...weights.values());
  return { resolve: (area) => (weights.get(area) ?? min) / max, missingAreas };
}

// Peso do tópico ÷ maior peso da área. O mínimo de 0,30 é aplicado em topicPriority.
function topicWeightResolver(topics) {
  const maxByArea = new Map();
  for (const t of topics) {
    const w = isWeight(t.examWeight) ? t.examWeight : 0;
    maxByArea.set(t.area, Math.max(maxByArea.get(t.area) ?? 0, w));
  }
  return (t) => {
    const max = maxByArea.get(t.area);
    if (!max) return 1; // área inteira sem contagem: pesos iguais
    return (isWeight(t.examWeight) ? t.examWeight : 0) / max;
  };
}

// ---------- Ordem ----------

// Ordem total e reproduzível em SQL:
//   priority_score desc, evidence_count desc, topic_id asc
// Compara o score já arredondado, que é o gravado; senão /plano e resultado divergiriam.
export function comparePriorities(a, b) {
  return (
    b.score - a.score ||
    b.evidenceCount - a.evidenceCount ||
    (a.topicId < b.topicId ? -1 : a.topicId > b.topicId ? 1 : 0)
  );
}

// topics: catálogo inteiro [{ id, name, area, examWeight }], inclusive não medidos.
// attempts: da mais recente para a mais antiga (ver groupEvidence).
export function calculateStudyPriorities({ topics = [], attempts = [], areaWeights = null, exam = {} } = {}) {
  const evidence = groupEvidence(attempts);
  const topicWeightOf = topicWeightResolver(topics);
  const { resolve: areaWeightOf, missingAreas } = areaWeightResolver(areaWeights, topics);

  const priorities = topics
    .map((topic) => {
      const answers = evidence.get(topic.id) ?? [];
      const result = topicPriority({
        answers,
        topicWeight: topicWeightOf(topic),
        areaWeight: areaWeightOf(topic.area),
        exam,
      });
      return {
        topicId: topic.id,
        name: topic.name,
        area: topic.area,
        ...result,
        correctCount: answers.filter((a) => a.isCorrect).length,
        band: priorityBand(result.score),
      };
    })
    .sort(comparePriorities);

  return { priorities, missingAreas };
}

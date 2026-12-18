export const TIER_MULTIPLIERS = Object.freeze({ ultra_high: 1.3, high: 1.15, moderate: 1.0 });
export const TRI_DIFFICULTY_MULTIPLIERS = Object.freeze({ easy: 1.5, medium: 1.2, hard: 0.9 });

// Limiares sobre o score-base médio por questão (independente de pesos externos)
const CLASSIFICATION_THRESHOLDS = [
  { min: 2.5, label: 'critico' },
  { min: 1.5, label: 'atencao' },
  { min: 0.75, label: 'ajuste_fino' },
];

const round = (n) => Math.round(n * 1000) / 1000;
const positiveOr = (v, fallback) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : fallback);

export function baseScore({ isCorrect, confidence }) {
  if (!isCorrect) return confidence === 'nao_sabia' ? 4 : 3;
  return confidence === 'chute' ? 2 : 0.5;
}

function triMultiplier(answer) {
  const atRisk = !answer.isCorrect || answer.confidence === 'chute';
  if (!atRisk) return 1.0;
  return TRI_DIFFICULTY_MULTIPLIERS[answer.difficultyEstimate] ?? 1.0;
}

export function classify(avgBase) {
  return CLASSIFICATION_THRESHOLDS.find((t) => avgBase >= t.min)?.label ?? 'dominado';
}

export function calculateStudyPriorities({ examProfile = {}, competitionTier = 'moderate', answers = [] } = {}) {
  const isTri = examProfile.scoringModel === 'tri_consistency';
  const subjectWeights = examProfile.subjectWeights ?? {};
  const tierMult = TIER_MULTIPLIERS[competitionTier] ?? 1.0;
  const groups = new Map();

  for (const a of answers) {
    if (!a || a.topicId == null) continue;

    const base = baseScore(a);
    const score =
      base *
      (isTri ? triMultiplier(a) : 1.0) *
      tierMult *
      positiveOr(subjectWeights[a.subject], 1.0) *
      positiveOr(a.topicExamWeight, 1.0);

    let g = groups.get(a.topicId);
    if (!g) {
      g = {
        topicId: a.topicId,
        subject: a.subject,
        subtopic: a.subtopic,
        priorityScore: 0,
        baseSum: 0,
        stats: { total: 0, correct: 0, errors: 0, guesses: 0 },
      };
      groups.set(a.topicId, g);
    }

    g.priorityScore += score;
    g.baseSum += base;
    g.stats.total += 1;
    if (a.isCorrect) g.stats.correct += 1;
    else g.stats.errors += 1;
    if (a.confidence === 'chute') g.stats.guesses += 1;
  }

  return [...groups.values()]
    .map(({ baseSum, ...g }) => ({
      ...g,
      priorityScore: round(g.priorityScore),
      classification: classify(baseSum / g.stats.total),
    }))
    .sort((x, y) => y.priorityScore - x.priorityScore);
}
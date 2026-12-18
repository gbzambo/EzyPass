import { describe, it, expect } from 'vitest';
import { calculateStudyPriorities } from './priorityEngine.js';

const ENEM = { scoringModel: 'tri_consistency', subjectWeights: { Matematica: 1.0 } };

const answer = (overrides = {}) => ({
  topicId: 't1',
  subject: 'Matematica',
  subtopic: 'Funções',
  topicExamWeight: 1.0,
  difficultyEstimate: 'medium',
  isCorrect: false,
  confidence: 'conviccao',
  errorReasonTag: null,
  ...overrides,
});

const byId = (result) => Object.fromEntries(result.map((r) => [r.topicId, r]));

describe('calculateStudyPriorities', () => {
  it('ENEM: errar fácil sem saber pontua mais que errar difícil', () => {
    const result = byId(
      calculateStudyPriorities({
        examProfile: ENEM,
        competitionTier: 'moderate',
        answers: [
          answer({ topicId: 'easy', difficultyEstimate: 'easy', confidence: 'nao_sabia' }),
          answer({ topicId: 'hard', difficultyEstimate: 'hard', confidence: 'nao_sabia' }),
        ],
      }),
    );

    expect(result.easy.priorityScore).toBe(6); // 4 * 1.5
    expect(result.hard.priorityScore).toBe(3.6); // 4 * 0.9
    expect(result.easy.priorityScore).toBeGreaterThan(result.hard.priorityScore);
    expect(result.easy.classification).toBe('critico');
  });

  it('acerto com chute é atenção e pontua mais que acerto com convicção', () => {
    const result = byId(
      calculateStudyPriorities({
        examProfile: { scoringModel: 'classic' },
        answers: [
          answer({ topicId: 'guess', isCorrect: true, confidence: 'chute' }),
          answer({ topicId: 'sure', isCorrect: true, confidence: 'conviccao' }),
        ],
      }),
    );

    expect(result.guess.priorityScore).toBeGreaterThan(result.sure.priorityScore);
    expect(result.guess.classification).toBe('atencao');
    expect(result.sure.classification).toBe('dominado');
    expect(result.guess.stats).toEqual({ total: 1, correct: 1, errors: 0, guesses: 1 });
  });

  it('ultra_high aumenta o score em relação a moderate', () => {
    const answers = [answer({ confidence: 'nao_sabia' }), answer({ isCorrect: true, confidence: 'chute' })];
    const [moderate] = calculateStudyPriorities({ examProfile: ENEM, competitionTier: 'moderate', answers });
    const [ultra] = calculateStudyPriorities({ examProfile: ENEM, competitionTier: 'ultra_high', answers });

    expect(ultra.priorityScore).toBeGreaterThan(moderate.priorityScore);
    expect(ultra.priorityScore).toBeCloseTo(moderate.priorityScore * 1.3, 3);
  });

  it('ordena por priorityScore decrescente e agrupa por tópico', () => {
    const result = calculateStudyPriorities({
      examProfile: { scoringModel: 'classic', subjectWeights: { Fisica: 2 } },
      competitionTier: 'high',
      answers: [
        answer({ topicId: 'low', isCorrect: true, confidence: 'conviccao' }),
        answer({ topicId: 'mid', confidence: 'conviccao' }),
        answer({ topicId: 'mid', isCorrect: true, confidence: 'chute' }),
        answer({ topicId: 'top', subject: 'Fisica', confidence: 'nao_sabia', topicExamWeight: 1.5 }),
      ],
    });

    expect(result.map((r) => r.topicId)).toEqual(['top', 'mid', 'low']);
    for (let i = 1; i < result.length; i++) {
      expect(result[i - 1].priorityScore).toBeGreaterThanOrEqual(result[i].priorityScore);
    }
    expect(result.find((r) => r.topicId === 'mid').stats).toEqual({ total: 2, correct: 1, errors: 1, guesses: 1 });
  });
});
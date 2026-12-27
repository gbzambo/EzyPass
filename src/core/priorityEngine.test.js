import { describe, expect, it } from 'vitest';

import {
  answerNeed,
  calculateStudyPriorities,
  evidenceLabel,
  groupEvidence,
  priorityBand,
  topicPriority,
} from './priorityEngine.js';

const ENEM = { targetSeconds: 180, isTri: true };
const near = (actual, expected) => expect(actual).toBeCloseTo(expected, 9);

const ans = (topicId, isCorrect, confidence, difficulty = 'medium', timeSpentSeconds = 60) => ({
  topicId, isCorrect, confidence, difficulty, timeSpentSeconds,
});
const topic = (id, area = 'matematica', examWeight = 1) => ({ id, name: id, area, examWeight });
const ids = (result) => result.priorities.map((p) => p.topicId);
const byId = (result, id) => result.priorities.find((p) => p.topicId === id);

describe('RN-01 passo 1: necessidade da resposta', () => {
  it('segue a tabela de acerto x confiança', () => {
    const table = [
      [false, 'conviccao', 1.0], [false, 'nao_sabia', 0.85], [false, 'chute', 0.8],
      [true, 'nao_sabia', 0.6], [true, 'chute', 0.55], [true, 'conviccao', 0.05],
    ];
    for (const [ok, conf, expected] of table) near(answerNeed(ans('t', ok, conf)), expected);
  });

  it('lento é estritamente acima de 1,5x o alvo e só pesa em acerto com convicção', () => {
    near(answerNeed(ans('t', true, 'conviccao', 'medium', 270), ENEM), 0.05);
    near(answerNeed(ans('t', true, 'conviccao', 'medium', 271), ENEM), 0.25);
    near(answerNeed(ans('t', true, 'chute', 'medium', 999), ENEM), 0.55);
    near(answerNeed(ans('t', false, 'chute', 'medium', 999), ENEM), 0.8);
  });

  it('dificuldade só ajusta em prova TRI, a partir de 0,50, com teto 1', () => {
    near(answerNeed(ans('t', false, 'chute', 'hard'), ENEM), 0.64);
    near(answerNeed(ans('t', false, 'chute', 'hard'), { isTri: false }), 0.8);
    near(answerNeed(ans('t', false, 'conviccao', 'easy'), ENEM), 1);
    near(answerNeed(ans('t', true, 'conviccao', 'hard'), ENEM), 0.05);
  });

  it('confiança desconhecida é tratada como chute', () => {
    near(answerNeed(ans('t', false, undefined)), 0.8);
  });
});

describe('RN-01: tabela de exemplo do documento (Medicina, Enem-USP)', () => {
  const topics = [
    topic('ecologia', 'ciencias_natureza', 10),
    topic('termodinamica', 'ciencias_natureza', 7),
    topic('porcentagem', 'matematica', 10),
    topic('brasil_colonia', 'ciencias_humanas', 6),
    topic('humanas_topo', 'ciencias_humanas', 10),
    topic('interpretacao', 'linguagens', 10),
  ];
  const attempts = [{
    answers: [
      ans('ecologia', false, 'nao_sabia', 'medium'), ans('ecologia', false, 'chute', 'hard'),
      ans('porcentagem', false, 'conviccao', 'easy'), ans('porcentagem', true, 'chute', 'medium'),
      ans('brasil_colonia', false, 'nao_sabia', 'medium'),
      ans('termodinamica', true, 'conviccao', 'medium', 300),
      ans('interpretacao', true, 'conviccao'), ans('interpretacao', true, 'conviccao'),
    ],
  }];
  const areaWeights = { ciencias_natureza: 3, matematica: 2, ciencias_humanas: 2, linguagens: 2, redacao: 2 };
  const result = calculateStudyPriorities({ topics, attempts, areaWeights, exam: ENEM });

  for (const [id, need, score, band] of [
    ['ecologia', 0.663, 66, 'alta'], ['porcentagem', 0.683, 46, 'alta'],
    ['brasil_colonia', 0.675, 27, 'media'], ['termodinamica', 0.375, 26, 'media'],
    ['interpretacao', 0.2, 13, 'baixa'],
  ]) {
    it(`${id}: ${score} (${band})`, () => {
      const p = byId(result, id);
      expect(Number(p.need.toFixed(3))).toBe(need);
      expect(p.score).toBe(score);
      expect(p.band).toBe(band);
    });
  }
});

describe('inversões', () => {
  const one = (isCorrect, confidence, difficulty) =>
    topicPriority({ answers: [ans('t', isCorrect, confidence, difficulty)], exam: ENEM }).score;

  it('DT-02: erro com convicção vem antes de "não sabia"', () => {
    const r = calculateStudyPriorities({
      topics: [topic('a_nao_sabia'), topic('b_conviccao')],
      attempts: [{ answers: [ans('a_nao_sabia', false, 'nao_sabia'), ans('b_conviccao', false, 'conviccao')] }],
      exam: ENEM,
    });
    expect(ids(r)).toEqual(['b_conviccao', 'a_nao_sabia']);
  });

  it('a TRI pode inverter: "não sabia" em fácil passa erro convicto em difícil', () => {
    expect(one(false, 'nao_sabia', 'easy')).toBeGreaterThan(one(false, 'conviccao', 'hard'));
  });

  it('DT-03: trocar a meta inverte a ordem com as mesmas respostas', () => {
    const base = {
      topics: [topic('ecologia', 'ciencias_natureza'), topic('porcentagem', 'matematica')],
      attempts: [{ answers: [ans('ecologia', false, 'chute'), ans('porcentagem', false, 'chute')] }],
      exam: ENEM,
    };
    const med = calculateStudyPriorities({ ...base, areaWeights: { ciencias_natureza: 3, matematica: 2 } });
    const eng = calculateStudyPriorities({ ...base, areaWeights: { ciencias_natureza: 2, matematica: 3 } });
    expect(ids(med)).toEqual(['ecologia', 'porcentagem']);
    expect(ids(eng)).toEqual(['porcentagem', 'ecologia']);
  });

  it('muitas questões não inflam o score: vale a média, não a soma', () => {
    const r = calculateStudyPriorities({
      topics: [topic('a_dominado'), topic('b_errado')],
      attempts: [{
        answers: [
          ...Array.from({ length: 10 }, () => ans('a_dominado', true, 'conviccao')),
          ans('b_errado', false, 'conviccao'),
        ],
      }],
      exam: ENEM,
    });
    expect(ids(r)).toEqual(['b_errado', 'a_dominado']);
  });
});

describe('empates', () => {
  it('mesmo score: mais evidência primeiro, depois topicId', () => {
    // c_medido: necessidade 0,52 x peso 0,96 = 50, igual ao não medido com peso 1.
    const attempts = [{
      answers: [
        ans('c_medido', false, 'conviccao'), ans('c_medido', false, 'conviccao'),
        ans('c_medido', true, 'conviccao'), ans('c_medido', true, 'conviccao'),
      ],
    }];
    const topics = [
      topic('b_sem_dado', 'x', 1), topic('a_sem_dado', 'x', 1),
      topic('c_medido', 'y', 96), topic('y_topo', 'y', 100),
    ];
    const r = calculateStudyPriorities({ topics, attempts, exam: ENEM });
    expect(r.priorities.map((p) => p.score)).toEqual([50, 50, 50, 50]);
    expect(ids(r)).toEqual(['c_medido', 'a_sem_dado', 'b_sem_dado', 'y_topo']);
  });

  it('a ordem de entrada não muda o resultado', () => {
    const topics = ['d', 'b', 'a', 'c'].map((id) => topic(id));
    const forward = calculateStudyPriorities({ topics, exam: ENEM });
    const backward = calculateStudyPriorities({ topics: [...topics].reverse(), exam: ENEM });
    expect(ids(forward)).toEqual(['a', 'b', 'c', 'd']);
    expect(forward).toEqual(backward);
  });
});

describe('ausência de evidência', () => {
  it('tópico não medido recebe necessidade 0,5 e entra na lista', () => {
    const r = calculateStudyPriorities({ topics: [topic('t')], exam: ENEM });
    expect(r.priorities[0]).toEqual({
      topicId: 't', name: 't', area: 'matematica', need: 0.5, score: 50,
      evidenceCount: 0, correctCount: 0, band: 'alta',
    });
  });

  it('fica entre o errado e o dominado', () => {
    const r = calculateStudyPriorities({
      topics: [topic('dominado'), topic('errado'), topic('sem_dado')],
      attempts: [{ answers: [ans('dominado', true, 'conviccao'), ans('errado', false, 'chute')] }],
      exam: ENEM,
    });
    expect(ids(r)).toEqual(['errado', 'sem_dado', 'dominado']);
  });

  it('entradas vazias não quebram', () => {
    expect(calculateStudyPriorities()).toEqual({ priorities: [], missingAreas: [] });
    expect(topicPriority().need).toBe(0.5);
  });

  it('rótulos de evidência (RN-02)', () => {
    expect([0, 1, 2, 3].map(evidenceLabel)).toEqual(['Não medido', 'Indício', 'Indício', 'Consistente']);
  });
});

describe('recência', () => {
  it('pesa 1; 0,5; 0,25 e ignora a 4ª tentativa em diante', () => {
    const wrong = { answers: [ans('t', false, 'conviccao')] };
    const right = { answers: [ans('t', true, 'conviccao')] };
    const need = (attempts) => {
      const answers = groupEvidence(attempts).get('t');
      return topicPriority({ answers, exam: ENEM });
    };
    near(need([right, wrong]).need, (0.5 + 0.05 + 0.5) / 2.5);
    near(need([right, right, wrong]).need, (0.5 + 0.05 + 0.025 + 0.25) / 2.75);
    const withOld = need([right, right, right, wrong]);
    near(withOld.need, (0.5 + 0.05 + 0.025 + 0.0125) / 2.75);
    expect(withOld.evidenceCount).toBe(3);
  });

  it('é por tópico: tentativas de outro tópico não envelhecem a evidência', () => {
    const attempts = [
      ...Array.from({ length: 4 }, () => ({ answers: [ans('ecologia', true, 'conviccao')] })),
      { answers: [ans('porcentagem', false, 'conviccao')] },
    ];
    expect(groupEvidence(attempts).get('porcentagem')[0].attemptAge).toBe(0);
  });
});

describe('pesos', () => {
  it('peso de tópico tem mínimo de 0,30', () => {
    const r = calculateStudyPriorities({ topics: [topic('raro', 'm', 1), topic('comum', 'm', 100)], exam: ENEM });
    expect(byId(r, 'raro').score).toBe(15);
    expect(byId(r, 'comum').score).toBe(50);
  });

  it('sem meta, as áreas pesam igual', () => {
    for (const areaWeights of [null, {}]) {
      const r = calculateStudyPriorities({ topics: [topic('a', 'x'), topic('b', 'y')], areaWeights });
      expect(r.priorities.map((p) => p.score)).toEqual([50, 50]);
    }
  });

  it('área esquecida na meta usa o menor peso e é avisada', () => {
    const r = calculateStudyPriorities({
      topics: [topic('a', 'natureza'), topic('b', 'humanas')],
      areaWeights: { natureza: 3, matematica: 1.5 },
    });
    expect(byId(r, 'b').score).toBe(25);
    expect(r.missingAreas).toEqual(['humanas']);
  });

  it('falha se nenhuma área bater com a meta', () => {
    expect(() => calculateStudyPriorities({ topics: [topic('a', 'Natureza')], areaWeights: { ciencias_natureza: 3 } })).toThrow(/Nenhuma área/);
  });
});

describe('faixas 45/25', () => {
  it('cortes são inclusivos', () => {
    expect([45, 44, 25, 24].map(priorityBand)).toEqual(['alta', 'media', 'media', 'baixa']);
  });
});

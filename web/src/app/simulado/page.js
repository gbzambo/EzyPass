'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';

import seed from '@/data/questions.json';
import { saveDiagnosticAttempt } from '@/lib/saveDiagnostic';
import {
  clearSimuladoDraft,
  loadSimuladoDraft,
  saveSimuladoDraft
} from '@/lib/simuladoDraft';

// ============================================
// EzyPass - Simulado Diagnóstico
// ============================================

const EXAM_ID = 'e79a1e97-ea7a-40f1-b3bd-37c02ad616c9';
const QUESTIONS = seed.questions ?? [];
const TOPICS = seed.topics ?? [];

const CONFIDENCE_OPTIONS = [
  {
    value: 'conviccao',
    label: 'Tenho convicção',
    description: 'Respondi com segurança.'
  },
  {
    value: 'chute',
    label: 'Foi um chute',
    description: 'Escolhi sem ter certeza.'
  },
  {
    value: 'nao_sabia',
    label: 'Não sabia',
    description: 'Não conhecia o conteúdo.'
  }
];

const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E'];

// ============================================
// Utilitários
// ============================================

function formatTime(seconds) {
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;

  return [
    String(minutes).padStart(2, '0'),
    String(remainingSeconds).padStart(2, '0')
  ].join(':');
}

function calculateResults(questions, answers, topics) {
  const total = questions.length;

  const correct = answers.filter((answer) => {
    const question = questions.find(
      (item) => item.id === answer.questionId
    );

    return question?.correct_option === answer.selectedOption;
  }).length;

  const guesses = answers.filter(
    (answer) => answer.confidence === 'chute'
  ).length;

  const guessRate = total > 0
    ? Math.round((guesses / total) * 100)
    : 0;

  const accuracy = total > 0
    ? Math.round((correct / total) * 100)
    : 0;

  const topicMap = new Map();

  for (const question of questions) {
    const answer = answers.find(
      (item) => item.questionId === question.id
    );

    if (!answer) continue;

    const isCorrect =
      answer.selectedOption === question.correct_option;

    let priority = 0;

    if (!isCorrect && answer.confidence === 'conviccao') {
      priority = 4;
    } else if (answer.confidence === 'nao_sabia') {
      priority = 3;
    } else if (!isCorrect && answer.confidence === 'chute') {
      priority = 2;
    } else if (isCorrect && answer.confidence === 'chute') {
      priority = 1;
    }

    const previous = topicMap.get(question.topic_id) ?? {
      topicId: question.topic_id,
      score: 0,
      total: 0,
      correct: 0
    };

    topicMap.set(question.topic_id, {
      ...previous,
      score: previous.score + priority,
      total: previous.total + 1,
      correct: previous.correct + Number(isCorrect)
    });
  }

  const reviewTopics = Array.from(topicMap.values())
    .map((item) => {
      const topic = topics.find(
        (topic) => topic.id === item.topicId
      );

      return {
        ...item,
        name: topic?.name ?? item.topicId,
        priorityScore: item.score / item.total
      };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => {
      return (
        b.priorityScore - a.priorityScore ||
        b.score - a.score ||
        a.name.localeCompare(b.name)
      );
    });

  return {
    total,
    correct,
    incorrect: total - correct,
    accuracy,
    guesses,
    guessRate,
    reviewTopics
  };
}

// ============================================
// Componentes auxiliares
// ============================================

function Card({ children, className = '' }) {
  return (
    <div
      className={`
        rounded-2xl
        border border-zinc-300
        bg-white
        p-6
        text-zinc-950
        shadow-sm
        ${className}
      `}
    >
      {children}
    </div>
  );
}

function PrimaryButton({
  children,
  disabled = false,
  onClick,
  className = ''
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`
        rounded-xl
        bg-zinc-950
        px-6 py-3
        font-semibold
        text-white
        transition
        hover:bg-zinc-800
        disabled:cursor-not-allowed
        disabled:opacity-40
        ${className}
      `}
    >
      {children}
    </button>
  );
}

function SecondaryButton({ children, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="
        rounded-xl
        border border-zinc-400
        bg-white
        px-5 py-3
        font-medium
        text-zinc-950
        transition
        hover:bg-zinc-100
      "
    >
      {children}
    </button>
  );
}

// ============================================
// Página principal
// ============================================

export default function SimuladoPage() {
  const router = useRouter();

  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedOption, setSelectedOption] = useState(null);
  const [confidence, setConfidence] = useState(null);
  const [answers, setAnswers] = useState([]);
  const [seconds, setSeconds] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [isFinished, setIsFinished] = useState(false);

  const [startedAt, setStartedAt] = useState(null);
  const [questionStartedAt, setQuestionStartedAt] = useState(null);
  const [draftHydrated, setDraftHydrated] = useState(false);
  const [restoredNotice, setRestoredNotice] = useState(false);

  const [saveStatus, setSaveStatus] = useState('idle');
  const [saveError, setSaveError] = useState('');
  const [savedCounts, setSavedCounts] = useState({ answers: 0, plan: 0 });
  const savedAttemptRef = useRef(null);

  // Hidrata rascunho do localStorage no mount (evita reset no F5)
  useEffect(() => {
    const nowIso = new Date().toISOString();
    const draft = loadSimuladoDraft(EXAM_ID);

    if (draft && draft.answers.length > 0) {
      const safeIndex = Math.min(
        Math.max(draft.currentIndex, 0),
        Math.max(QUESTIONS.length - 1, 0)
      );

      setStartedAt(draft.startedAt || nowIso);
      setCurrentIndex(safeIndex);
      setAnswers(draft.answers);
      setSeconds(draft.elapsedSeconds);
      setIsPaused(draft.isPaused);
      setQuestionStartedAt(Date.now());
      setRestoredNotice(true);
    } else {
      setStartedAt((prev) => prev ?? nowIso);
      setQuestionStartedAt((prev) => prev ?? Date.now());
    }

    setDraftHydrated(true);
  }, []);

  // Cronômetro efetivo
  useEffect(() => {
    if (!draftHydrated || isPaused || isFinished) return;

    const interval = setInterval(() => {
      setSeconds((previous) => previous + 1);
    }, 1000);

    return () => clearInterval(interval);
  }, [draftHydrated, isPaused, isFinished]);

  // Auto-save do rascunho no localStorage
  useEffect(() => {
    if (!draftHydrated || isFinished) return;

    saveSimuladoDraft(EXAM_ID, {
      startedAt,
      currentIndex,
      answers,
      elapsedSeconds: seconds,
      isPaused,
      completed: false
    });
  }, [
    draftHydrated,
    isFinished,
    startedAt,
    currentIndex,
    answers,
    seconds,
    isPaused
  ]);

  const totalQuestions = QUESTIONS.length;
  const question = QUESTIONS[currentIndex];

  const progress = totalQuestions > 0
    ? ((currentIndex + 1) / totalQuestions) * 100
    : 0;

  const canAdvance =
    selectedOption !== null &&
    confidence !== null &&
    !isPaused;

  const results = useMemo(() => {
    if (!isFinished) return null;

    return calculateResults(
      QUESTIONS,
      answers,
      TOPICS
    );
  }, [answers, isFinished]);

  // Salva diagnóstico no Supabase ao finalizar
  useEffect(() => {
    if (!isFinished || !results) return;
    if (savedAttemptRef.current) return;

    savedAttemptRef.current = 'in_flight';
    setSaveStatus('saving');
    setSaveError('');

    const finishedAt = new Date().toISOString();
    const effectiveStartedAt = startedAt ?? finishedAt;

    saveDiagnosticAttempt({
      examId: EXAM_ID,
      startedAt: effectiveStartedAt,
      finishedAt,
      questions: QUESTIONS,
      answers,
      reviewTopics: results.reviewTopics
    })
      .then((res) => {
        if (res?.ok) {
          savedAttemptRef.current = res.attemptId ?? 'saved';
          setSavedCounts({
            answers: res.savedAnswersCount ?? 0,
            plan: res.savedPlanItemsCount ?? 0
          });
          setSaveStatus('saved');
          clearSimuladoDraft(EXAM_ID);
        } else {
          savedAttemptRef.current = null;
          setSaveStatus('error');
          setSaveError(res?.error ?? 'Não foi possível salvar o diagnóstico.');
        }
      })
      .catch((err) => {
        savedAttemptRef.current = null;
        setSaveStatus('error');
        setSaveError(err?.message ?? 'Erro inesperado ao salvar.');
      });
  }, [isFinished, results, startedAt, answers]);

  function handleNext() {
    if (!canAdvance || !question) return;

    const baseTime = questionStartedAt ?? Date.now();
    const timeSpentSeconds = Math.max(
      0,
      Math.round((Date.now() - baseTime) / 1000)
    );

    const answer = {
      questionId: question.id,
      topicId: question.topic_id,
      selectedOption,
      confidence,
      timeSpentSeconds
    };

    const updatedAnswers = [...answers, answer];

    setAnswers(updatedAnswers);
    setSelectedOption(null);
    setConfidence(null);
    setRestoredNotice(false);

    if (currentIndex + 1 >= totalQuestions) {
      setIsFinished(true);
    } else {
      setCurrentIndex((previous) => previous + 1);
      setQuestionStartedAt(Date.now());
    }
  }

  function handleRestart() {
    const now = new Date().toISOString();
    clearSimuladoDraft(EXAM_ID);
    savedAttemptRef.current = null;
    setStartedAt(now);
    setQuestionStartedAt(Date.now());
    setRestoredNotice(false);
    setSaveStatus('idle');
    setSaveError('');
    setSavedCounts({ answers: 0, plan: 0 });
    setCurrentIndex(0);
    setSelectedOption(null);
    setConfidence(null);
    setAnswers([]);
    setSeconds(0);
    setIsPaused(false);
    setIsFinished(false);
  }

  if (totalQuestions === 0 || !question) {
    return (
      <main className="min-h-screen bg-zinc-100 p-6 text-zinc-950">
        <div className="mx-auto max-w-3xl">
          <Card>
            <h1 className="text-2xl font-bold text-zinc-950">
              Simulado indisponível
            </h1>

            <p className="mt-3 text-zinc-700">
              Nenhuma questão foi encontrada no banco de questões.
            </p>
          </Card>
        </div>
      </main>
    );
  }

  if (isFinished && results) {
    const isAuthError = /não autenticado/i.test(saveError);

    return (
      <main className="min-h-screen bg-zinc-100 px-4 py-10 text-zinc-950">
        <div className="mx-auto max-w-4xl space-y-8">
          <header>
            <span className="text-sm font-bold tracking-widest text-zinc-600">
              EZYPASS
            </span>

            <h1 className="mt-3 text-4xl font-bold tracking-tight text-zinc-950">
              Diagnóstico concluído.
            </h1>

            <p className="mt-3 text-zinc-700">
              Veja seu desempenho e descubra onde concentrar
              seus próximos estudos.
            </p>
          </header>

          {saveStatus === 'saving' && (
            <div className="rounded-xl border border-zinc-300 bg-white px-4 py-3 text-sm text-zinc-700">
              Salvando diagnóstico no seu histórico...
            </div>
          )}

          {saveStatus === 'saved' && (
            <div className="flex flex-col gap-3 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-950 sm:flex-row sm:items-center sm:justify-between">
              <span>
                Diagnóstico salvo no Supabase ({savedCounts.answers} respostas,{' '}
                {savedCounts.plan} itens no plano).
              </span>
              <button
                type="button"
                onClick={() => router.push('/dashboard')}
                className="rounded-lg bg-zinc-950 px-4 py-2 text-xs font-semibold text-white hover:bg-zinc-800"
              >
                Ir para o dashboard
              </button>
            </div>
          )}

          {saveStatus === 'error' && (
            <div className="flex flex-col gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 sm:flex-row sm:items-center sm:justify-between">
              <span>
                Não foi possível salvar no banco: {saveError}
                {isAuthError ? ' Seu progresso ficou salvo neste navegador.' : ''}
              </span>
              {isAuthError && (
                <button
                  type="button"
                  onClick={() => router.push('/login?next=/simulado')}
                  className="rounded-lg bg-zinc-950 px-4 py-2 text-xs font-semibold text-white hover:bg-zinc-800"
                >
                  Fazer login
                </button>
              )}
            </div>
          )}

          <section className="grid gap-4 sm:grid-cols-3">
            <Card>
              <p className="text-sm font-medium text-zinc-600">
                Acertos
              </p>

              <p className="mt-2 text-4xl font-bold text-zinc-950">
                {results.correct}
                <span className="text-xl text-zinc-500">
                  /{results.total}
                </span>
              </p>
            </Card>

            <Card>
              <p className="text-sm font-medium text-zinc-600">
                Aproveitamento
              </p>

              <p className="mt-2 text-4xl font-bold text-zinc-950">
                {results.accuracy}%
              </p>
            </Card>

            <Card>
              <p className="text-sm font-medium text-zinc-600">
                Taxa de chute
              </p>

              <p className="mt-2 text-4xl font-bold text-zinc-950">
                {results.guessRate}%
              </p>
            </Card>
          </section>

          <Card>
            <div className="mb-6">
              <h2 className="text-2xl font-bold text-zinc-950">
                Prioridades de revisão
              </h2>

              <p className="mt-2 text-sm text-zinc-600">
                Os tópicos são priorizados considerando
                erros e confiança nas respostas.
              </p>
            </div>

            {results.reviewTopics.length === 0 ? (
              <div className="rounded-xl bg-emerald-50 p-5">
                <p className="font-semibold text-emerald-950">
                  Excelente resultado!
                </p>

                <p className="mt-1 text-sm text-emerald-900">
                  Nenhum tópico apresentou necessidade
                  imediata de revisão.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {results.reviewTopics.map((topic, index) => (
                  <div
                    key={topic.topicId}
                    className="
                      flex items-center justify-between
                      gap-4 rounded-xl
                      border border-zinc-200 bg-white p-4
                    "
                  >
                    <div className="flex items-center gap-4">
                      <div
                        className="
                          flex h-10 w-10 items-center justify-center
                          rounded-lg bg-zinc-950
                          font-bold text-white
                        "
                      >
                        {index + 1}
                      </div>

                      <div>
                        <h3 className="font-semibold text-zinc-950">
                          {topic.name}
                        </h3>

                        <p className="text-sm text-zinc-600">
                          {topic.correct} de {topic.total} acertos
                        </p>
                      </div>
                    </div>

                    <span
                      className={`
                        rounded-full px-3 py-1
                        text-xs font-bold
                        ${
                          topic.priorityScore >= 3
                            ? 'bg-red-100 text-red-900'
                            : topic.priorityScore >= 2
                              ? 'bg-amber-100 text-amber-950'
                              : 'bg-zinc-200 text-zinc-900'
                        }
                      `}
                    >
                      {topic.priorityScore >= 3
                        ? 'Alta prioridade'
                        : topic.priorityScore >= 2
                          ? 'Média prioridade'
                          : 'Baixa prioridade'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card>
            <h2 className="text-xl font-bold text-zinc-950">
              Tempo total
            </h2>

            <p className="mt-2 text-3xl font-bold text-zinc-950">
              {formatTime(seconds)}
            </p>

            <p className="mt-2 text-sm text-zinc-600">
              Tempo efetivo do simulado, sem contar as pausas.
            </p>
          </Card>

          <PrimaryButton
            onClick={handleRestart}
            className="w-full"
          >
            Refazer diagnóstico
          </PrimaryButton>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-zinc-100 px-4 py-8 text-zinc-950">
      <div className="mx-auto max-w-4xl space-y-6">
        <header className="flex items-center justify-between gap-4">
          <div>
            <span className="text-sm font-bold tracking-widest text-zinc-600">
              EZYPASS
            </span>

            <h1 className="mt-2 text-2xl font-bold tracking-tight text-zinc-950">
              Simulado Diagnóstico
            </h1>
          </div>

          <div className="text-right">
            <p className="text-xs font-medium text-zinc-600">
              Tempo decorrido
            </p>

            <p
              role="timer"
              className="font-mono text-2xl font-bold tabular-nums text-zinc-950"
            >
              {formatTime(seconds)}
            </p>
          </div>
        </header>

        {restoredNotice && (
          <div className="flex flex-col gap-2 rounded-xl border border-zinc-300 bg-white px-4 py-3 text-sm text-zinc-700 sm:flex-row sm:items-center sm:justify-between">
            <span>
              Rascunho restaurado: você já respondeu {answers.length} de{' '}
              {totalQuestions} questões.
            </span>
            <button
              type="button"
              onClick={handleRestart}
              className="text-left font-semibold text-zinc-950 underline hover:text-zinc-700 sm:text-right"
            >
              Reiniciar do zero
            </button>
          </div>
        )}

        <section>
          <div className="mb-3 flex justify-between text-sm">
            <span className="font-semibold text-zinc-950">
              Questão {currentIndex + 1} de {totalQuestions}
            </span>

            <span className="text-zinc-600">
              {Math.round(progress)}% concluído
            </span>
          </div>

          <div className="h-2 overflow-hidden rounded-full bg-zinc-300">
            <div
              className="h-full rounded-full bg-zinc-950 transition-all"
              style={{ width: `${progress}%` }}
            />
          </div>
        </section>

        <div className="flex items-center justify-between gap-4">
          <span className="text-sm font-medium text-zinc-700">
            {isPaused
              ? 'Simulado pausado'
              : 'Simulado em andamento'}
          </span>

          <SecondaryButton
            onClick={() => setIsPaused((previous) => !previous)}
          >
            {isPaused ? 'Retomar' : 'Pausar'}
          </SecondaryButton>
        </div>

        <fieldset
          disabled={isPaused}
          className={isPaused ? 'opacity-60' : ''}
        >
          <Card>
            <div className="mb-6 flex flex-wrap gap-2">
              <span
                className="
                  rounded-full bg-zinc-950
                  px-3 py-1 text-xs
                  font-bold text-white
                "
              >
                ENEM
              </span>

              <span
                className="
                  rounded-full bg-zinc-200
                  px-3 py-1 text-xs
                  font-semibold text-zinc-900
                "
              >
                {TOPICS.find(
                  (topic) => topic.id === question.topic_id
                )?.name ?? 'Conteúdo geral'}
              </span>

              <span
                className="
                  rounded-full bg-zinc-200
                  px-3 py-1 text-xs
                  font-semibold text-zinc-900
                "
              >
                {question.difficulty_estimate === 'easy'
                  ? 'Fácil'
                  : question.difficulty_estimate === 'medium'
                    ? 'Médio'
                    : 'Difícil'}
              </span>
            </div>

            <h2 className="mb-8 text-xl font-semibold leading-relaxed text-zinc-950">
              {question.statement}
            </h2>

            <div
              role="radiogroup"
              aria-label="Alternativas da questão"
              className="space-y-3"
            >
              {OPTION_LETTERS.map((letter) => {
                const option = question.options_json?.[letter];

                if (option === undefined) return null;

                const isSelected = selectedOption === letter;

                return (
                  <label
                    key={letter}
                    className={`
                      flex cursor-pointer items-center
                      gap-4 rounded-xl border-2
                      p-4 transition
                      ${
                        isSelected
                          ? 'border-zinc-950 bg-zinc-950 text-white'
                          : 'border-zinc-300 bg-white text-zinc-950 hover:border-zinc-950 hover:bg-zinc-50'
                      }
                    `}
                  >
                    <input
                      type="radio"
                      name={`answer-${question.id}`}
                      value={letter}
                      checked={isSelected}
                      onChange={() => setSelectedOption(letter)}
                      className="sr-only"
                    />

                    <span
                      className={`
                        flex h-10 w-10 shrink-0
                        items-center justify-center
                        rounded-lg font-bold
                        ${
                          isSelected
                            ? 'bg-white text-zinc-950'
                            : 'bg-zinc-200 text-zinc-950'
                        }
                      `}
                    >
                      {letter}
                    </span>

                    <span
                      className={`
                        font-medium
                        ${isSelected ? 'text-white' : 'text-zinc-950'}
                      `}
                    >
                      {option}
                    </span>
                  </label>
                );
              })}
            </div>
          </Card>

          <Card className="mt-6">
            <h2 className="text-lg font-bold text-zinc-950">
              Qual foi sua confiança na resposta?
            </h2>

            <p className="mb-5 mt-2 text-sm text-zinc-600">
              Sua resposta ajuda a identificar os conteúdos
              que realmente precisam de revisão.
            </p>

            <div className="grid gap-3 sm:grid-cols-3">
              {CONFIDENCE_OPTIONS.map((option) => {
                const isSelected = confidence === option.value;

                return (
                  <label
                    key={option.value}
                    className={`
                      cursor-pointer rounded-xl border-2
                      p-4 transition
                      ${
                        isSelected
                          ? 'border-zinc-950 bg-zinc-950 text-white'
                          : 'border-zinc-300 bg-white text-zinc-950 hover:border-zinc-950 hover:bg-zinc-50'
                      }
                    `}
                  >
                    <input
                      type="radio"
                      name={`confidence-${question.id}`}
                      value={option.value}
                      checked={isSelected}
                      onChange={() => setConfidence(option.value)}
                      className="sr-only"
                    />

                    <span
                      className={`
                        block font-semibold
                        ${isSelected ? 'text-white' : 'text-zinc-950'}
                      `}
                    >
                      {option.label}
                    </span>

                    <span
                      className={`
                        mt-1 block text-xs
                        ${isSelected ? 'text-zinc-300' : 'text-zinc-600'}
                      `}
                    >
                      {option.description}
                    </span>
                  </label>
                );
              })}
            </div>
          </Card>
        </fieldset>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm font-medium text-zinc-700">
            {!selectedOption
              ? 'Selecione uma alternativa.'
              : !confidence
                ? 'Informe sua confiança para continuar.'
                : 'Resposta pronta para registrar.'}
          </p>

          <PrimaryButton
            onClick={handleNext}
            disabled={!canAdvance}
          >
            {currentIndex + 1 === totalQuestions
              ? 'Finalizar diagnóstico'
              : 'Próxima questão'}
          </PrimaryButton>
        </div>

        <footer className="border-t border-zinc-300 pt-6">
          <p className="text-center text-xs text-zinc-600">
            EzyPass • Estude com estratégia.
          </p>
        </footer>
      </div>
    </main>
  );
}
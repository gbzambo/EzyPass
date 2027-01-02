'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { Captcha, captchaEnabled } from '@/components/Captcha';
import { SalvarPlano } from '@/components/SalvarPlano';
import { authMessage, currentSession, startVisitor } from '@/lib/conta';
import { requestPlanRecalc } from '@/lib/requestPlanRecalc';
import {
  clearPendingAnswer,
  finishSimulado,
  loadPendingAnswer,
  savePendingAnswer,
  sendAnswer,
  startSimulado
} from '@/lib/simuladoApi';
import { evidenceLabel } from '../../../../src/core/priorityEngine.js';

// ============================================
// EzyPass - Simulado Diagnóstico
// ============================================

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

const BANDS = {
  alta: { label: 'Alta prioridade', className: 'bg-red-100 text-red-900' },
  media: { label: 'Média prioridade', className: 'bg-amber-100 text-amber-950' },
  baixa: { label: 'Baixa prioridade', className: 'bg-zinc-200 text-zinc-900' }
};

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

const percent = (part, total) =>
  total > 0 ? Math.round((part / total) * 100) : 0;

// Recusa definitiva: reenviar a mesma resposta não adianta.
const isRejected = (err) => [404, 409, 422].includes(err?.status);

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

function SecondaryButton({ children, disabled = false, onClick }) {
  return (
    <button
      type="button"
      disabled={disabled}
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

function MessageScreen({ title, children, action }) {
  return (
    <main className="min-h-screen bg-zinc-100 p-6 text-zinc-950">
      <div className="mx-auto max-w-3xl">
        <Card>
          <h1 className="text-2xl font-bold text-zinc-950">{title}</h1>
          <p className="mb-6 mt-3 text-zinc-700" role="status">{children}</p>
          {action}
        </Card>
      </div>
    </main>
  );
}

// ============================================
// Página principal
// ============================================

export default function SimuladoPage() {
  const router = useRouter();

  // 'loading' | 'intro' | 'error' | 'running' | 'finishing' | 'finishError' | 'finished'
  const [phase, setPhase] = useState('loading');
  const [error, setError] = useState('');

  // Tela inicial de quem ainda não tem sessão, ou cuja sessão o servidor recusou.
  const [sessionExpired, setSessionExpired] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [startError, setStartError] = useState('');
  const [captchaToken, setCaptchaToken] = useState(null);
  const [captchaRound, setCaptchaRound] = useState(0);
  const [isVisitor, setIsVisitor] = useState(false);

  const [attemptId, setAttemptId] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [answeredIds, setAnsweredIds] = useState([]);
  const [selectedOption, setSelectedOption] = useState(null);
  const [confidence, setConfidence] = useState(null);
  const [seconds, setSeconds] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [restoredNotice, setRestoredNotice] = useState(false);

  // Resposta confirmada pelo aluno e ainda não pelo servidor.
  const [pendingAnswer, setPendingAnswer] = useState(null);
  const [isSending, setIsSending] = useState(false);
  const [sendError, setSendError] = useState('');

  const [results, setResults] = useState(null);
  const [planStatus, setPlanStatus] = useState('idle');
  const [planError, setPlanError] = useState('');
  const [priorities, setPriorities] = useState([]);

  // Tempo líquido da questão atual: a pausa não conta (RN-01).
  const questionTimerRef = useRef({ activeMs: 0, runningSince: null });

  const fail = useCallback((err) => {
    setError(err?.message ?? 'Erro inesperado.');
    setSessionExpired(err?.status === 401);
    setPhase(err?.status === 401 ? 'intro' : 'error');
  }, []);

  const finish = useCallback(async (id) => {
    setPhase('finishing');

    try {
      const { results: score, priorities: ranked } = await finishSimulado(id);
      setResults(score);
      setSeconds(score.seconds);
      setPriorities(ranked ?? []);
      setPlanStatus(ranked ? 'ready' : 'error');
      setPlanError(ranked ? '' : 'o servidor não respondeu.');
      const session = await currentSession().catch(() => null);
      setIsVisitor(Boolean(session?.user.is_anonymous));
      setPhase('finished');
    } catch (err) {
      fail(err);
      // O servidor pode ter fechado e só a resposta se perdeu: repetir o fechamento
      // devolve o mesmo placar, enquanto reabrir criaria outro diagnóstico.
      if (err?.status !== 401 && !isRejected(err)) setPhase('finishError');
    }
  }, [fail]);

  // Abre ou retoma a tentativa. As questões e o que já foi respondido vêm do servidor,
  // por isso a retomada funciona em qualquer aparelho.
  const open = useCallback(async (discardAttemptId) => {
    try {
      const attempt = await startSimulado(discardAttemptId);
      let answered = attempt.answeredIds;

      const pending = attempt.attemptId && loadPendingAnswer(attempt.attemptId);
      if (pending) {
        try {
          ({ answeredIds: answered } = await sendAnswer(pending));
        } catch (err) {
          if (!isRejected(err)) throw err;
        }
        clearPendingAnswer(attempt.attemptId);
      }

      questionTimerRef.current = { activeMs: 0, runningSince: null };
      setAttemptId(attempt.attemptId);
      setQuestions(attempt.questions);
      setAnsweredIds(answered);
      setSeconds(attempt.elapsedSeconds);
      setSelectedOption(null);
      setConfidence(null);
      setIsPaused(false);
      setPendingAnswer(null);
      setSendError('');
      setRestoredNotice(answered.length > 0);

      if (attempt.questions.length > 0 && attempt.questions.every((q) => answered.includes(q.id))) {
        await finish(attempt.attemptId);
      } else {
        setPhase('running');
      }
    } catch (err) {
      fail(err);
    }
  }, [fail, finish]);

  // Abrir a página não cria nada para quem não tem sessão: isso só acontece em handleStart.
  const resume = useCallback(async () => {
    try {
      if (await currentSession()) await open();
      else setPhase('intro');
    } catch (err) {
      setError(authMessage(err));
      setPhase('error');
    }
  }, [open]);

  useEffect(() => {
    // O estado inicial já é 'loading'; resume só muda o estado depois de ler a sessão.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    resume();
  }, [resume]);

  async function handleStart() {
    setIsStarting(true);
    setStartError('');

    try {
      await startVisitor(captchaToken, { replaceInvalid: sessionExpired });
      setSessionExpired(false);
      setPhase('loading');
      await open();
    } catch (err) {
      setStartError(authMessage(err));
    } finally {
      setIsStarting(false);
      setCaptchaToken(null);
      setCaptchaRound((round) => round + 1);
    }
  }

  const totalQuestions = questions.length;
  const question = questions.find((q) => !answeredIds.includes(q.id));
  const currentIndex = question ? questions.indexOf(question) : 0;
  const isClockRunning = phase === 'running' && Boolean(question) && !isPaused && !pendingAnswer;

  // Cronômetro efetivo
  useEffect(() => {
    if (!isClockRunning) return;

    const timer = questionTimerRef.current;
    timer.runningSince = Date.now();

    const interval = setInterval(() => {
      setSeconds((previous) => previous + 1);
    }, 1000);

    return () => {
      clearInterval(interval);
      timer.activeMs += Date.now() - timer.runningSince;
      timer.runningSince = null;
    };
  }, [isClockRunning]);

  const progress = totalQuestions > 0
    ? ((currentIndex + 1) / totalQuestions) * 100
    : 0;

  const canAdvance =
    selectedOption !== null &&
    confidence !== null &&
    !isPaused &&
    !isSending;

  // Repete só o plano: a tentativa já está fechada no servidor.
  async function refreshPlan() {
    setPlanStatus('loading');
    setPlanError('');

    try {
      const { priorities: ranked } = await requestPlanRecalc();
      setPriorities(ranked);
      setPlanStatus('ready');
    } catch (err) {
      setPlanStatus('error');
      setPlanError(err?.message ?? 'Não foi possível montar o plano.');
    }
  }

  async function handleNext() {
    if (!canAdvance || !question) return;

    // Ao tentar de novo, reenvia exatamente a mesma resposta e o mesmo tempo.
    let answer = pendingAnswer;
    if (!answer) {
      const now = Date.now();
      const { activeMs, runningSince } = questionTimerRef.current;
      answer = {
        attemptId,
        questionId: question.id,
        selectedOption,
        confidence,
        timeSpentSeconds: Math.max(
          0,
          Math.round((activeMs + (now - (runningSince ?? now))) / 1000)
        )
      };
      savePendingAnswer(answer);
      setPendingAnswer(answer);
    }

    setIsSending(true);
    setSendError('');

    try {
      const { answeredIds: answered } = await sendAnswer(answer);
      clearPendingAnswer(attemptId);
      questionTimerRef.current.activeMs = 0;
      setAnsweredIds(answered);
      setPendingAnswer(null);
      setSelectedOption(null);
      setConfidence(null);
      setRestoredNotice(false);

      if (questions.every((q) => answered.includes(q.id))) await finish(attemptId);
    } catch (err) {
      if (isRejected(err)) {
        // Encerrada ou reiniciada em outro aparelho: mostra o que está valendo agora.
        clearPendingAnswer(attemptId);
        reopen();
      } else if (err?.status === 401) {
        fail(err);
      } else {
        setSendError(err?.message ?? 'Erro inesperado.');
      }
    } finally {
      setIsSending(false);
    }
  }

  function reopen(discardAttemptId) {
    if (discardAttemptId) clearPendingAnswer(discardAttemptId);
    setPhase('loading');
    if (discardAttemptId) open(discardAttemptId);
    else resume();
  }

  if (phase === 'loading' || phase === 'finishing') {
    return (
      <MessageScreen title={phase === 'loading' ? 'Preparando seu simulado...' : 'Fechando seu diagnóstico...'}>
        {phase === 'loading'
          ? 'Buscando as questões e o que você já respondeu.'
          : 'Corrigindo as respostas e montando suas prioridades.'}
      </MessageScreen>
    );
  }

  if (phase === 'intro') {
    return (
      <MessageScreen
        title={sessionExpired ? 'Sua sessão terminou' : 'Descubra o que estudar primeiro'}
        action={
          <div className="space-y-4">
            <Captcha key={captchaRound} onToken={setCaptchaToken} />
            {startError && (
              <p role="alert" className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">
                {startError}
              </p>
            )}
            <PrimaryButton
              onClick={handleStart}
              disabled={isStarting || (captchaEnabled && !captchaToken)}
            >
              {isStarting ? 'Preparando...' : sessionExpired ? 'Começar outro diagnóstico' : 'Começar diagnóstico'}
            </PrimaryButton>
            <p className="text-sm text-zinc-700">
              Já tem conta?{' '}
              <Link href="/login?next=/simulado" className="font-semibold text-zinc-950 underline">
                Entrar
              </Link>
            </p>
          </div>
        }
      >
        {sessionExpired
          ? 'Entre na sua conta para continuar de onde parou, ou comece outro diagnóstico.'
          : 'São até 12 questões, em cerca de 30 minutos. Você pode pausar e voltar. No fim, vê seu plano de estudos, sem precisar de cadastro.'}
      </MessageScreen>
    );
  }

  if (phase === 'error' || phase === 'finishError') {
    return (
      <MessageScreen
        title="Não foi possível continuar"
        action={
          <PrimaryButton
            onClick={() => (phase === 'finishError' ? finish(attemptId) : reopen())}
          >
            Tentar de novo
          </PrimaryButton>
        }
      >
        {error} O que você já respondeu continua salvo.
      </MessageScreen>
    );
  }

  if (phase === 'finished') {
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

          <div className="flex flex-col gap-3 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-950 sm:flex-row sm:items-center sm:justify-between">
            <span>
              Diagnóstico salvo ({results.total} respostas).
            </span>
            <button
              type="button"
              onClick={() => router.push(isVisitor ? '/plano' : '/dashboard')}
              className="rounded-lg bg-zinc-950 px-4 py-2 text-xs font-semibold text-white hover:bg-zinc-800"
            >
              {isVisitor ? 'Ver meu plano' : 'Ir para o dashboard'}
            </button>
          </div>

          {isVisitor && <SalvarPlano />}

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
                {percent(results.correct, results.total)}%
              </p>
            </Card>

            <Card>
              <p className="text-sm font-medium text-zinc-600">
                Taxa de chute
              </p>

              <p className="mt-2 text-4xl font-bold text-zinc-950">
                {percent(results.guesses, results.total)}%
              </p>
            </Card>
          </section>

          <Card>
            <div className="mb-6">
              <h2 className="text-2xl font-bold text-zinc-950">
                Prioridades de revisão
              </h2>

              <p className="mt-2 text-sm text-zinc-600">
                Consideram suas respostas, o peso de cada tópico
                na prova e o peso da área na sua meta.
              </p>
            </div>

            {planStatus === 'error' ? (
              <div className="flex flex-col gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 sm:flex-row sm:items-center sm:justify-between">
                <span>
                  Suas respostas estão salvas, mas o plano não foi montado: {planError}
                </span>
                <SecondaryButton onClick={refreshPlan}>
                  Tentar de novo
                </SecondaryButton>
              </div>
            ) : planStatus !== 'ready' ? (
              <p className="text-sm text-zinc-600">
                Calculando suas prioridades...
              </p>
            ) : priorities.length === 0 ? (
              <p className="text-sm text-zinc-600">
                Nenhum tópico disponível para priorizar.
              </p>
            ) : (
              <div className="space-y-4">
                {priorities.map((topic, index) => (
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
                          flex h-10 w-10 shrink-0 items-center justify-center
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
                          {evidenceLabel(topic.evidenceCount)}
                          {topic.evidenceCount > 0 &&
                            ` · ${topic.correctCount} de ${topic.evidenceCount} acertos`}
                        </p>
                      </div>
                    </div>

                    <span
                      className={`
                        rounded-full px-3 py-1
                        text-xs font-bold
                        ${BANDS[topic.band].className}
                      `}
                    >
                      {BANDS[topic.band].label}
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
            onClick={() => reopen()}
            disabled={planStatus === 'loading'}
            className="w-full"
          >
            Refazer diagnóstico
          </PrimaryButton>
        </div>
      </main>
    );
  }

  if (!question) {
    return (
      <MessageScreen title="Simulado indisponível">
        Nenhuma questão foi encontrada no banco de questões.
      </MessageScreen>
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
              Continuando de onde você parou: {answeredIds.length} de{' '}
              {totalQuestions} questões respondidas.
            </span>
            <button
              type="button"
              onClick={() => reopen(attemptId)}
              disabled={Boolean(pendingAnswer)}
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
            disabled={Boolean(pendingAnswer)}
            onClick={() => setIsPaused((previous) => !previous)}
          >
            {isPaused ? 'Retomar' : 'Pausar'}
          </SecondaryButton>
        </div>

        <fieldset
          disabled={isPaused || Boolean(pendingAnswer)}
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
                {question.topic ?? 'Conteúdo geral'}
              </span>

              <span
                className="
                  rounded-full bg-zinc-200
                  px-3 py-1 text-xs
                  font-semibold text-zinc-900
                "
              >
                {question.difficulty === 'easy'
                  ? 'Fácil'
                  : question.difficulty === 'medium'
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
                const option = question.options?.[letter];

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

        {sendError && (
          <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">
            Sua resposta ainda não chegou ao servidor: {sendError} Ela ficou
            guardada neste aparelho.
          </div>
        )}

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
            {isSending
              ? 'Salvando...'
              : sendError
                ? 'Tentar de novo'
                : answeredIds.length + 1 === totalQuestions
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
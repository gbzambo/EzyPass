'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';

const TOPIC_LABELS_BY_SLUG = {
  porcentagem: 'Porcentagem',
  funcao_afim: 'Função Afim',
  interpretacao_texto: 'Interpretação de Texto',
  ecologia: 'Ecologia',
  termodinamica: 'Termodinâmica',
  brasil_colonia: 'Brasil Colônia',
};

function resolveTopicLabel(item) {
  const topicRelation = Array.isArray(item?.topics) ? item.topics[0] : item?.topics;

  const directName =
    topicRelation?.name ||
    topicRelation?.title ||
    item?.topic_name ||
    null;

  if (directName && typeof directName === 'string') {
    return directName.trim();
  }

  const slug = topicRelation?.slug || item?.topic_slug || null;
  if (slug && TOPIC_LABELS_BY_SLUG[slug]) {
    return TOPIC_LABELS_BY_SLUG[slug];
  }

  if (slug) {
    return slug.replaceAll('_', ' ');
  }

  return 'Tópico prioritário';
}

function formatPlanStatus(status) {
  if (status === 'em_andamento') return 'em andamento';
  if (status === 'concluido') return 'concluído';
  return 'pendente';
}

export default function DashboardPage() {
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [attempts, setAttempts] = useState([]);
  const [topItem, setTopItem] = useState(null);
  const [planStats, setPlanStats] = useState({
    total: 0,
    concluido: 0,
    em_andamento: 0,
    pendente: 0,
  });

  useEffect(() => {
    let active = true;

    async function loadDashboard() {
      setLoading(true);
      setError(null);

      if (!supabase) {
        if (active) {
          setError('Supabase não configurado.');
          setLoading(false);
        }
        return;
      }

      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();

      if (authError || !user) {
        router.replace('/login?next=/dashboard');
        return;
      }

      const { data: attemptsData, error: attemptsError } = await supabase
        .from('attempts')
        .select('*')
        .eq('user_id', user.id)
        .limit(10);

      if (attemptsError) {
        if (active) {
          setError(`Erro ao carregar histórico: ${attemptsError.message}`);
          setLoading(false);
        }
        return;
      }

      const sortedAttempts = [...(attemptsData || [])]
        .sort((a, b) => {
          const da = Date.parse(a.finished_at || a.started_at || a.created_at || 0) || 0;
          const db = Date.parse(b.finished_at || b.started_at || b.created_at || 0) || 0;
          return db - da;
        })
        .slice(0, 5);

      const attemptIds = sortedAttempts.map((a) => a.id);
      const answersByAttempt = {};
      let partialError = null;

      if (attemptIds.length > 0) {
        const { data: answersData, error: answersError } = await supabase
          .from('attempt_answers')
          .select('attempt_id, is_correct, confidence, time_spent_seconds')
          .in('attempt_id', attemptIds);

        if (answersError) {
          partialError = `Erro ao carregar respostas: ${answersError.message}`;
        } else {
          for (const ans of answersData || []) {
            if (!answersByAttempt[ans.attempt_id]) {
              answersByAttempt[ans.attempt_id] = [];
            }
            answersByAttempt[ans.attempt_id].push(ans);
          }
        }
      }

      const formattedAttempts = sortedAttempts.map((att, idx) => {
        const answers = answersByAttempt[att.id] || [];
        const total = answers.length;
        const correct = answers.filter((a) => a.is_correct).length;
        const lowConf = answers.filter(
          (a) => a.confidence === 'chute' || a.confidence === 'nao_sabia'
        ).length;
        const accuracy = total > 0 ? Math.round((correct / total) * 100) : null;

        const rawDate =
          att.finished_at ||
          att.started_at ||
          att.created_at ||
          att.completed_at ||
          null;

        return {
          id: att.id,
          label: rawDate
            ? new Date(rawDate).toLocaleDateString('pt-BR', {
                day: '2-digit',
                month: '2-digit',
                year: 'numeric',
              })
            : `Tentativa #${idx + 1}`,
          total,
          correct,
          lowConf,
          accuracy,
        };
      });

      let planData = null;
      let planError = null;

      const joinedPlanRes = await supabase
        .from('study_plan_items')
        .select('id, topic_id, priority_score, status, scheduled_week, topics(*)')
        .eq('user_id', user.id)
        .order('priority_score', { ascending: false });

      if (joinedPlanRes.error) {
        const plainPlanRes = await supabase
          .from('study_plan_items')
          .select('id, topic_id, priority_score, status, scheduled_week')
          .eq('user_id', user.id)
          .order('priority_score', { ascending: false });

        planData = plainPlanRes.data;
        planError = plainPlanRes.error;
      } else {
        planData = joinedPlanRes.data;
      }

      if (planError && !partialError) {
        partialError = `Erro ao carregar plano: ${planError.message}`;
      }

      if (active) {
        setError(partialError);
        setAttempts(formattedAttempts);

        if (!planError && planData) {
          const normalizedPlan = planData.map((item) => ({
            ...item,
            topicLabel: resolveTopicLabel(item),
          }));

          setPlanStats({
            total: normalizedPlan.length,
            concluido: normalizedPlan.filter((i) => i.status === 'concluido').length,
            em_andamento: normalizedPlan.filter((i) => i.status === 'em_andamento').length,
            pendente: normalizedPlan.filter((i) => i.status === 'pendente').length,
          });

          setTopItem(
            normalizedPlan.find((i) => i.status !== 'concluido') || null
          );
        }

        setLoading(false);
      }
    }

    loadDashboard();
    return () => {
      active = false;
    };
  }, [router]);

  if (loading) {
    return (
      <main className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center p-6">
        <p className="text-sm text-zinc-400">Carregando seu diagnóstico...</p>
      </main>
    );
  }

  const latest = attempts[0] || null;
  const previous = attempts[1] || null;
  const diff =
    latest &&
    previous &&
    latest.accuracy !== null &&
    previous.accuracy !== null
      ? latest.accuracy - previous.accuracy
      : null;

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100">
      <div className="max-w-3xl mx-auto p-6 space-y-6">
        <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-zinc-800 pb-4">
          <div>
            <h1 className="text-2xl font-bold text-white">Painel de Evolução</h1>
            <p className="text-sm text-zinc-400">
              Acompanhe seus diagnósticos reais e o que priorizar nesta semana.
            </p>
          </div>
          <div className="flex gap-2">
            <Link
              href="/plano"
              className="px-4 py-2 text-sm font-medium rounded-lg border border-zinc-700 text-zinc-200 hover:bg-zinc-900"
            >
              Ver plano
            </Link>
            <Link
              href="/simulado"
              className="px-4 py-2 text-sm font-medium rounded-lg bg-white text-zinc-950 hover:bg-zinc-200"
            >
              Novo simulado
            </Link>
          </div>
        </header>

        {error && (
          <div className="p-3 rounded-lg bg-red-950/60 text-red-200 text-sm border border-red-800">
            {error}
          </div>
        )}

        <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="p-4 rounded-xl border border-zinc-800 bg-zinc-900">
            <p className="text-xs text-zinc-400 uppercase tracking-wide">Último diagnóstico</p>
            <p className="text-2xl font-bold text-white mt-1">
              {latest && latest.accuracy !== null ? `${latest.accuracy}%` : '—'}
            </p>
            <p className="text-xs text-zinc-400 mt-1">
              {latest && latest.total > 0
                ? `${latest.correct} de ${latest.total} acertos`
                : latest
                  ? 'Sem respostas vinculadas'
                  : 'Nenhuma tentativa ainda'}
              {diff !== null && (
                <span className={diff >= 0 ? 'text-emerald-400 font-medium' : 'text-amber-400 font-medium'}>
                  {' '}({diff >= 0 ? `+${diff}%` : `${diff}%`} vs. anterior)
                </span>
              )}
            </p>
          </div>

          <div className="p-4 rounded-xl border border-zinc-800 bg-zinc-900">
            <p className="text-xs text-zinc-400 uppercase tracking-wide">Chute / Baixa confiança</p>
            <p className="text-2xl font-bold text-white mt-1">
              {latest && latest.total > 0 ? latest.lowConf : '—'}
            </p>
            <p className="text-xs text-zinc-400 mt-1">
              {latest && latest.total > 0 ? 'respostas que pedem revisão' : 'Faça um simulado para medir'}
            </p>
          </div>

          <div className="p-4 rounded-xl border border-zinc-800 bg-zinc-900">
            <p className="text-xs text-zinc-400 uppercase tracking-wide">Progresso do plano</p>
            <p className="text-2xl font-bold text-white mt-1">
              {planStats.concluido}/{planStats.total}
            </p>
            <p className="text-xs text-zinc-400 mt-1">
              tópicos concluídos ({planStats.em_andamento} em andamento)
            </p>
          </div>
        </section>

        <section className="p-5 rounded-xl border border-zinc-800 bg-zinc-900/70 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-zinc-400 uppercase tracking-wide">
              Próxima ação recomendada
            </p>
            {topItem ? (
              <>
                <p className="text-lg font-semibold text-white mt-1">
                  {topItem.topicLabel}
                </p>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Semana {topItem.scheduled_week ?? 1} · Status: {formatPlanStatus(topItem.status)}
                </p>
              </>
            ) : (
              <p className="text-sm text-zinc-300 mt-1">
                {attempts.length === 0
                  ? 'Faça seu primeiro diagnóstico para gerar seu plano semanal.'
                  : 'Todos os tópicos do seu plano atual estão concluídos.'}
              </p>
            )}
          </div>
          <Link
            href={topItem ? '/plano' : '/simulado'}
            className="px-4 py-2 text-sm font-medium rounded-lg bg-white text-zinc-950 hover:bg-zinc-200 text-center"
          >
            {topItem ? 'Ir para o plano' : 'Iniciar diagnóstico'}
          </Link>
        </section>

        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-zinc-300 uppercase tracking-wide">
            Últimas tentativas
          </h2>
          {attempts.length === 0 ? (
            <p className="text-sm text-zinc-400">Você ainda não realizou nenhum simulado.</p>
          ) : (
            <div className="divide-y divide-zinc-800 border border-zinc-800 rounded-xl bg-zinc-900">
              {attempts.map((att) => (
                <div key={att.id} className="p-4 flex items-center justify-between text-sm">
                  <div>
                    <p className="font-medium text-white">{att.label}</p>
                    <p className="text-xs text-zinc-400">
                      {att.total > 0
                        ? `${att.correct}/${att.total} acertos · ${att.lowConf} baixa confiança/chute`
                        : 'Sem respostas vinculadas'}
                    </p>
                  </div>
                  <span className="font-semibold text-white">
                    {att.accuracy !== null ? `${att.accuracy}%` : '—'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
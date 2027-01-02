'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';

import { SalvarPlano } from '@/components/SalvarPlano';
import { supabase } from '@/lib/supabase';
import { evidenceLabel, priorityBand } from '../../../../src/core/priorityEngine.js';

const STATUS_OPTIONS = [
  { value: 'pendente', label: 'Pendente' },
  { value: 'em_andamento', label: 'Em andamento' },
  { value: 'concluido', label: 'Concluído' }
];

const BADGES = {
  alta: { text: 'Alta prioridade', cls: 'bg-red-100 text-red-900' },
  media: { text: 'Média prioridade', cls: 'bg-amber-100 text-amber-950' },
  baixa: { text: 'Baixa prioridade', cls: 'bg-zinc-200 text-zinc-900' }
};

export default function PlanoPage() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [userEmail, setUserEmail] = useState('');
  const [isVisitor, setIsVisitor] = useState(false);
  const [updatingId, setUpdatingId] = useState(null);
  const [weekFilter, setWeekFilter] = useState('all');

  useEffect(() => {
    let active = true;

    async function loadPlan() {
      setLoading(true);
      setError('');

      if (!supabase) {
        if (active) {
          setError('Cliente Supabase não configurado.');
          setLoading(false);
        }
        return;
      }

      const {
        data: { user },
        error: authError
      } = await supabase.auth.getUser();

      if (!active) return;

      if (authError || !user) {
        setError('Faça login para visualizar seu plano de estudos.');
        setLoading(false);
        return;
      }

      setUserEmail(user.email ?? '');
      setIsVisitor(Boolean(user.is_anonymous));

      const { data, error: queryError } = await supabase
        .from('study_plan_items')
        .select(
          `
          id,
          topic_id,
          priority_score,
          evidence_count,
          status,
          scheduled_week,
          topics (
            subject,
            subtopic,
            exam_weight
          )
        `
        )
        .eq('user_id', user.id)
        .eq('is_active', true)
        .order('scheduled_week', { ascending: true })
        .order('priority_score', { ascending: false })
        .order('evidence_count', { ascending: false })
        .order('topic_id', { ascending: true });

      if (!active) return;

      if (queryError) {
        setError(queryError.message);
      } else {
        setItems(data ?? []);
      }

      setLoading(false);
    }

    loadPlan();
    return () => {
      active = false;
    };
  }, []);

  async function handleStatusChange(itemId, nextStatus) {
    setUpdatingId(itemId);
    setError('');

    const previous = items;
    setItems((curr) =>
      curr.map((row) => (row.id === itemId ? { ...row, status: nextStatus } : row))
    );

    const { error: updateError } = await supabase
      .from('study_plan_items')
      .update({ status: nextStatus })
      .eq('id', itemId);

    if (updateError) {
      setItems(previous);
      setError(`Não foi possível atualizar o status: ${updateError.message}`);
    }

    setUpdatingId(null);
  }

  const weeks = useMemo(() => {
    const set = new Set(
      items.map((item) => item.scheduled_week).filter((w) => w != null)
    );
    return Array.from(set).sort((a, b) => a - b);
  }, [items]);

  const filteredItems = useMemo(() => {
    if (weekFilter === 'all') return items;
    return items.filter((item) => String(item.scheduled_week) === weekFilter);
  }, [items, weekFilter]);

  const summary = useMemo(() => {
    const total = items.length;
    const done = items.filter((i) => i.status === 'concluido').length;
    const doing = items.filter((i) => i.status === 'em_andamento').length;
    return { total, done, doing };
  }, [items]);

  return (
    <main className="min-h-screen bg-zinc-100 px-4 py-10 text-zinc-950">
      <div className="mx-auto max-w-4xl space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <span className="text-sm font-bold tracking-widest text-zinc-600">
              EZYPASS
            </span>
            <h1 className="mt-2 text-3xl font-bold tracking-tight">
              Plano de Estudos
            </h1>
            {userEmail && (
              <p className="mt-1 text-sm text-zinc-600">{userEmail}</p>
            )}
          </div>

          <div className="flex gap-3">
            <Link
              href="/simulado"
              className="rounded-xl border border-zinc-400 bg-white px-4 py-2.5 text-sm font-semibold hover:bg-zinc-50"
            >
              Novo diagnóstico
            </Link>
          </div>
        </header>

        {!loading && isVisitor && items.length > 0 && <SalvarPlano />}

        {!loading && !error && (
          <section className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-2xl border border-zinc-300 bg-white p-5">
              <p className="text-xs font-medium text-zinc-600">Tópicos no plano</p>
              <p className="mt-1 text-3xl font-bold">{summary.total}</p>
            </div>
            <div className="rounded-2xl border border-zinc-300 bg-white p-5">
              <p className="text-xs font-medium text-zinc-600">Em andamento</p>
              <p className="mt-1 text-3xl font-bold">{summary.doing}</p>
            </div>
            <div className="rounded-2xl border border-zinc-300 bg-white p-5">
              <p className="text-xs font-medium text-zinc-600">Concluídos</p>
              <p className="mt-1 text-3xl font-bold">{summary.done}</p>
            </div>
          </section>
        )}

        {error && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
            {error}{' '}
            {error.includes('login') && (
              <Link href="/login?next=/plano" className="ml-2 font-semibold underline">
                Ir para /login
              </Link>
            )}
          </div>
        )}

        {loading ? (
          <div className="rounded-2xl border border-zinc-300 bg-white p-8 text-sm text-zinc-600">
            Carregando seu plano...
          </div>
        ) : (
          <section className="rounded-2xl border border-zinc-300 bg-white p-6 shadow-sm">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-xl font-bold">Prioridades</h2>

              {weeks.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setWeekFilter('all')}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                      weekFilter === 'all'
                        ? 'bg-zinc-950 text-white'
                        : 'bg-zinc-200 text-zinc-900'
                    }`}
                  >
                    Todas
                  </button>
                  {weeks.map((week) => (
                    <button
                      key={week}
                      type="button"
                      onClick={() => setWeekFilter(String(week))}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                        weekFilter === String(week)
                          ? 'bg-zinc-950 text-white'
                          : 'bg-zinc-200 text-zinc-900'
                      }`}
                    >
                      Semana {week}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {filteredItems.length === 0 ? (
              <p className="text-sm text-zinc-600">
                Nenhum item encontrado. Conclua um simulado para gerar prioridades.
              </p>
            ) : (
              <div className="space-y-3">
                {filteredItems.map((item) => {
                  const badge = BADGES[priorityBand(Number(item.priority_score))];
                  const topic = Array.isArray(item.topics)
                    ? item.topics[0]
                    : item.topics;

                  return (
                    <div
                      key={item.id}
                      className="flex flex-col justify-between gap-4 rounded-xl border border-zinc-200 p-4 sm:flex-row sm:items-center"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-semibold text-zinc-950">
                            {topic?.subtopic ?? item.topic_id}
                          </h3>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${badge.cls}`}
                          >
                            {badge.text}
                          </span>
                          {item.scheduled_week && (
                            <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-xs font-medium text-zinc-700">
                              Semana {item.scheduled_week}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-zinc-600">
                          {topic?.subject ?? 'Área'} • Score{' '}
                          {Math.round(Number(item.priority_score))} •{' '}
                          {evidenceLabel(item.evidence_count)}
                        </p>
                      </div>

                      <select
                        aria-label={`Status de ${topic?.subtopic ?? 'tópico'}`}
                        value={item.status}
                        disabled={updatingId === item.id}
                        onChange={(e) => handleStatusChange(item.id, e.target.value)}
                        className="rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm font-medium text-zinc-950"
                      >
                        {STATUS_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </div>
    </main>
  );
}
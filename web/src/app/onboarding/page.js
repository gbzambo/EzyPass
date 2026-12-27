'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';

const HOURS_OPTIONS = [
  { value: 5, label: '5h / semana', hint: 'Ritmo leve' },
  { value: 10, label: '10h / semana', hint: 'Consistente' },
  { value: 15, label: '15h / semana', hint: 'Intenso' },
  { value: 20, label: '20h+ / semana', hint: 'Foco total' },
];

const COMPETITION_OPTIONS = [
  { value: 'moderate', label: 'Moderada', hint: 'Menor concorrência / nota de corte média' },
  { value: 'high', label: 'Alta', hint: 'Cursos disputados' },
  { value: 'ultra_high', label: 'Altíssima', hint: 'Ex.: Medicina, Direito em públicas, etc.' },
];

export default function OnboardingPage() {
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [userId, setUserId] = useState(null);
  const [exams, setExams] = useState([]);

  const [examTargetId, setExamTargetId] = useState('');
  const [targetCourse, setTargetCourse] = useState('');
  const [competitionTier, setCompetitionTier] = useState('high');
  const [hoursPerWeek, setHoursPerWeek] = useState(10);

  useEffect(() => {
    let active = true;

    async function loadOnboarding() {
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
        router.replace('/login?next=/onboarding');
        return;
      }

      const [examsRes, profileRes] = await Promise.all([
        supabase.from('exam_profiles').select('id, name, category').order('name'),
        supabase
          .from('profiles')
          .select('exam_target_id, target_course, competition_tier, hours_per_week')
          .eq('user_id', user.id)
          .maybeSingle(),
      ]);

      if (!active) return;

      setUserId(user.id);

      if (examsRes.error) {
        setError(`Erro ao carregar provas: ${examsRes.error.message}`);
      } else {
        const list = examsRes.data || [];
        setExams(list);
        if (profileRes.data?.exam_target_id) {
          setExamTargetId(profileRes.data.exam_target_id);
        } else if (list.length > 0) {
          setExamTargetId(list[0].id);
        }
      }

      if (profileRes.data) {
        if (profileRes.data.target_course) setTargetCourse(profileRes.data.target_course);
        if (profileRes.data.competition_tier) setCompetitionTier(profileRes.data.competition_tier);
        if (typeof profileRes.data.hours_per_week === 'number') {
          setHoursPerWeek(profileRes.data.hours_per_week);
        }
      }

      setLoading(false);
    }

    loadOnboarding();
    return () => {
      active = false;
    };
  }, [router]);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!userId || !supabase) return;

    setSaving(true);
    setError(null);

    const payload = {
      user_id: userId,
      exam_target_id: examTargetId || null,
      target_course: targetCourse.trim() || null,
      competition_tier: competitionTier,
      hours_per_week: Number(hoursPerWeek),
    };

    const { error: saveError } = await supabase
      .from('profiles')
      .upsert(payload, { onConflict: 'user_id' });

    if (saveError) {
      setError(`Erro ao salvar perfil: ${saveError.message}`);
      setSaving(false);
      return;
    }

    router.push('/simulado');
  }

  if (loading) {
    return (
      <main className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center p-6">
        <p className="text-sm text-zinc-400">Carregando...</p>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100">
      <div className="max-w-2xl mx-auto p-6 space-y-6">
        <header className="border-b border-zinc-800 pb-4">
          <h1 className="text-2xl font-bold text-white">Configure seu objetivo</h1>
          <p className="text-sm text-zinc-400 mt-1">
            Isso ajuda o EzyPass a calibrar o ritmo e a prioridade do seu plano de estudos.
          </p>
        </header>

        {error && (
          <div className="p-3 rounded-lg bg-red-950/60 text-red-200 text-sm border border-red-800">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-6">
          <section className="space-y-2">
            <label className="block text-sm font-semibold text-zinc-200">
              1. Qual prova é seu foco principal?
            </label>
            {exams.length === 0 ? (
              <p className="text-xs text-zinc-400">
                Nenhuma prova cadastrada em <code className="text-zinc-300">exam_profiles</code>.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {exams.map((exam) => {
                  const active = examTargetId === exam.id;
                  return (
                    <button
                      key={exam.id}
                      type="button"
                      onClick={() => setExamTargetId(exam.id)}
                      className={`p-4 rounded-xl border text-left transition ${
                        active
                          ? 'border-white bg-zinc-900 text-white'
                          : 'border-zinc-800 bg-zinc-900/50 text-zinc-300 hover:border-zinc-600'
                      }`}
                    >
                      <p className="font-medium">{exam.name}</p>
                      <p className="text-xs text-zinc-400 mt-0.5">{exam.category}</p>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          <section className="space-y-2">
            <label htmlFor="targetCourse" className="block text-sm font-semibold text-zinc-200">
              2. Curso ou cargo alvo (opcional)
            </label>
            <input
              id="targetCourse"
              type="text"
              value={targetCourse}
              onChange={(e) => setTargetCourse(e.target.value)}
              placeholder="Ex.: Engenharia, Medicina, Ciência da Computação..."
              className="w-full px-4 py-2.5 rounded-xl border border-zinc-800 bg-zinc-900 text-white placeholder-zinc-500 text-sm focus:outline-none focus:border-zinc-500"
            />
          </section>

          <section className="space-y-2">
            <label className="block text-sm font-semibold text-zinc-200">
              3. Nível de concorrência
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {COMPETITION_OPTIONS.map((opt) => {
                const active = competitionTier === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setCompetitionTier(opt.value)}
                    className={`p-3 rounded-xl border text-left transition ${
                      active
                        ? 'border-white bg-zinc-900 text-white'
                        : 'border-zinc-800 bg-zinc-900/50 text-zinc-300 hover:border-zinc-600'
                    }`}
                  >
                    <p className="text-sm font-medium">{opt.label}</p>
                    <p className="text-xs text-zinc-400 mt-0.5">{opt.hint}</p>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="space-y-2">
            <label className="block text-sm font-semibold text-zinc-200">
              4. Quantas horas por semana você consegue estudar?
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {HOURS_OPTIONS.map((opt) => {
                const active = hoursPerWeek === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setHoursPerWeek(opt.value)}
                    className={`p-3 rounded-xl border text-left transition ${
                      active
                        ? 'border-white bg-zinc-900 text-white'
                        : 'border-zinc-800 bg-zinc-900/50 text-zinc-300 hover:border-zinc-600'
                    }`}
                  >
                    <p className="text-sm font-medium">{opt.label}</p>
                    <p className="text-xs text-zinc-400 mt-0.5">{opt.hint}</p>
                  </button>
                );
              })}
            </div>
          </section>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="px-6 py-2.5 rounded-lg bg-white text-zinc-950 text-sm font-semibold hover:bg-zinc-200 disabled:opacity-50"
            >
              {saving ? 'Salvando...' : 'Salvar e ir para o diagnóstico'}
            </button>
          </div>
        </form>
      </div>
    </main>
  );
}
'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { safeNextPath } from '@/lib/safeNextPath';
import { supabase } from '@/lib/supabase';

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState('login'); // 'login' | 'signup'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setMessage('');
    setLoading(true);

    if (!supabase) {
      setMessage('Supabase não configurado.');
      setLoading(false);
      return;
    }

    if (mode === 'signup') {
      const { error } = await supabase.auth.signUp({ email, password });
      if (error) {
        setMessage(error.message);
      } else {
        setMessage('Conta criada! Se o Supabase pedir confirmação, cheque seu e-mail; caso contrário, já pode entrar.');
        setMode('login');
      }
    } else {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        setMessage(error.message);
      } else {
        const next = new URLSearchParams(window.location.search).get('next');
        router.push(safeNextPath(next));
      }
    }

    setLoading(false);
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-zinc-100 px-4 text-zinc-950">
      <div className="w-full max-w-md rounded-2xl border border-zinc-300 bg-white p-8 shadow-sm">
        <span className="text-sm font-bold tracking-widest text-zinc-600">
          EZYPASS
        </span>

        <h1 className="mt-2 text-2xl font-bold tracking-tight">
          {mode === 'login' ? 'Entrar na sua conta' : 'Criar conta'}
        </h1>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label className="mb-1 block text-sm font-medium text-zinc-700">
              E-mail
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="voce@exemplo.com"
              className="w-full rounded-xl border border-zinc-300 px-4 py-3 text-zinc-950 outline-none focus:border-zinc-950"
            />
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium text-zinc-700">
              Senha
            </label>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Mínimo 6 caracteres"
              className="w-full rounded-xl border border-zinc-300 px-4 py-3 text-zinc-950 outline-none focus:border-zinc-950"
            />
          </div>

          {message && (
            <p className="rounded-xl bg-zinc-100 p-3 text-sm text-zinc-800">
              {message}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-zinc-950 px-6 py-3 font-semibold text-white transition hover:bg-zinc-800 disabled:opacity-40"
          >
            {loading
              ? 'Aguarde...'
              : mode === 'login'
                ? 'Entrar'
                : 'Cadastrar'}
          </button>
        </form>

        <button
          type="button"
          onClick={() => {
            setMode(mode === 'login' ? 'signup' : 'login');
            setMessage('');
          }}
          className="mt-4 w-full text-center text-sm font-medium text-zinc-600 hover:text-zinc-950"
        >
          {mode === 'login'
            ? 'Não tem conta? Cadastre-se'
            : 'Já tem conta? Entrar'}
        </button>
      </div>
    </main>
  );
}
'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';

import { AuthCard, Field, Notice, primaryButton } from '@/components/AuthCard';
import { authMessage, openRecovery, parseRecoveryHash } from '@/lib/conta';
import { safeNextPath } from '@/lib/safeNextPath';

export default function RedefinirSenhaPage() {
  return (
    <Suspense fallback={<AuthCard title="Carregando..." />}>
      <RedefinirSenhaForm />
    </Suspense>
  );
}

function RedefinirSenhaForm() {
  const router = useRouter();
  const next = safeNextPath(useSearchParams().get('next'));
  const savePasswordRef = useRef(null);
  const startedRef = useRef(false);

  const [phase, setPhase] = useState('loading'); // 'loading' | 'ready' | 'invalid'
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    async function open() {
      const tokens = parseRecoveryHash(window.location.hash);
      // O link dá acesso à conta: não deixa na barra de endereço nem no histórico.
      window.history.replaceState(null, '', window.location.pathname + window.location.search);

      if (!tokens) {
        setPhase('invalid');
        return;
      }
      try {
        savePasswordRef.current = await openRecovery(tokens);
        setPhase('ready');
      } catch (err) {
        setMessage(authMessage(err));
        setPhase('invalid');
      }
    }

    open();
  }, []);

  async function handleSubmit(e) {
    e.preventDefault();
    setMessage('');
    setSaving(true);
    try {
      await savePasswordRef.current(password);
      router.replace(`/login?senha=nova&next=${encodeURIComponent(next)}`);
    } catch (err) {
      setMessage(authMessage(err));
      setSaving(false);
    }
  }

  if (phase === 'loading') return <AuthCard title="Abrindo o link..." />;

  if (phase === 'invalid') {
    return (
      <AuthCard title="Este link não vale mais">
        <div className="mt-4 space-y-4">
          <p className="text-sm text-zinc-700">
            O link vale por pouco tempo e só pode ser usado uma vez. Peça outro
            em “Esqueci minha senha”.
          </p>
          {message && <Notice>{message}</Notice>}
          <Link href={`/login?next=${encodeURIComponent(next)}`} className={primaryButton}>
            Ir para o login
          </Link>
        </div>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Criar senha nova">
      <form onSubmit={handleSubmit} className="mt-6 space-y-4">
        <Field
          label="Senha nova"
          type="password"
          minLength={6}
          autoComplete="new-password"
          placeholder="Mínimo 6 caracteres"
          value={password}
          onChange={setPassword}
        />
        {message && <Notice>{message}</Notice>}
        <button type="submit" disabled={saving} className={primaryButton}>
          {saving ? 'Salvando...' : 'Salvar senha'}
        </button>
      </form>
    </AuthCard>
  );
}

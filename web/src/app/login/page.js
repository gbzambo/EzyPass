'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';

import { AuthCard, Field, Notice, primaryButton, secondaryButton, textButton } from '@/components/AuthCard';
import { Captcha, captchaEnabled } from '@/components/Captcha';
import {
  authMessage,
  checkPassword,
  createAccount,
  enterAccount,
  isEmailTaken,
  requestPasswordReset,
} from '@/lib/conta';
import { safeNextPath } from '@/lib/safeNextPath';

const TITLES = { login: 'Entrar na sua conta', signup: 'Criar conta', recover: 'Recuperar senha' };
const SUBMIT = { login: 'Entrar', signup: 'Criar conta', recover: 'Enviar link' };

export default function LoginPage() {
  return (
    <Suspense fallback={<AuthCard title="Carregando..." />}>
      <LoginForm />
    </Suspense>
  );
}

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNextPath(params.get('next'));

  const [mode, setMode] = useState(params.get('modo') === 'criar' ? 'signup' : 'login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState(
    params.get('senha') === 'nova' ? 'Senha alterada. Entre com a senha nova.' : ''
  );
  const [emailTaken, setEmailTaken] = useState(false);
  const [loading, setLoading] = useState(false);
  const [captchaToken, setCaptchaToken] = useState(null);
  const [captchaRound, setCaptchaRound] = useState(0);

  // Senha já conferida, mas este navegador tem um diagnóstico de visitante: a pessoa decide.
  const [login, setLogin] = useState(null);

  function changeMode(nextMode) {
    setMode(nextMode);
    setMessage('');
    setEmailTaken(false);
  }

  async function run(action) {
    setMessage('');
    setEmailTaken(false);
    setLoading(true);
    try {
      await action();
    } catch (err) {
      setEmailTaken(isEmailTaken(err));
      setMessage(authMessage(err));
    } finally {
      setLoading(false);
    }
  }

  async function submit() {
    try {
      if (mode === 'recover') {
        await requestPasswordReset({ email, next, captchaToken });
        setMessage('Se houver uma conta com este e-mail, o link chega em alguns minutos. Confira também o spam.');
      } else if (mode === 'signup') {
        const status = await createAccount({ email, password, captchaToken });
        if (status === 'ready') router.push(next);
        else setMessage('Falta um passo: confirme seu e-mail pelo link que enviamos.');
      } else {
        const checked = await checkPassword({ email, password, captchaToken });
        if (checked.finished || checked.unfinished) {
          setLogin(checked);
        } else {
          await enterAccount(checked);
          router.push(next);
        }
      }
    } finally {
      // O token do captcha vale um envio só.
      setCaptchaToken(null);
      setCaptchaRound((round) => round + 1);
    }
  }

  async function enter(takeDiagnostic) {
    await enterAccount(login, { takeDiagnostic });
    router.push(takeDiagnostic ? '/plano' : next);
  }

  if (login) {
    return (
      <AuthCard title="Você tem um diagnóstico neste navegador">
        <div className="mt-4 space-y-4">
          {login.finished > 0 ? (
            <p className="text-sm text-zinc-700">
              Ele foi feito sem cadastro. Se foi você, leve-o para a conta <strong>{email}</strong>:
              ele entra no seu histórico e o plano é recalculado. O que você já
              marcou no plano de visitante não vai junto.
            </p>
          ) : (
            <p className="text-sm text-zinc-700">
              Ele ainda não terminou, e só dá para levar para a conta{' '}
              <strong>{email}</strong> um diagnóstico concluído.
            </p>
          )}
          {login.finished > 0 && login.unfinished > 0 && (
            <p className="text-sm text-zinc-700">
              Há também um diagnóstico pela metade, que não vai junto. Se quiser
              levá-lo, termine antes de entrar.
            </p>
          )}

          {message && <Notice>{message}</Notice>}

          {login.finished > 0 && (
            <button type="button" disabled={loading} onClick={() => run(() => enter(true))} className={primaryButton}>
              {loading ? 'Aguarde...' : 'Levar para a minha conta'}
            </button>
          )}
          {login.unfinished > 0 && (
            <Link href="/simulado" className={login.finished > 0 ? secondaryButton : primaryButton}>
              Terminar o diagnóstico antes
            </Link>
          )}
          <button type="button" disabled={loading} onClick={() => run(() => enter(false))} className={secondaryButton}>
            Entrar sem levar
          </button>
          <p className="text-xs text-zinc-600">
            Entrando sem levar, você não poderá mais abrir esse diagnóstico.
          </p>
          <button type="button" disabled={loading} onClick={() => { setLogin(null); setMessage(''); }} className={textButton}>
            Voltar
          </button>
        </div>
      </AuthCard>
    );
  }

  return (
    <AuthCard title={TITLES[mode]}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          run(submit);
        }}
        className="mt-6 space-y-4"
      >
        {mode === 'recover' && (
          <p className="text-sm text-zinc-700">Enviaremos um link para você criar uma senha nova.</p>
        )}
        <Field
          label="E-mail"
          type="email"
          autoComplete="email"
          placeholder="voce@exemplo.com"
          value={email}
          onChange={setEmail}
        />
        {mode !== 'recover' && (
          <Field
            label="Senha"
            type="password"
            minLength={6}
            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
            placeholder="Mínimo 6 caracteres"
            value={password}
            onChange={setPassword}
          />
        )}

        {message && <Notice>{message}</Notice>}
        {emailTaken && (
          <div className="space-y-2">
            <button type="button" onClick={() => changeMode('login')} className={secondaryButton}>
              Entrar nessa conta
            </button>
            <p className="text-center text-xs text-zinc-600">Ou use outro e-mail acima.</p>
          </div>
        )}

        <Captcha key={captchaRound} onToken={setCaptchaToken} />

        <button type="submit" disabled={loading || (captchaEnabled && !captchaToken)} className={primaryButton}>
          {loading ? 'Aguarde...' : SUBMIT[mode]}
        </button>
      </form>

      <div className="mt-4 space-y-3">
        {mode === 'login' && (
          <button type="button" onClick={() => changeMode('recover')} className={textButton}>
            Esqueci minha senha
          </button>
        )}
        <button type="button" onClick={() => changeMode(mode === 'login' ? 'signup' : 'login')} className={textButton}>
          {mode === 'login' ? 'Não tem conta? Cadastre-se' : mode === 'signup' ? 'Já tem conta? Entrar' : 'Voltar para o login'}
        </button>
      </div>
    </AuthCard>
  );
}

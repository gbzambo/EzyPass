// Visitante, cadastro, login e senha. Toda função lança erro; `authMessage` o traduz.
import { createClient, isAuthRetryableFetchError, isAuthSessionMissingError } from '@supabase/supabase-js';

import { supabase } from './supabase.js';

function unwrap({ data, error }) {
  if (error) throw error;
  return data;
}

// Mensagem já em português, pronta para a tela.
const appError = (message) => Object.assign(new Error(message), { fromApp: true });

function requireClient() {
  if (!supabase) throw appError('Supabase não configurado.');
  return supabase;
}

// Cliente à parte, só em memória: confere senha ou link de e-mail sem trocar a sessão do navegador.
function temporaryClient() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      storageKey: 'ezypass-temporario',
    },
  });
}

// Sessão guardada neste navegador, ou null. Sem internet lança erro em vez de dizer "sem sessão":
// criar outro visitante nessa hora apagaria o que já existe.
export async function currentSession() {
  const { data, error } = await requireClient().auth.getSession();
  if (error && isAuthRetryableFetchError(error)) throw error;
  return data?.session ?? null;
}

const captchaOptions = (captchaToken) => (captchaToken ? { captchaToken } : {});

// Chame só quando a pessoa clicar em começar. Com sessão aberta, não cria outra.
// `replaceInvalid`: o servidor já recusou a sessão guardada.
export async function startVisitor(captchaToken, { replaceInvalid = false } = {}) {
  const { auth } = requireClient();
  if (replaceInvalid) await auth.signOut({ scope: 'local' });
  if (await currentSession()) return;
  unwrap(await auth.signInAnonymously({ options: captchaOptions(captchaToken) }));
}

// Visitante vira conta no mesmo user_id, então tentativas e plano continuam dele.
// Devolve 'ready' ou, se o Supabase exigir confirmação de e-mail, 'confirm'.
export async function createAccount({ email, password, captchaToken }) {
  const { auth } = requireClient();
  const session = await currentSession();

  if (session?.user.is_anonymous) {
    const { data, error } = await auth.updateUser({ email, password });
    if (!error) {
      if (data.user.is_anonymous) return 'confirm';
      // Troca o token, que ainda diz "anônimo". Se falhar, ele se renova sozinho depois.
      await auth.refreshSession().catch(() => {});
      return 'ready';
    }
    // Visitante apagado no servidor: não há o que converter, segue como cadastro comum.
    const gone = isAuthSessionMissingError(error) || error.code === 'user_not_found';
    if (!gone) throw error;
    await auth.signOut({ scope: 'local' });
  }

  const { session: created } = unwrap(
    await auth.signUp({ email, password, options: captchaOptions(captchaToken) })
  );
  return created ? 'ready' : 'confirm';
}

export const isEmailTaken = (err) => ['email_exists', 'user_already_exists'].includes(err?.code);

// O que o visitante deste navegador deixaria para trás ao entrar em outra conta.
async function visitorDiagnostics() {
  const session = await currentSession();
  if (!session?.user.is_anonymous) return { finished: 0, unfinished: 0 };

  const rows = unwrap(
    await supabase
      .from('attempts')
      .select('finished_at, attempt_answers ( id )')
      .eq('user_id', session.user.id)
      .is('discarded_at', null)
  );
  return {
    finished: rows.filter((a) => a.finished_at).length,
    unfinished: rows.filter((a) => !a.finished_at && a.attempt_answers.length > 0).length,
  };
}

// Confere a senha sem trocar a sessão. Depois chame enterAccount com o resultado.
export async function checkPassword({ email, password, captchaToken }) {
  requireClient();
  const client = temporaryClient();
  unwrap(await client.auth.signInWithPassword({ email, password, options: captchaOptions(captchaToken) }));
  return { client, ...(await visitorDiagnostics()) };
}

// Com `takeDiagnostic`, a sessão só muda depois que o servidor confirmar a transferência.
// Se algo falhar no meio, o visitante continua como estava e o pedido pode ser repetido.
export async function enterAccount({ client }, { takeDiagnostic = false } = {}) {
  const { session } = unwrap(await client.auth.getSession());
  if (!session) throw appError('O login expirou. Entre de novo.');

  if (takeDiagnostic) {
    const visitor = await currentSession();
    const response = await fetch('/api/conta/levar-diagnostico', {
      method: 'POST',
      headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ visitorToken: visitor?.access_token }),
    });
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      throw appError(body?.error ?? 'Erro no servidor. Tente de novo.');
    }
  }

  unwrap(
    await supabase.auth.setSession({
      access_token: session.access_token,
      refresh_token: session.refresh_token,
    })
  );
}

export async function requestPasswordReset({ email, next, captchaToken }) {
  const redirectTo = `${window.location.origin}/redefinir-senha?next=${encodeURIComponent(next)}`;
  unwrap(await requireClient().auth.resetPasswordForEmail(email, { redirectTo, ...captchaOptions(captchaToken) }));
}

// Lê o que o link do e-mail traz depois do "#". Devolve null se o link for inválido ou vencido.
export function parseRecoveryHash(hash) {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const access_token = params.get('access_token');
  const refresh_token = params.get('refresh_token');
  if (params.get('type') !== 'recovery' || !access_token || !refresh_token) return null;
  return { access_token, refresh_token };
}

// Troca a senha sem entrar na conta: o login seguinte é que cuida do diagnóstico do visitante.
// Devolve uma função que pode ser repetida se a senha nova for recusada.
export async function openRecovery(tokens) {
  requireClient();
  const client = temporaryClient();
  unwrap(await client.auth.setSession(tokens));
  return async (password) => {
    unwrap(await client.auth.updateUser({ password }));
    await client.auth.signOut({ scope: 'local' }).catch(() => {});
  };
}

const MESSAGES = {
  invalid_credentials: 'E-mail ou senha incorretos.',
  email_exists: 'Este e-mail já tem conta.',
  user_already_exists: 'Este e-mail já tem conta.',
  email_not_confirmed: 'Confirme seu e-mail pelo link que enviamos antes de entrar.',
  email_address_invalid: 'Confira o e-mail digitado.',
  email_address_not_authorized: 'Não foi possível enviar o e-mail agora. Tente mais tarde.',
  weak_password: 'Senha fraca. Use uma senha mais longa e menos comum.',
  same_password: 'A senha nova precisa ser diferente da atual.',
  captcha_failed: 'A verificação de segurança falhou. Tente de novo.',
  over_request_rate_limit: 'Muitas tentativas. Espere alguns minutos e tente de novo.',
  over_email_send_rate_limit: 'Muitos e-mails enviados. Espere um pouco e tente de novo.',
  otp_expired: 'Este link já foi usado ou venceu. Peça outro.',
  anonymous_provider_disabled: 'O acesso sem cadastro está indisponível. Crie uma conta para começar.',
  signup_disabled: 'Novos cadastros estão indisponíveis no momento.',
};

export function authMessage(err) {
  if (err?.fromApp) return err.message;
  if (isAuthRetryableFetchError(err) || err instanceof TypeError) return 'Sem conexão. Tente de novo.';
  return MESSAGES[err?.code] ?? 'Algo deu errado. Tente de novo.';
}

// Regras de sessão com o Supabase simulado: o que pode apagar ou trocar a sessão do visitante.
import { AuthApiError, AuthRetryableFetchError } from '@supabase/supabase-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { auth, login, rows } = vi.hoisted(() => ({ auth: {}, login: {}, rows: { value: [] } }));

vi.mock('../src/lib/supabase.js', () => {
  const query = { select: () => query, eq: () => query, is: () => Promise.resolve({ data: rows.value, error: null }) };
  return { supabase: { auth, from: () => query } };
});
vi.mock('@supabase/supabase-js', async (original) => ({ ...(await original()), createClient: () => ({ auth: login }) }));

const conta = await import('../src/lib/conta.js');

const visitante = { access_token: 'tv', user: { id: 'v', is_anonymous: true } };
const sessao = (session, error = null) => ({ data: { session }, error });
const ok = (data = {}) => vi.fn().mockResolvedValue({ data, error: null });
const falha = (code, status = 422) => vi.fn().mockResolvedValue({ data: {}, error: new AuthApiError('x', status, code) });
const dados = { email: 'a@exemplo.com', password: 'segredo' };

beforeEach(() => {
  rows.value = [];
  Object.assign(auth, {
    getSession: vi.fn().mockResolvedValue(sessao(visitante)),
    signInAnonymously: ok(), signOut: ok(), refreshSession: ok(), setSession: ok(),
    signUp: ok({ session: {} }), updateUser: ok({ user: { id: 'v', is_anonymous: false } }),
  });
  Object.assign(login, {
    signInWithPassword: ok(),
    getSession: vi.fn().mockResolvedValue(sessao({ access_token: 'tc', refresh_token: 'rc' })),
  });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true }));
});

describe('começar sem cadastro', () => {
  it('cria visitante só quando não há sessão', async () => {
    await conta.startVisitor();
    expect(auth.signInAnonymously).not.toHaveBeenCalled();
    auth.getSession.mockResolvedValue(sessao(null));
    await conta.startVisitor('captcha');
    expect(auth.signInAnonymously).toHaveBeenCalledWith({ options: { captchaToken: 'captcha' } });
  });

  it('sem internet, não troca um visitante que já existe por outro', async () => {
    auth.getSession.mockResolvedValue(sessao(null, new AuthRetryableFetchError('x', 0)));
    await expect(conta.startVisitor()).rejects.toThrow();
    expect(auth.signInAnonymously).not.toHaveBeenCalled();
  });
});

describe('criar conta', () => {
  it('converte o visitante em vez de criar outro usuário', async () => {
    expect(await conta.createAccount(dados)).toBe('ready');
    expect(auth.updateUser).toHaveBeenCalledWith(dados);
    expect(auth.signUp).not.toHaveBeenCalled();
  });

  it('avisa quando o Supabase exige confirmar o e-mail', async () => {
    auth.updateUser = ok({ user: { id: 'v', is_anonymous: true } });
    expect(await conta.createAccount(dados)).toBe('confirm');
  });

  it('e-mail já usado: devolve o erro e mantém a sessão de visitante', async () => {
    auth.updateUser = falha('email_exists');
    const err = await conta.createAccount(dados).catch((e) => e);
    expect(conta.isEmailTaken(err)).toBe(true);
    expect(auth.signUp).not.toHaveBeenCalled();
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it('sem visitante, ou com visitante já apagado, faz o cadastro comum', async () => {
    auth.getSession.mockResolvedValueOnce(sessao(null));
    await conta.createAccount(dados);
    expect(auth.updateUser).not.toHaveBeenCalled();
    auth.updateUser = falha('user_not_found', 403);
    await conta.createAccount(dados);
    expect(auth.signUp).toHaveBeenCalledTimes(2);
  });
});

describe('entrar em conta que já existe', () => {
  it('conferir a senha não troca a sessão e conta o que ficaria para trás', async () => {
    rows.value = [
      { finished_at: 'x', attempt_answers: [{ id: 1 }] },
      { finished_at: null, attempt_answers: [{ id: 2 }] },
      { finished_at: null, attempt_answers: [] },
    ];
    expect(await conta.checkPassword(dados)).toMatchObject({ finished: 1, unfinished: 1 });
    expect(auth.setSession).not.toHaveBeenCalled();
  });

  it('se a transferência falhar, o visitante continua com a sessão dele', async () => {
    fetch.mockResolvedValue({ ok: false, json: async () => ({ error: 'caiu' }) });
    await expect(conta.enterAccount({ client: { auth: login } }, { takeDiagnostic: true })).rejects.toThrow('caiu');
    expect(auth.setSession).not.toHaveBeenCalled();
  });

  it('leva com os dois tokens, e só transfere se a pessoa escolher', async () => {
    await conta.enterAccount({ client: { auth: login } }, { takeDiagnostic: true });
    const [url, options] = fetch.mock.calls[0];
    expect(url).toBe('/api/conta/levar-diagnostico');
    expect(options.headers.Authorization).toBe('Bearer tc');
    expect(JSON.parse(options.body)).toEqual({ visitorToken: 'tv' });
    await conta.enterAccount({ client: { auth: login } });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(auth.setSession).toHaveBeenCalledTimes(2);
  });
});

it('link de recuperação: só aceita o tipo certo e completo', () => {
  const tokens = { access_token: 'a', refresh_token: 'r' };
  expect(conta.parseRecoveryHash('#access_token=a&refresh_token=r&type=recovery')).toEqual(tokens);
  expect(conta.parseRecoveryHash('#access_token=a&refresh_token=r&type=signup')).toBeNull();
  expect(conta.parseRecoveryHash('#error=access_denied&error_code=otp_expired')).toBeNull();
  expect(conta.parseRecoveryHash('')).toBeNull();
});

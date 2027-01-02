// SOMENTE SERVIDOR. Confere o token, monta o cliente service_role e traduz erros do banco.
// Sessão de visitante (anônima) também tem token e usuário, então passa por aqui.
import { createClient } from '@supabase/supabase-js';

export function withUser(label, handler) {
  return async function POST(request) {
    const token = request.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];
    if (!token) return Response.json({ error: 'Usuário não autenticado.' }, { status: 401 });

    try {
      const db = createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL,
        process.env.SUPABASE_SERVICE_ROLE_KEY,
        { auth: { persistSession: false, autoRefreshToken: false } }
      );

      const { data, error } = await db.auth.getUser(token);
      // Queda ou limite (429) do serviço de login não é sessão inválida: vira 500 e a tela
      // oferece repetir. Um 401 indevido faria o visitante abandonar a própria sessão.
      if (error && (error.status === 429 || !(error.status >= 400 && error.status < 500))) throw error;
      if (error || !data?.user) {
        return Response.json({ error: 'Usuário não autenticado.' }, { status: 401 });
      }

      const body = (await request.json().catch(() => null)) ?? {};
      return Response.json(await handler(db, data.user.id, body, data.user));
    } catch (err) {
      // PTxxx: erro previsto, lançado pelas funções SQL com o status HTTP no código.
      const expected = /^PT(\d{3})$/.exec(err?.code ?? '');
      if (expected) return Response.json({ error: err.message }, { status: Number(expected[1]) });

      console.error(`[${label}] falhou`, err);
      return Response.json({ error: 'Erro no servidor. Tente de novo.' }, { status: 500 });
    }
  };
}

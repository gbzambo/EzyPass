import { createClient } from '@supabase/supabase-js';

import { recalculatePlan } from '@/lib/server/recalculatePlan';

// Não recebe corpo: score, respostas e meta vêm do banco, nunca do navegador.
export async function POST(request) {
  const token = request.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];
  if (!token) return Response.json({ error: 'Usuário não autenticado.' }, { status: 401 });

  try {
    const db = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY,
      { auth: { persistSession: false, autoRefreshToken: false } }
    );

    const { data, error } = await db.auth.getUser(token);
    if (error || !data?.user) {
      return Response.json({ error: 'Usuário não autenticado.' }, { status: 401 });
    }

    return Response.json(await recalculatePlan(db, data.user.id));
  } catch (err) {
    console.error('[RN-01] recálculo falhou', err);
    return Response.json({ error: 'Não foi possível montar o plano.' }, { status: 500 });
  }
}

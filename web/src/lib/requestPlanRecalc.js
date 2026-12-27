import { supabase } from '@/lib/supabase';

// Pede ao servidor para recalcular o plano do usuário logado.
// Pode ser repetido à vontade: não cria tentativa nem duplica tópico.
export async function requestPlanRecalc() {
  if (!supabase) throw new Error('Cliente Supabase não configurado.');

  const { data } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  if (!token) throw new Error('Usuário não autenticado.');

  const response = await fetch('/api/plano/recalcular', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.error ?? 'Não foi possível montar o plano.');
  return body;
}

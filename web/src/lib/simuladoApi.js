import { supabase } from '@/lib/supabase';

// Erro com `status` (0 = sem conexão). 401 pede login; os demais podem ser repetidos.
function apiError(message, status) {
  return Object.assign(new Error(message), { status });
}

async function post(path, body = {}) {
  if (!supabase) throw apiError('Cliente Supabase não configurado.', 500);

  const { data } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  if (!token) throw apiError('Usuário não autenticado.', 401);

  let response;
  try {
    response = await fetch(path, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw apiError('Sem conexão com o servidor.', 0);
  }
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload) {
    throw apiError(payload?.error ?? 'Erro no servidor. Tente de novo.', response.ok ? 500 : response.status);
  }
  return payload;
}

export const startSimulado = (discardAttemptId) => post('/api/simulado', { discardAttemptId });
export const sendAnswer = (answer) => post('/api/simulado/resposta', answer);
export const finishSimulado = (attemptId) => post('/api/simulado/concluir', { attemptId });

// ---------- Resposta ainda não confirmada pelo servidor ----------
// Fica no aparelho até o servidor confirmar. Se a aba fechar ou a internet cair,
// é reenviada na próxima abertura. A chave por tentativa não mistura alunos no mesmo aparelho.

const pendingKey = (attemptId) => `ezypass:resposta_pendente:v1:${attemptId}`;

export function savePendingAnswer(answer) {
  try {
    window.localStorage.setItem(pendingKey(answer.attemptId), JSON.stringify(answer));
  } catch {
    // Modo privado ou sem espaço: a resposta continua na tela até ser enviada.
  }
}

export function loadPendingAnswer(attemptId) {
  try {
    return JSON.parse(window.localStorage.getItem(pendingKey(attemptId)));
  } catch {
    return null;
  }
}

export function clearPendingAnswer(attemptId) {
  try {
    window.localStorage.removeItem(pendingKey(attemptId));
  } catch {
    // Ignora
  }
}

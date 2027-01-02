// SOMENTE SERVIDOR. Passa o diagnóstico do visitante para a conta em que a pessoa entrou.
// As duas sessões são conferidas aqui: ninguém leva tentativa de outra conta, só de visitante.
import { recalculatePlan } from './recalculatePlan.js';

const refuse = (message, code) => Object.assign(new Error(message), { code });

export async function transferDiagnostic(db, userId, { visitorToken }, user) {
  if (user.is_anonymous) throw refuse('Entre em uma conta primeiro.', 'PT403');
  if (typeof visitorToken !== 'string' || !visitorToken) throw refuse('Visitante inválido.', 'PT422');

  const { data, error } = await db.auth.getUser(visitorToken);
  if (error && ![401, 403].includes(error.status)) throw error;
  if (error || !data?.user?.is_anonymous) throw refuse('A sessão de visitante não é mais válida.', 'PT403');

  const { data: moved, error: moveError } = await db.rpc('transfer_diagnostic', {
    p_visitor_id: data.user.id,
    p_user_id: userId,
  });
  if (moveError) throw moveError;

  // Se falhar aqui, a tela repete o pedido: nada é movido de novo e o plano é refeito.
  await recalculatePlan(db, userId);
  return { moved };
}

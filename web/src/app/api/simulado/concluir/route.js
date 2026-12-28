import { finishAttempt } from '@/lib/server/diagnostic';
import { recalculatePlan } from '@/lib/server/recalculatePlan';
import { withUser } from '@/lib/server/withUser';

// Fecha a tentativa e recalcula o plano no mesmo pedido, para o plano não ficar
// desatualizado se o aluno fechar a aba logo depois da última resposta.
export const POST = withUser('simulado/concluir', async (db, userId, body) => {
  const results = await finishAttempt(db, userId, body);
  try {
    const { priorities } = await recalculatePlan(db, userId);
    return { results, priorities };
  } catch (err) {
    // A tentativa já está fechada. A tela oferece repetir só o plano.
    console.error('[RN-01] recálculo falhou', err);
    return { results, priorities: null };
  }
});

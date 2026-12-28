import { startDiagnostic } from '@/lib/server/diagnostic';
import { withUser } from '@/lib/server/withUser';

// Abre um diagnóstico ou devolve o que já está aberto.
export const POST = withUser('simulado', startDiagnostic);

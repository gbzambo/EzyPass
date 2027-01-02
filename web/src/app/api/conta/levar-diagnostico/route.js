import { transferDiagnostic } from '@/lib/server/transferDiagnostic';
import { withUser } from '@/lib/server/withUser';

// O token do cabeçalho é o da conta; o do visitante vem no corpo.
export const POST = withUser('conta/levar-diagnostico', transferDiagnostic);

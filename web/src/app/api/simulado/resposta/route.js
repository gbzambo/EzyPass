import { recordAnswer } from '@/lib/server/diagnostic';
import { withUser } from '@/lib/server/withUser';

// Corrige e grava uma resposta. Pode ser repetido: vale a primeira gravada.
export const POST = withUser('simulado/resposta', recordAnswer);

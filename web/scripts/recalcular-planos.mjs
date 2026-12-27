// Uso único após a migration: leva os planos existentes da escala antiga para 0 a 100.
// Em web/: node --env-file=.env.local scripts/recalcular-planos.mjs
import { createClient } from '@supabase/supabase-js';

import { recalculatePlan } from '../src/lib/server/recalculatePlan.js';

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

const userIds = new Set();
const PAGE = 1000;
for (let from = 0; ; from += PAGE) {
  const { data, error } = await db.from('attempts').select('user_id').order('id').range(from, from + PAGE - 1);
  if (error) throw error;
  data.forEach((row) => userIds.add(row.user_id));
  if (data.length < PAGE) break;
}

let failed = 0;
for (const userId of userIds) {
  try {
    const { plan } = await recalculatePlan(db, userId);
    console.log(userId, plan ?? 'sem respostas');
  } catch (err) {
    failed += 1;
    console.error(userId, err.message);
  }
}
console.log(`${userIds.size} usuários, ${failed} falhas`);
process.exitCode = failed ? 1 : 0;

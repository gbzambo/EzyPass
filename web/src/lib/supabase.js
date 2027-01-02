import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export const supabase =
  supabaseUrl && supabaseAnonKey
    ? createClient(supabaseUrl, supabaseAnonKey, {
        // Só /redefinir-senha lê link de e-mail, e sem trocar a sessão: senão abrir o link
        // apagaria a sessão de visitante deste navegador.
        auth: { detectSessionInUrl: false },
      })
    : null;

export function getSupabase() {
  if (!supabase) {
    console.warn(
      'Supabase não configurado. Verifique as variáveis de ambiente.'
    );
  }

  return supabase;
}
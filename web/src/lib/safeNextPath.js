// Aceita só caminhos internos ("/dashboard"). Bloqueia redirecionamento aberto:
// "//evil.com", "/\evil.com", "https://evil.com" e caracteres de controle.
export function safeNextPath(raw, fallback = '/simulado') {
  if (typeof raw !== 'string') return fallback;
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\')) return fallback;
  if (/[\u0000-\u001f\\]/.test(raw)) return fallback;
  return raw;
}

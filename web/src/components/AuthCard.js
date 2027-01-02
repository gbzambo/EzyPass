// Moldura e campos usados em /login e /redefinir-senha.
export function AuthCard({ title, children }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-zinc-100 px-4 text-zinc-950">
      <div className="w-full max-w-md rounded-2xl border border-zinc-300 bg-white p-8 shadow-sm">
        <span className="text-sm font-bold tracking-widest text-zinc-600">EZYPASS</span>
        <h1 className="mt-2 text-2xl font-bold tracking-tight">{title}</h1>
        {children}
      </div>
    </main>
  );
}

export function Field({ label, onChange, ...input }) {
  return (
    <label className="block text-sm font-medium text-zinc-700">
      {label}
      <input
        {...input}
        required
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full rounded-xl border border-zinc-300 px-4 py-3 text-base font-normal text-zinc-950 outline-none focus:border-zinc-950"
      />
    </label>
  );
}

export function Notice({ children }) {
  return (
    <p role="status" className="rounded-xl bg-zinc-100 p-3 text-sm text-zinc-800">
      {children}
    </p>
  );
}

export const primaryButton =
  'block w-full rounded-xl bg-zinc-950 px-6 py-3 text-center font-semibold text-white transition hover:bg-zinc-800 disabled:opacity-40';
export const secondaryButton =
  'block w-full rounded-xl border border-zinc-400 bg-white px-6 py-3 text-center font-semibold text-zinc-950 transition hover:bg-zinc-100 disabled:opacity-40';
export const textButton =
  'w-full text-center text-sm font-medium text-zinc-600 hover:text-zinc-950 disabled:opacity-40';

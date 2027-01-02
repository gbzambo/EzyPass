import Link from 'next/link';

// Só para visitante: a sessão anônima vive neste navegador.
export function SalvarPlano() {
  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-zinc-950 bg-white p-6 text-zinc-950 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h2 className="text-lg font-bold">Salve seu plano</h2>
        <p className="mt-1 text-sm text-zinc-700">
          Por enquanto ele só existe neste navegador. Crie uma conta para não
          perder nada e continuar em outro aparelho.
        </p>
      </div>
      <Link
        href="/login?modo=criar&next=/plano"
        className="shrink-0 rounded-xl bg-zinc-950 px-5 py-3 text-center text-sm font-semibold text-white hover:bg-zinc-800"
      >
        Criar conta grátis
      </Link>
    </section>
  );
}

# EzyPass

Plataforma minimalista de alto contraste para preparação para vestibulares/concursos públicos. Em vez de apenas contabilizar acertos, o motor de diagnóstico cruza **resultado + nível de confiança** (`convicção`, `chute`, `não sabia`) para priorizar exatamente os tópicos que mais precisam de revisão.

## Destaques técnicos
- **Motor de prioridade diagnóstica** — ranqueamento ponderado por erro e confiança na resposta.
- **Segurança no banco (RLS)** — isolamento de tentativas, respostas e plano de estudos por usuário via Row Level Security no PostgreSQL.
- **Proteção de billing no banco** — trigger em `profiles` que impede alteração de plano/limites pelo cliente (`authenticated`).
- **Interface de simulado** — cronômetro com pausa real, validação de confiança obrigatória e resumo de prioridades.

## Stack
- **Front-end:** Next.js 16 (App Router) + Tailwind CSS
- **Back-end / Banco:** Supabase (Auth + PostgreSQL + RLS)
- **Testes:** Vitest

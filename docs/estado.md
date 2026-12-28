# Estado do projeto EzyPass

Leia este arquivo antes de qualquer tarefa. Ele vale mais que o código que você imagina.
Atualizado em 28/12/2026, depois do merge da P1.1 na `main`.

## Mapa do repositório
- `src/core/`: funções puras com testes (`priorityEngine.js`, `planGate.js`).
- `web/`: app Next.js 16 (App Router, `cacheComponents` ligado, JavaScript, Tailwind 4). O alias `@/` aponta para `web/src/`.
- `web/src/app/`: `/`, `/login`, `/onboarding`, `/simulado`, `/plano`, `/dashboard`, `/api/plano/recalcular`.
- `web/src/lib/server/`: código que só roda no servidor.
- `supabase/migrations/`: SQL aplicado à mão no SQL Editor, em ordem.
- `supabase/schema.sql`: esquema original. Está desatualizado; ver "Banco real".
- `docs/documento-mestre.pdf`: regras de produto. Leia só as páginas citadas no prompt.

## Pronto
- **DT-02:** motor único da RN-01 em `src/core/priorityEngine.js`. O cálculo roda só no servidor.
- **DT-04:** a função SQL `apply_study_plan` grava o plano em transação, sem tópico ativo repetido e com histórico (RN-04).
- **DT-10:** a pausa não conta no tempo por questão.
- `/plano` e `/dashboard` leem só itens com `is_active` e usam as faixas 45/25.
- O aluno só pode alterar `status` em `study_plan_items`.

## Pela metade
- **DT-03:** o motor aceita peso de área e de tópico, mas nenhuma meta foi cadastrada, nenhuma tela grava `profiles.goal_id` e os `exam_weight` ainda parecem iguais. Até lá, a ordem só depende dos erros.
- **Semanas:** 3 tópicos por semana, fixo dentro de `apply_study_plan`. A RN-03 ainda não existe.
- `study_plan_items.reason` e `completed_at` existem, mas ninguém preenche.

## Aberto e importante
- **DT-09:** o gabarito chega ao navegador por `questions.correct_option` e por `web/src/data/questions.json`. O `is_correct` é calculado no cliente.
- **DT-12:** respostas são salvas só no fim, em duas escritas separadas.
- **DT-13:** `saveDiagnostic.js` tem UUID de tópico fixo e casa questão pelo texto.
- **DT-01, 05, 06, 07, 08, 11 e 14** também seguem abertas.
- O `planGate.js` tem testes, mas o app não usa.

## Como o plano é calculado
1. O cliente chama `POST /api/plano/recalcular` com o token do usuário, sem corpo.
2. `recalculatePlan.js` lê respostas, tópicos e meta com `service_role`, sempre filtrando por usuário.
3. `calculateStudyPriorities` calcula em JavaScript.
4. `apply_study_plan` grava.

**Nunca reescreva a fórmula da RN-01 em SQL nem no cliente.** Isso recriaria a DT-02.

## Banco real
- `topics` tem `subject` e `subtopic`. Não tem `name`.
- `profiles` se liga ao usuário por `user_id`, não por `id`.
- Áreas em `topics.subject`: `Matemática`, `Linguagens`, `Ciências da Natureza`, `Ciências Humanas`. As chaves de `goal_profiles.area_weights` precisam ser idênticas. O seed local usa outros nomes.
- O banco já divergiu do `schema.sql`: havia uma regra única que não estava no repositório e quebrou a P1.1. Antes de escrever uma migration, confira `supabase/raio-x.txt`, gerado por `supabase/raio-x.sql`.

## Decisões em vigor
- A recência é contada por tópico, não por tentativa global.
- Empate: maior evidência primeiro, depois `topic_id`.
- Tópico não medido recebe necessidade 0,5 e entra no plano, com o rótulo "Não medido".
- Tópico concluído volta como revisão se a necessidade for de 0,60 ou mais.
- A v1 não tem IA: nem na entrada, nem em chat.

## Como trabalhar comigo
- Confira no código e no raio-x antes de supor nomes de coluna, arquivo ou constraint.
- Faça a menor mudança que resolve. Não mexa no que não foi pedido.
- Entregue um zip só com os arquivos criados ou alterados, nas pastas certas, para `unzip -o ... -d .` na raiz.
- Junto, mande uma lista curta de caminhos com o que mudou. Não cole o código inteiro na resposta.
- Migration idempotente, em arquivo novo. Diga se o banco ou o código sobe primeiro.
- Passos de aplicação numerados e simples, com o resultado esperado de cada um. Eu uso Mac e o SQL Editor do Supabase.
- Rode testes, lint e build antes de entregar, e diga o que não deu para testar.
- Nunca peça nem mostre a `SUPABASE_SERVICE_ROLE_KEY`.
- No fim, inclua no zip este arquivo atualizado.

## Comandos
- Testes, na raiz: `npx vitest run`
- App, em `web/`: `npm run dev`, `npm run lint`, `npx next build`
- Recalcular todos os planos, em `web/`: `node --env-file=.env.local scripts/recalcular-planos.mjs`
- O lint já acusava um erro em `simulado/page.js` (`set-state-in-effect`) antes da P1.1.

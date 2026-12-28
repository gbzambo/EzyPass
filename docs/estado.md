# Estado do projeto EzyPass

Leia este arquivo antes de qualquer tarefa. Ele vale mais que o código que você imagina.
Atualizado em 28/12/2026, com a P1.2. Vale depois de aplicar as migrations `20261228000000` e `20261228000001`.

## Mapa do repositório
- `src/core/`: funções puras com testes (`priorityEngine.js`, `planGate.js`).
- `web/`: app Next.js 16 (App Router, `cacheComponents` ligado, JavaScript, Tailwind 4). O alias `@/` aponta para `web/src/`.
- `web/src/app/`: `/`, `/login`, `/onboarding`, `/simulado`, `/plano`, `/dashboard`, `/api/plano/recalcular`, `/api/simulado` (abre ou retoma), `/api/simulado/resposta`, `/api/simulado/concluir`.
- `web/src/lib/server/`: código que só roda no servidor. `withUser.js` confere o token; `diagnostic.js` chama as funções SQL do simulado.
- `web/tests/`: testes de banco com 2 usuários, num Postgres em memória (PGlite) que aplica o `schema.sql` e todas as migrations.
- `supabase/migrations/`: SQL aplicado à mão no SQL Editor, em ordem.
- `supabase/schema.sql`: esquema original. Está desatualizado; ver "Banco real".
- `docs/documento-mestre.pdf`: regras de produto. Leia só as páginas citadas no prompt.

## Pronto
- **DT-02:** motor único da RN-01 em `src/core/priorityEngine.js`. O cálculo roda só no servidor.
- **DT-04:** a função SQL `apply_study_plan` grava o plano em transação, sem tópico ativo repetido e com histórico (RN-04).
- **DT-09:** gabarito em `question_keys`, sem policy nem grant para o cliente. `questions.correct_option` não existe mais.
- **DT-12:** cada resposta é gravada e corrigida na hora por `record_answer`; `finish_attempt` fecha a tentativa.
- **DT-13:** o `/simulado` lê do banco com IDs reais. `saveDiagnostic.js`, `simuladoDraft.js` e `web/src/data/questions.json` foram apagados. `data/seed/questions.json` continua, só para testes.
- O cliente só lê `attempts` e `attempt_answers` (parte da DT-11).
- **DT-10:** a pausa não conta no tempo por questão.
- `/plano` e `/dashboard` leem só itens com `is_active` e usam as faixas 45/25.
- O aluno só pode alterar `status` em `study_plan_items`.

## Pela metade
- **DT-03:** o motor aceita peso de área e de tópico, mas nenhuma meta foi cadastrada, nenhuma tela grava `profiles.goal_id` e os `exam_weight` ainda parecem iguais. Até lá, a ordem só depende dos erros.
- **Semanas:** 3 tópicos por semana, fixo dentro de `apply_study_plan`. A RN-03 ainda não existe.
- `study_plan_items.reason` e `completed_at` existem, mas ninguém preenche.

## Aberto e importante
- **DT-01, 05, 06, 07, 08, 11 e 14** seguem abertas. Na DT-11 falta impedir que o aluno altere `weekly_reset_at`.
- O `planGate.js` tem testes, mas o app não usa.

## Como o simulado funciona
1. `POST /api/simulado` chama `start_diagnostic`: devolve a tentativa aberta ou cria uma. Há no máximo uma aberta por aluno e `mode`.
2. A escolha é até 3 por área e 12 no total, só com `is_active` e gabarito. Prefere as não vistas há 30 dias e varia o tópico. Com as 10 questões de exemplo dá 9, porque Matemática tem 4.
3. `attempts.question_ids` guarda as questões escolhidas. Nulo significa tentativa anterior à P1.2.
4. `POST /api/simulado/resposta` chama `record_answer`. Vale a primeira resposta; repetir não muda nada.
5. Até o servidor confirmar, a resposta fica no `localStorage` e é reenviada quando a página abre.
6. `POST /api/simulado/concluir` chama `finish_attempt` e depois `recalculatePlan.js`.
7. "Reiniciar do zero" marca `discarded_at`. Tentativa aberta ou descartada não entra no plano nem no dashboard.

As funções SQL lançam erros `PTxxx`, em que `xxx` é o status HTTP.

## Como o plano é calculado
1. `/api/simulado/concluir` recalcula sozinho. Para repetir só o plano, o cliente chama `POST /api/plano/recalcular` com o token do usuário, sem corpo.
2. `recalculatePlan.js` lê respostas, tópicos e meta com `service_role`, sempre filtrando por usuário.
3. `calculateStudyPriorities` calcula em JavaScript.
4. `apply_study_plan` grava.

**Nunca reescreva a fórmula da RN-01 em SQL nem no cliente.** Isso recriaria a DT-02.

## Banco real
- `topics` tem `subject` e `subtopic`. Não tem `name`.
- `profiles` se liga ao usuário por `user_id`, não por `id`.
- Áreas em `topics.subject`: `Matemática`, `Linguagens`, `Ciências da Natureza`, `Ciências Humanas`. As chaves de `goal_profiles.area_weights` precisam ser idênticas. O seed local usa outros nomes.
- `questions.is_active` nasce `false`. Questão sem `is_active`, sem `topic_id` ou sem linha em `question_keys` não aparece no simulado.
- `options_json` é `{"A": "texto", ...}` e o gabarito é uma dessas letras.
- `service_role` não tem todos os grants por padrão. Tabela nova ou escrita nova precisa de `grant` na migration (ex.: a P1.4 vai precisar de `insert` e `update` em `questions` e `question_keys`).
- O banco já divergiu do `schema.sql`: havia uma regra única que não estava no repositório e quebrou a P1.1. Antes de escrever uma migration, confira `supabase/raio-x.txt`, gerado por `supabase/raio-x.sql`.

## Decisões em vigor
- A recência é contada por tópico, não por tentativa global.
- Empate: maior evidência primeiro, depois `topic_id`.
- Tópico não medido recebe necessidade 0,5 e entra no plano, com o rótulo "Não medido".
- Tópico concluído volta como revisão se a necessidade for de 0,60 ou mais.
- A v1 não tem IA: nem na entrada, nem em chat.

## Para as próximas etapas
- **P1.3:** hoje a tentativa é criada ao abrir `/simulado`. O visitante precisa de um botão "começar" antes, para não criar sessão anônima só por abrir a página. As rotas e policies já aceitam sessão anônima.
- **P1.4:** desativar as questões de exemplo não muda tentativas já abertas, que terminam com as questões antigas.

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
- Testes, na raiz: `npx vitest run` (antes, `npm install` em `web/`)
- App, em `web/`: `npm run dev`, `npm run lint`, `npx next build`
- Recalcular todos os planos, em `web/`: `node --env-file=.env.local scripts/recalcular-planos.mjs`
- O lint passa sem erros. O antigo aviso de `simulado/page.js` foi resolvido na P1.2.

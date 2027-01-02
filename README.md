# EzyPass

SaaS de estudos para o ENEM que mostra ao aluno **o que estudar primeiro**. Em vez de só contar acertos, ele combina o resultado de cada questão com a confiança na resposta (convicção, chute ou não sabia) e o tempo gasto.

**Status:** em desenvolvimento. Simulado, plano de estudos e dashboard já funcionam com um conjunto pequeno de questões de exemplo.

<!-- Quando publicar, troque esta linha por: **Demo:** https://... (usuário de teste: ...) -->
<!-- Coloque aqui 2 ou 3 capturas de tela: simulado, plano e dashboard -->

## Como funciona

1. O aluno faz um simulado de até 12 questões e informa a confiança em cada resposta.
2. O servidor corrige e grava cada resposta na hora.
3. Ao terminar, o motor de prioridade calcula a necessidade de cada tópico.
4. O aluno recebe um plano de estudos ordenado por prioridade.

## Destaques técnicos

- **Gabarito fora do navegador.** As respostas corretas ficam em uma tabela sem permissão de leitura para o cliente. A correção acontece em funções SQL.
- **Gravação segura.** Cada resposta é salva individualmente, e repetir o envio não duplica nem altera o que já foi gravado.
- **Isolamento por aluno.** Row Level Security protege as leituras feitas pelo cliente. Nas rotas da API, o usuário vem do token, nunca do corpo da requisição.
- **Motor de prioridade testável.** O cálculo é feito por funções puras, sem banco nem relógio, em `src/core/`.
- **84 testes automatizados.** Os testes de banco aplicam as migrations em um Postgres em memória (PGlite) e simulam dois alunos e um visitante anônimo para verificar o controle de acesso.

## Stack

| Camada | Tecnologias |
|---|---|
| Front-end | Next.js 16 (App Router), React 19, JavaScript, Tailwind CSS 4 |
| Back-end | Rotas de API do Next.js |
| Banco e login | Supabase, PostgreSQL, Row Level Security |
| Testes | Vitest, PGlite |

## API

Todas as rotas exigem o token do usuário no cabeçalho `Authorization`.

| Rota | O que faz |
|---|---|
| `POST /api/simulado` | Abre um simulado ou retoma o que está em aberto |
| `POST /api/simulado/resposta` | Corrige e grava uma resposta |
| `POST /api/simulado/concluir` | Fecha o simulado e recalcula o plano |
| `POST /api/plano/recalcular` | Recalcula o plano de estudos |
| `POST /api/conta/levar-diagnostico` | Passa o diagnóstico do visitante para uma conta que já existe |

## Estrutura

```text
src/core/       motor de prioridade e testes
supabase/       esquema e migrations SQL
web/src/app/    páginas e rotas de API
web/src/lib/    código compartilhado e código só do servidor
web/tests/      testes de banco e de acesso
```

## Como rodar

Você precisa do Node.js e de um projeto no Supabase com o esquema e as migrations de `supabase/` aplicados.

```bash
git clone https://github.com/gbzambo/EzyPass.git
cd EzyPass/web
npm install
```

Crie o arquivo `web/.env.local`:

```bash
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=   # só no servidor, nunca exponha
NEXT_PUBLIC_TURNSTILE_SITE_KEY=   # opcional: captcha
```

```bash
npm run dev
```

Para rodar os testes, na raiz do repositório:

```bash
npx vitest run
```

## Próximos passos

- Fazer o diagnóstico sem criar conta e manter os dados ao se cadastrar
- Aplicar o peso de cada área conforme a meta do aluno
- Ampliar o banco de questões

## Autor

Gabriel Torres Zambo, estudante de Engenharia de Software na FIAP.
[LinkedIn](https://www.linkedin.com/in/gabriel-torres-zambo-0bb1113b8/) |

# Prompts das próximas etapas

## Como usar
1. Uma conversa nova por prompt. Correções daquela tarefa ficam na mesma conversa.
2. Antes de cada tarefa que mexe no banco, rode `supabase/raio-x.sql` no SQL Editor e salve o resultado em `supabase/raio-x.txt`.
3. Com tudo commitado, gere o zip na raiz do projeto:

   ```bash
   rm -f ezypass.zip
   git archive --format=zip -o ezypass.zip HEAD
   zip ezypass.zip docs/documento-mestre.pdf supabase/raio-x.txt
   ```

4. Anexe só o `ezypass.zip` e cole o prompt. Não anexe o PDF separado: dentro do zip, só as páginas citadas são lidas.

## Ordem e datas

| Quando | Etapas |
|---|---|
| 28/12 a 31/12 | P1.2, P1.3 |
| 01/01 a 05/01 | P1.4, P2.1, P2.2 |
| 06/01 a 12/01 | P2.3, P3.1, P3.2, P3.3, P3.4, P3.5 |
| 13/01 a 17/01 | P4.1, correções, P4.2 e início do beta |
| **18/01** | **Resultado do Enem: landing e Mapa da Meta precisam estar no ar** |
| até 31/01 | Beta, P5.1 e P5.2 |
| 01/02 | Abertura da v1 |

Curadoria de questões e vídeos começa já e corre em paralelo a tudo.
Se atrasar: 60 questões, 12 tópicos, 5 metas e só a Opção A na P2.3.

---

# Sprint 1: segurança e dados

## P1.2: gabarito fora do cliente e respostas gravadas uma a uma

```text
Leia docs/estado.md primeiro. No docs/documento-mestre.pdf, leia só as páginas 11-12, 17-21 e 25.

Objetivo: resolver DT-09, DT-12 e DT-13. A DT-04 já está resolvida, não refaça.

Requisitos:
- Gabarito em question_keys, legível só pelo servidor. Ele não pode aparecer em nenhuma resposta de rede antes de o aluno responder, nem no bundle: o web/src/data/questions.json sai do app.
- O /simulado lê as questões do banco, com IDs reais. O servidor escolhe as questões: até 3 por área, 12 no total quando o banco permitir. Com as 10 atuais, continua funcionando.
- Cada resposta é gravada na hora e corrigida no servidor. Repetir o envio não duplica. Fechar a tentativa é transacional.
- Uma tentativa aberta pode ser retomada em outro aparelho, e a última resposta não se perde.
- O recálculo do plano continua em recalculatePlan.js. Não reescreva a RN-01 em SQL.
- O cliente deixa de escrever em attempts e attempt_answers, inclusive apagar.
- Teste automático com 2 usuários: A não lê nem altera nada de B, e ninguém lê question_keys.
- Cuidado com is_active: nasce false e pode esconder as 10 questões atuais.
- Separe a remoção de correct_option em uma segunda migration, para rodar só depois que o código novo estiver no ar.
- Por enquanto continua exigindo login. O visitante vem na P1.3, então não crie nada que impeça sessão anônima.
```

## P1.3: visitante com conversão para conta

```text
Leia docs/estado.md primeiro. No docs/documento-mestre.pdf, leia só as páginas 10, 12, 13 e 16-17.

Objetivo: resolver DT-05 e RF-01. A pessoa faz o diagnóstico rápido e vê o plano antes de criar conta, e não perde nada ao se cadastrar.

Requisitos:
- Use o login anônimo do Supabase. Ao cadastrar, converta o mesmo usuário, mantendo o user_id. Não crie uma migração de dados paralela pelo localStorage.
- Trate o caso de o e-mail já ter conta: proponha o comportamento mais simples que não perca nem misture dados, e me explique antes de implementar.
- Só crie a sessão anônima quando a pessoa começar o diagnóstico, não ao abrir a página.
- Inclua recuperação de senha e mantenha o ?next= seguro (já existe safeNextPath.js).
- Proteção contra abuso: diga o que configurar no painel do Supabase, como limite de criação e captcha.
- Confira se todas as policies continuam certas para sessão anônima e estenda o teste de 2 usuários para um anônimo.
- Liste, passo a passo, o que preciso ligar no painel do Supabase.
```

## P1.4: importador de questões

```text
Leia docs/estado.md primeiro. No docs/documento-mestre.pdf, leia só as páginas 11, 14-15 e 17-19.

Objetivo: transformar a planilha que estou preenchendo em questões no banco, sem digitar SQL (DT-01).

Requisitos:
- Me entregue um modelo de CSV com: prova, ano, dia, caderno, número, área, tópico, dificuldade, enunciado, alternativas A a E, gabarito, imagem, texto alternativo da imagem e link da fonte.
- Script em web/scripts que valida tudo antes de gravar e mostra os erros por linha. Com erro, não grava nada.
- Rodar de novo atualiza, não duplica. O gabarito vai para question_keys.
- Questão importada entra com is_active = false. Um segundo comando ativa as que eu revisei.
- Suporte a imagem no enunciado, inclusive no /simulado em 360px.
- Mostre no simulado a prova, o ano e o número da questão.
- Depois de ter questões oficiais, um comando desativa as 10 de exemplo sem apagar o histórico.
```

---

# Sprint 2: meta e ritmo

## P2.1: pesquisa das primeiras metas (resposta direta)

Rode antes da P2.2. Não precisa do zip.

```text
Pesquise na web e monte uma tabela com estas metas do ENEM: [liste de 5 a 10, com curso, instituição, campus e modalidade].

Colunas: institution, course, campus, admission_route (sisu ou enem_usp), quota_modality, competition_tier, pesos por área, mínimos, cutoff_score, cutoff_year, cutoff_stage, keywords, source_url.

Regras:
- Use fonte oficial: termo de adesão, edital ou site da instituição. Dê o link em cada linha.
- Se não achar um valor em fonte oficial, deixe vazio e marque "conferir". Não estime nem use memória.
- Pesos com estas chaves exatas: "Matemática", "Linguagens", "Ciências da Natureza", "Ciências Humanas" e "redacao".
- Para Medicina no Enem-USP, considere a retificação de 07/12/2026.
- No fim, liste o que eu preciso conferir à mão.
```

## P2.2: entrada conversacional e Mapa da Meta

```text
Leia docs/estado.md primeiro. No docs/documento-mestre.pdf, leia só as páginas 3, 8, 10, 13, 16-18 e 24.
Anexei a tabela de metas conferida.

Objetivo: RF-02 e RF-03. É isto que faz o peso da área valer no plano (DT-03).

Requisitos:
- goal_profiles e profiles.goal_id já existem. Faça só o seed e o que faltar.
- Entrada com texto livre + seletores de confirmação, por palavras-chave, sem IA e sem stub de IA. Sem meta reconhecida, mostre as 3 mais próximas e "outra".
- "Outra" grava um pedido sem o texto livre. Se precisar de public.feedback, crie conforme a página 20, porque a P3.2 vai reutilizar.
- Nunca grave o texto livre. Guarde faixa etária, não data de nascimento.
- Mapa da Meta visível sem cadastro: pesos, mínimos, corte de referência, ano, etapa e fonte. Escreva "referência", nunca "você precisa de".
- Confirmar ou trocar a meta grava goal_id e recalcula o plano.
- Aproveite o /onboarding atual em vez de criar uma tela paralela.
- Teste: as mesmas respostas com duas metas geram ordens diferentes, e as chaves de area_weights batem com topics.subject.
- Aviso "sem vínculo com o Inep".
```

## P2.3: ritmo e distribuição nas semanas

```text
Leia docs/estado.md primeiro. No docs/documento-mestre.pdf, leia só as páginas 9-10, 18, 24-25 e 27-28.

Objetivo: RF-06, RN-03 e RN-07. Trocar a regra provisória de 3 tópicos por semana.

Requisitos:
- Função pura em src/core que recebe prioridades, ritmo e data da prova e devolve scheduled_week. apply_study_plan passa a receber a semana pronta.
- Capacidade com 20% de folga, redação reservada, 120 min por tópico, mínimo 1 e máximo 15 vagas, teto de 40% por área e reta final só com revisão.
- Diga o que fazer quando o teto de 40% não puder ser cumprido, por exemplo com 1 vaga na semana.
- Opção A (vida real) e Opção B (sugestão pela meta), nunca acima de 8 h por dia e 6 dias por semana. O aluno pode trocar quando quiser.
- Mensagem de viabilidade "cobrimos X de Y". Nunca prometa aprovação nem mostre nota estimada.
- Aproveite hours_per_week de quem já preencheu.
- Pré-requisito entre tópicos e o plano dia a dia da RN-08 ficam fora.
- Testes com os exemplos do documento: Diego 1, Bia 3 e Lara 15 tópicos por semana.
```

---

# Sprint 3: plano útil, landing e regras

## P3.1: plano mastigado

```text
Leia docs/estado.md primeiro. No docs/documento-mestre.pdf, leia só as páginas 13-14, 24-26 e 36.

Objetivo: RF-08, RF-09, RF-11 e RN-05. Cada item do plano precisa dizer o quê, por quê, como e quanto tempo.

Requisitos:
- Motivo em português claro, gerado no servidor a partir das respostas e da meta, gravado em reason.
- Vídeo de topic_resources. Sem vídeo validado, mostre o item sem link quebrado.
- Lista de até 10 questões do tópico, usando o mesmo caminho seguro da P1.2, com mode = 'reforco'. Mostre o gabarito só depois de responder.
- Não repita questão vista há menos de 30 dias. Diga o que acontece se o banco não tiver questões suficientes.
- Terminar a lista recalcula o plano. Abrir vídeo ou lista muda para em_andamento, e bater a meta de acerto conclui.
- Bloco semanal fixo de redação: tema oficial, cartilha e checklist das 5 competências.
- Importador simples de vídeos por CSV, no mesmo estilo da P1.4.
```

## P3.2: landing, feedback e eventos

```text
Leia docs/estado.md primeiro. No docs/documento-mestre.pdf, leia só as páginas 14-17, 20, 33-36 e 44.

Objetivo: DT-06, RF-12, RF-13 e os eventos essenciais.

Requisitos:
- Landing para 360px, com 1 CTA que leva à entrada da meta, demonstração do plano e aviso "sem vínculo com o Inep". Troque título, descrição e lang="pt-BR".
- "Isso ajudou?" no plano e "Reportar erro" na questão, em public.feedback, com o contexto da tela.
- Eventos gravados só pelo servidor, com lista fechada de nomes e propriedades, sem e-mail, nome ou texto livre. Comece pelos que montam o funil até plan_viewed e topic_completed.
- Me dê uma consulta SQL que mostre o funil e os 6 números da semana.
- Alerta de erro no front e no servidor: proponha a opção gratuita mais simples antes de instalar algo.
- Nenhum pixel de anúncio.
- Não invente depoimentos, números de usuários nem taxa de aprovação.
```

## P3.3: limites Free e Pro no servidor

```text
Leia docs/estado.md primeiro. No docs/documento-mestre.pdf, leia só as páginas 12, 14 e 26-27.

Objetivo: RF-14 e DT-11. Ligar o planGate.js ao app.

Requisitos:
- Todo limite é checado no servidor. Chamar a API direto não libera nada.
- Considere plan_expires_at. O aluno não altera plan, contadores nem weekly_reset_at.
- Free: diagnóstico rápido, top 3 no relatório, semana 1 inteira e 10 questões por semana. O paywall nunca aparece antes do primeiro plano.
- Um comando ou SQL simples para eu liberar o Pro à mão durante o beta, com Pix manual.
- Sem gateway de pagamento.
- Atualize os testes do planGate e teste uma tentativa de burlar.
```

## P3.4: privacidade e exclusão de conta

```text
Leia docs/estado.md primeiro. No docs/documento-mestre.pdf, leia só as páginas 15-17 e 44.

Objetivo: atender aos itens de privacidade do Go/No-Go.

Requisitos:
- Botões de exportar meus dados e excluir minha conta, com confirmação. A exclusão apaga os dados do aluno de verdade, e um teste confirma.
- Páginas de política de privacidade e termos, em rascunho, descrevendo só o que o app realmente coleta. Confira no código, não invente.
- Aceite no cadastro e links no rodapé.
- Marque os trechos que um advogado precisa revisar, principalmente os de menores de idade. O rascunho não substitui essa revisão.
```

## P3.5: ajustes de interface (anexe prints em 360px)

```text
Leia docs/estado.md primeiro. Anexei prints de /onboarding, /simulado, /plano e /dashboard em 360px.

Hoje /simulado e /plano são claros, e /onboarding e /dashboard são escuros. Recomende um dos dois padrões e aplique.

Faça no máximo 6 ajustes, por ordem de impacto: contraste, toque de 44px, foco visível, erro, vazio e carregando. Sem redesign, biblioteca nova ou animação. Mostre antes e depois.
```

## Curadoria (manual, comece já)

Questão, antes de ativar:
- [ ] Enunciado e alternativas iguais aos do caderno oficial
- [ ] Ano, dia, cor do caderno e número anotados
- [ ] Gabarito do mesmo caderno e da mesma cor. Item anulado fica fora
- [ ] Imagem legível em 360px, com texto alternativo
- [ ] Tópico e dificuldade definidos, com link da fonte oficial
- [ ] Texto ou imagem de terceiros marcado para revisão jurídica

Vídeo:
- [ ] Assistido inteiro, sem erro de conteúdo
- [ ] Trata do subtópico, não da matéria toda
- [ ] Até uns 30 minutos, com áudio bom
- [ ] Público, sem login ou pagamento, e abre no celular
- [ ] Título, canal, link e duração anotados

---

# Sprint 4: auditoria e beta

## P4.1: auditoria antes do beta

```text
Leia docs/estado.md primeiro. Leia o docs/documento-mestre.pdf inteiro: nesta tarefa vale a pena.

Você está auditando, não implementando. Não altere código.

Confira:
1. DT-01 a DT-14 e RN-01 a RN-07.
2. Segurança: gabarito na rede e no bundle, acesso entre usuários, sessão anônima, limites Free/Pro, chave de servidor no cliente e dados pessoais em eventos.
3. Diferença entre migrations e supabase/raio-x.txt.
4. Cada item do Go/No-Go da página 44.

Rode testes, lint, build e o fluxo completo num banco local. Não aceite como pronto só porque o docs/estado.md diz: prove com arquivo e linha ou com o resultado do teste.

Entregue: tabela com OK, PARCIAL, BLOQUEADOR ou NÃO VERIFICADO e a evidência de cada um, as correções obrigatórias em ordem e o veredito GO ou NO-GO. Liste à parte o que só eu consigo testar, no celular ou no painel.
```

## P4.2: roteiro do beta (resposta direta)

```text
Crie um roteiro de 20 minutos para eu observar 5 estudantes usando o EzyPass no próprio celular, sem ajudar. Fluxo: landing, meta, diagnóstico rápido, plano, primeira tarefa e cadastro.

Para cada passo: o que pedir, o que observar e o que anotar. No fim, 5 perguntas sobre o que a pessoa fez, sem pedir opinião.

Inclua uma tabela de triagem: corrigir hoje (perde dados, expõe dados, trava o fluxo), corrigir na semana (atrapalha a ativação) e anotar para depois. Se a pessoa for menor de idade, lembre o que devo combinar antes com o responsável.
```

---

# Sprint 5: depois do beta

## P5.1: gargalo da semana (resposta direta)

```text
Números da semana, com a quantidade absoluta e a da semana anterior:
- diagnósticos iniciados:
- concluídos:
- ativados:
- blocos do diagnóstico completo (se já existir):
- alunos com 1+ tópico concluído:
- receita:
Frases ou problemas ouvidos: [colar]

Ache o primeiro gargalo nesta ordem: conclusão do diagnóstico, uso do plano, retenção, pagamento, aquisição. Diga se a amostra permite concluir algo ou se é ruído. Proponha uma única mudança, a menor possível, com a métrica, o prazo e o critério para manter ou descartar.
```

## P5.2: correção pontual

```text
Leia docs/estado.md primeiro.

Problema: [o que acontece]
Esperado: [o que deveria acontecer]
Como repetir: [passos]
Erro exato do terminal ou navegador: [colar, sem chaves nem dados de alunos]

Reproduza com um teste que falha, explique a causa em 2 frases e corrija com a menor mudança possível. Se não conseguir reproduzir, diga o que falta em vez de tentar adivinhar.
```

## P5.3: diagnóstico completo e plano até a prova

Só depois do beta. O documento marca o RF-05 como Must e coloca no beta, mas ele exige banco cheio. É a parte paga do Pro: decida antes de cobrar.

```text
Leia docs/estado.md primeiro. No docs/documento-mestre.pdf, leia só as páginas 9, 13-14, 18-19 e 26-29.

Objetivo: RF-05 e RN-08. Antes de codar, diga se o banco atual tem questões suficientes e proponha o menor recorte que já entrega valor.
```

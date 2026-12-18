# EzyPass — Escopo do MVP

## Objetivo
Aplicativo web responsivo (mobile-first) focado em ajudar estudantes a **passar** em vestibulares, ENEM e concursos públicos de forma direta e "mastigada", economizando tempo e priorizando o que realmente pesa na nota.

## Prova Piloto (MVP)
- **ENEM** (lógica de consistência/TRI: priorizar questões fáceis e médias antes de avançar para difíceis).

## Perfis de Meta / Concorrência (Piloto)
1. **Altíssima concorrência (ex.: Medicina — USP):** exige teto elevado de acerto, foco rigoroso em zerar erros em fáceis/médias e margem mínima de chute.
2. **Concorrência moderada:** foca primeiro no núcleo de maior peso para bater a nota de corte com eficiência dentro do tempo disponível.

## Fluxo Principal (5 Telas)
1. Onboarding (prova alvo, curso/cargo, horas/semana).
2. Simulado Diagnóstico e Catálogo de Provas Anteriores (com timer, nível de confiança obrigatório: `conviccao` | `chute` | `nao_sabia`, motivo rápido e nota opcional).
3. Painel de Diagnóstico (Crítico, Atenção/Risco, Ajuste fino, Dominado).
4. Plano Semanal Mastigado (links curados do YouTube, tarefas, progresso e recompensas leves de consistência).
5. Bateria de Reforço filtrada por subtópico.

## Fora do MVP (V2)
- Scraping/busca automática ampla de provas e notas de corte em tempo real.
- Geração de questões inéditas e explicações sob demanda via LLM.
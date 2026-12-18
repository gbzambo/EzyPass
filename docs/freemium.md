# EzyPass — Regras Freemium e Anti-Burla

## Divisão de Planos
| Recurso | Free | Pro (Assinatura) |
| :--- | :--- | :--- |
| Objetivos ativos | 1 | Múltiplos |
| Simulado diagnóstico | 1 inicial | Ilimitados |
| Relatório de diagnóstico | Top 3 prioridades | Mapa completo por subtópico |
| Plano de estudos | Semana 1 (ciclo inicial) | Dinâmico até a prova |
| Exercícios de reforço | Limite curto semanal (5–10 questões) | Ilimitados |

## Regras de Segurança (Anti-Burla)
- **Nunca confiar no front-end:** checagem de `plan`, `plan_expires_at` e `weekly_questions_used` acontece sempre no back-end/banco.
- **Nunca enviar dados Pro escondidos via CSS/JS.**
- Contadores e tentativas ficam persistidos no banco de dados (nunca em `localStorage`).
- Login com verificação de e-mail/OAuth para dificultar contas falsas.
- Atualização de status `pro` feita apenas via webhook autenticado do gateway de pagamento.
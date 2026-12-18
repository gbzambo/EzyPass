# EzyPass — Arquitetura Inicial

## Stack Sugerida (MVP enxuto e gratuito)
- **Front-end:** React / Next.js (mobile-first)
- **Back-end / Banco / Auth:** Supabase (PostgreSQL + Auth + RLS)
- **Testes Unitários:** Vitest ou Jest (focado no motor de priorização)
- **Versionamento:** Git / GitHub (commits pequenos por tarefa)

## Entidades Principais
- `profiles`: `id`, `user_id`, `exam_target_id`, `target_course`, `hours_per_week`, `plan`, `plan_expires_at`, `weekly_questions_used`
- `exams` / `exam_profiles`: `id`, `name`, `category`, `scoring_model`, `target_seconds_per_question`, `subject_weights`
- `topics`: `id`, `subject`, `subtopic`, `exam_weight`
- `topic_resources`: `id`, `topic_id`, `title`, `channel_name`, `youtube_url`, `duration_minutes`
- `questions`: `id`, `exam_id`, `year`, `topic_id`, `difficulty_estimate`, `statement`, `options_json`, `correct_option`
- `attempts`: `id`, `user_id`, `exam_id`, `mode`, `started_at`, `finished_at`
- `attempt_answers`: `id`, `attempt_id`, `question_id`, `selected_option`, `is_correct`, `time_spent_seconds`, `confidence`, `error_reason_tag`, `user_note`
- `study_plan_items`: `id`, `user_id`, `topic_id`, `priority_score`, `status`, `scheduled_week`

## Diretriz Técnica
- O motor de cálculo de prioridade deve ser uma **função pura** em `src/core/`, desacoplada da interface, para facilitar testes unitários.
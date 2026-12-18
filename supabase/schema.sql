-- EzyPass schema (Supabase / PostgreSQL)
create extension if not exists pgcrypto;

-- ===== Catálogo =====
create table public.exam_profiles (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category text not null,
  scoring_model text not null,
  target_seconds_per_question int,
  subject_weights jsonb not null default '{}'::jsonb
);

create table public.topics (
  id uuid primary key default gen_random_uuid(),
  subject text not null,
  subtopic text not null,
  exam_weight numeric not null default 1.0
);

create table public.topic_resources (
  id uuid primary key default gen_random_uuid(),
  topic_id uuid not null references public.topics(id) on delete cascade,
  title text not null,
  channel_name text,
  youtube_url text,
  duration_minutes int
);

create table public.questions (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references public.exam_profiles(id) on delete cascade,
  year int,
  topic_id uuid references public.topics(id) on delete set null,
  difficulty_estimate text check (difficulty_estimate in ('easy','medium','hard')),
  statement text not null,
  options_json jsonb not null,
  correct_option text not null
);

-- ===== Dados do usuário =====
create table public.profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  exam_target_id uuid references public.exam_profiles(id) on delete set null,
  target_course text,
  competition_tier text check (competition_tier in ('moderate','high','ultra_high')),
  hours_per_week int check (hours_per_week >= 0),
  plan text not null default 'free' check (plan in ('free','pro')),
  plan_expires_at timestamptz,
  weekly_questions_used int not null default 0,
  weekly_reset_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  exam_id uuid references public.exam_profiles(id) on delete set null,
  mode text not null check (mode in ('diagnostico','prova_anterior','reforco')),
  started_at timestamptz not null default now(),
  finished_at timestamptz
);

create table public.attempt_answers (
  id uuid primary key default gen_random_uuid(),
  attempt_id uuid not null references public.attempts(id) on delete cascade,
  question_id uuid not null references public.questions(id) on delete cascade,
  selected_option text,
  is_correct boolean,
  time_spent_seconds int,
  confidence text check (confidence in ('conviccao','chute','nao_sabia')),
  error_reason_tag text,
  user_note text,
  unique (attempt_id, question_id)
);

create table public.study_plan_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  topic_id uuid not null references public.topics(id) on delete cascade,
  priority_score numeric not null default 0,
  status text not null default 'pendente' check (status in ('pendente','em_andamento','concluido')),
  scheduled_week int
);

create index on public.attempts (user_id);
create index on public.attempt_answers (attempt_id);
create index on public.study_plan_items (user_id, scheduled_week);
create index on public.questions (exam_id, topic_id);

-- ===== RLS =====
alter table public.profiles enable row level security;
alter table public.attempts enable row level security;
alter table public.attempt_answers enable row level security;
alter table public.study_plan_items enable row level security;

alter table public.exam_profiles enable row level security;
alter table public.topics enable row level security;
alter table public.topic_resources enable row level security;
alter table public.questions enable row level security;

-- Catálogo: somente leitura para usuários autenticados
create policy "catalog_read" on public.exam_profiles for select to authenticated using (true);
create policy "catalog_read" on public.topics for select to authenticated using (true);
create policy "catalog_read" on public.topic_resources for select to authenticated using (true);
create policy "catalog_read" on public.questions for select to authenticated using (true);

-- profiles
create policy "profiles_select_own" on public.profiles for select to authenticated
  using (user_id = auth.uid());
create policy "profiles_insert_own" on public.profiles for insert to authenticated
  with check (user_id = auth.uid());
create policy "profiles_update_own" on public.profiles for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- attempts
create policy "attempts_all_own" on public.attempts for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- attempt_answers (isolamento via attempt do próprio usuário)
create policy "attempt_answers_all_own" on public.attempt_answers for all to authenticated
  using (exists (select 1 from public.attempts a where a.id = attempt_id and a.user_id = auth.uid()))
  with check (exists (select 1 from public.attempts a where a.id = attempt_id and a.user_id = auth.uid()));

-- study_plan_items
create policy "study_plan_items_all_own" on public.study_plan_items for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Política de billing: plan / plan_expires_at só mudam via backend (service_role / webhook de pagamento).
-- RLS não restringe colunas, então o trigger abaixo bloqueia o role "authenticated".
create or replace function public.guard_profile_billing()
returns trigger language plpgsql as $$
begin
  if current_user = 'authenticated' then
    if tg_op = 'INSERT' then
      new.plan := 'free';
      new.plan_expires_at := null;
      new.weekly_questions_used := 0;
    elsif new.plan is distinct from old.plan
       or new.plan_expires_at is distinct from old.plan_expires_at
       or new.weekly_questions_used is distinct from old.weekly_questions_used then
      raise exception 'plan, plan_expires_at e weekly_questions_used são gerenciados pelo servidor';
    end if;
  end if;
  return new;
end $$;

create trigger trg_guard_profile_billing
  before insert or update on public.profiles
  for each row execute function public.guard_profile_billing();
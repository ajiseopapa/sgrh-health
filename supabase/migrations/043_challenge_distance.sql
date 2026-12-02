-- ============================================================
-- 043_challenge_distance.sql — 챌린지 기준에 '거리' 추가
--   challenges.metric           : 'distance' 허용(기존 sessions·minutes·active_days 그대로)
--   challenges.exercise_type_id : 거리를 셀 종목(예: 달리기). 그 종목으로 기록한 거리(km)만 더함
-- 종목이 지워지면 null 이 되고 그 챌린지 진척은 0으로 보임(기록 있는 종목은 원래 못 지움).
-- ⚠️ 운영은 TK님이 직접 실행. 배포 전·후 아무 때나 가능
--    (실행 전 앱: 기존 챌린지는 그대로, '거리'로 열기만 "준비 중이에요").
-- 여러 번 실행해도 결과 같음. 표 접근 규칙(RLS on·정책 0·공개 권한 없음)은 024 그대로.
-- 되돌리기(거리 챌린지가 없을 때만):
--   alter table public.challenges drop column if exists exercise_type_id;
--   alter table public.challenges drop constraint if exists challenges_metric_check;
--   alter table public.challenges add constraint challenges_metric_check check (metric in ('sessions','minutes','active_days'));
-- ============================================================

alter table public.challenges drop constraint if exists challenges_metric_check;
alter table public.challenges
  add constraint challenges_metric_check check (metric in ('sessions', 'minutes', 'active_days', 'distance'));

alter table public.challenges
  add column if not exists exercise_type_id uuid references public.exercise_types(id) on delete set null;
create index if not exists challenges_exercise_type_idx on public.challenges (exercise_type_id);

-- 확인: 새 칸 1, 거리 허용 1, 정책 0, 공개 권한 0
select
  (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'challenges'
     and column_name = 'exercise_type_id') as new_col,
  (select count(*) from pg_constraint where conname = 'challenges_metric_check'
     and pg_get_constraintdef(oid) like '%distance%') as distance_allowed,
  (select count(*) from pg_policies where schemaname = 'public' and tablename = 'challenges') as policies,
  (select count(*) from information_schema.role_table_grants where table_schema = 'public'
     and table_name = 'challenges' and grantee in ('anon', 'authenticated')) as public_grants;

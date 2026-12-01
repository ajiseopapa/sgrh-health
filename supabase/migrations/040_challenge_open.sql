-- ============================================================
-- 040_challenge_open.sql — 직원 누구나 챌린지 열기
--   challenges.created_by : 연 직원(관리자가 연 챌린지는 null)
--   challenges.meetup     : 모임 안내(선택, 예: "화·목 저녁 7시 온천천 입구, 각자 해도 OK")
-- ⚠️ 운영은 TK님이 직접 실행. 배포 전·후 아무 때나 가능
--    (실행 전 앱: 챌린지 목록은 그대로 보이고, 직원이 '챌린지 열기'를 누르면 "준비 중이에요").
-- 여러 번 실행해도 결과 같음. 표 접근 규칙(RLS on·정책 0·공개 권한 없음)은 024 그대로.
-- 되돌리기(직원이 연 챌린지는 관리자가 연 것처럼 남음):
--   alter table public.challenges drop column if exists meetup;
--   alter table public.challenges drop column if exists created_by;
-- ============================================================

alter table public.challenges
  add column if not exists created_by uuid references public.employees(id) on delete set null;
alter table public.challenges
  add column if not exists meetup text;

alter table public.challenges drop constraint if exists challenges_meetup_len;
alter table public.challenges
  add constraint challenges_meetup_len check (meetup is null or char_length(meetup) <= 80);

create index if not exists challenges_created_by_idx on public.challenges (created_by);

-- 확인: 두 칸이 있으면 2, 정책 0, 공개 권한 0
select
  (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'challenges'
     and column_name in ('created_by', 'meetup')) as new_cols,
  (select count(*) from pg_policies where schemaname = 'public' and tablename = 'challenges') as policies,
  (select count(*) from information_schema.role_table_grants where table_schema = 'public'
     and table_name = 'challenges' and grantee in ('anon', 'authenticated')) as public_grants;

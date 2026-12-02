-- ============================================================
-- 042_step_sync.sql — 걸음 수 연동(아이폰 단축어): 직원별 연동 코드 · 날짜별 걸음 수
-- ⚠️ 운영은 TK님이 직접 실행. 배포 전·후 아무 때나 가능(실행 전 앱은 "걸음 수 연동은 준비 중" 안내).
--    여러 번 실행해도 결과 같음.
--
-- 원칙
--  · 기존 테이블·데이터는 바꾸지 않습니다(새 표 2개).
--  · 연동 코드는 원문을 저장하지 않고 sha256 해시만 저장(유출돼도 코드 복원 불가). 한 직원 한 개, 새로 받으면 옛 코드는 무효.
--  · 걸음 수는 직원·날짜(서울 기준)마다 한 줄. 같은 날 여러 번 보내면 큰 값을 남김(하루 걸음은 줄지 않음).
--  · 걸음 수는 지금은 '보기용' — 운동 기록·순위·나무·햇빛에는 넣지 않습니다.
--  · 서버(service_role)만 접근: RLS 켜고 정책 없음 + 공개 역할 권한 회수.
-- 되돌리기:
--   drop table if exists public.step_logs;
--   drop table if exists public.step_tokens;
-- ============================================================

create table if not exists public.step_tokens (
  employee_id  uuid primary key references public.employees(id) on delete cascade,
  token_hash   text not null unique,
  created_at   timestamptz not null default now(),
  last_used_at timestamptz
);

create table if not exists public.step_logs (
  employee_id uuid not null references public.employees(id) on delete cascade,
  day         date not null,
  steps       integer not null check (steps between 0 and 100000),
  source      text not null default 'ios-shortcut' check (char_length(source) <= 20),
  updated_at  timestamptz not null default now(),
  primary key (employee_id, day)
);

create index if not exists step_logs_day_idx on public.step_logs (day);

alter table public.step_tokens enable row level security;
alter table public.step_logs   enable row level security;
revoke all on table public.step_tokens from anon, authenticated;
revoke all on table public.step_logs   from anon, authenticated;

-- 확인: 표 2개, 정책 0개, 공개 역할 권한 0개
select
  (select count(*) from information_schema.tables where table_schema = 'public' and table_name in ('step_tokens', 'step_logs')) as has_tables,
  (select count(*) from pg_policies where schemaname = 'public' and tablename in ('step_tokens', 'step_logs')) as policies,
  (select count(*) from information_schema.role_table_grants
    where table_schema = 'public' and table_name in ('step_tokens', 'step_logs') and grantee in ('anon', 'authenticated')) as public_grants;

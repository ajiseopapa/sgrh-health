-- ============================================================
-- 041_department_groups.sql — 부서 대분류(진료부·간호부·진료지원부·행정부 등)
--   department_groups      : 대분류 이름·순서
--   departments.group_id   : 부서가 속한 대분류(없으면 '대분류 없음')
-- 대분류를 지우면 그 안 부서는 지워지지 않고 '대분류 없음'으로 남음(on delete set null).
-- ⚠️ 운영은 TK님이 직접 실행. 배포 전·후 아무 때나 가능
--    (실행 전 앱: 부서 화면은 대분류 없이 한 묶음으로 보이고, 대분류 만들기·변경은 "준비 중이에요").
-- 여러 번 실행해도 결과 같음. 표 접근 규칙(RLS on·정책 0·공개 권한 없음)은 024와 같게.
-- 되돌리기:
--   alter table public.departments drop column if exists group_id;
--   drop table if exists public.department_groups;
-- ============================================================

create table if not exists public.department_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);
alter table public.department_groups drop constraint if exists department_groups_name_len;
alter table public.department_groups
  add constraint department_groups_name_len check (char_length(name) between 1 and 20);

alter table public.department_groups enable row level security;
revoke all on table public.department_groups from anon, authenticated;

alter table public.departments
  add column if not exists group_id uuid references public.department_groups(id) on delete set null;
create index if not exists departments_group_id_idx on public.departments (group_id);

-- 확인: 표 1·칸 1, 정책 0, 공개 권한 0
select
  (select count(*) from information_schema.tables where table_schema = 'public' and table_name = 'department_groups') as new_table,
  (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'departments' and column_name = 'group_id') as new_col,
  (select count(*) from pg_policies where schemaname = 'public' and tablename = 'department_groups') as policies,
  (select count(*) from information_schema.role_table_grants where table_schema = 'public'
     and table_name = 'department_groups' and grantee in ('anon', 'authenticated')) as public_grants;

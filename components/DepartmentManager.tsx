'use client'

// 관리자: 부서 — 세계로톡 관리자 화면처럼 왼쪽 대분류·부서 목록 / 오른쪽 고른 부서의 직원(12-01 TK)
//   대분류(041): 만들기·이름 변경·삭제(안의 부서는 '대분류 없음'으로)
//   부서: 만들기·이름 변경·대분류 변경·다른 부서로 합치기·지우기, 직원별 부서 이동, 모두 다른 부서로 이동
//   인사팀 확인 인원: 인원은 직원 수나 배정 인원으로 추정하지 않음. 입력한 달만 부서 참여율, 없으면 "인원 정보 없음"
// PC는 두 칸, 폰은 목록 → 누르면 상세(뒤로).
import { useEffect, useMemo, useRef, useState } from 'react'
import { api } from '@/lib/api'
import { useDialog } from '@/lib/dialog'
import { Empty, Loading, Notice } from '@/lib/ui'
import { SHOW_DEPT_GARDEN } from '@/lib/game'

interface Head { year_month: string; headcount: number; source: string | null; updated_at: string }
interface Member { id: string; name: string; number: string; since: string; retired: boolean }
interface Dept { id: string; name: string; sort_order: number; group_id: string | null; members: number; memberList?: Member[]; headcount: Head | null; headcounts: Head[] }
interface Group { id: string; name: string; sort_order: number }
interface Mismatch { id: string; name: string; participants: number; headcount: number | null }
interface GardenNotice { departmentId: string; name: string; status: 'no_headcount' | 'check_needed'; participants: number; headcount: number | null }
type Msg = { tone: 'error' | 'success'; text: string } | null
const NONE = '__none__'

export default function DepartmentManager() {
  const dialog = useDialog()
  const [list, setList] = useState<Dept[] | null>(null)
  const [groups, setGroups] = useState<Group[]>([])
  const [groupsReady, setGroupsReady] = useState(true)
  const [mismatches, setMismatches] = useState<Mismatch[]>([])
  const [gardenNotices, setGardenNotices] = useState<GardenNotice[]>([])
  const [failed, setFailed] = useState(false)
  const [ym, setYm] = useState('')
  const [msg, setMsg] = useState<Msg>(null)
  const [sel, setSel] = useState<string | null>(null)
  const [adding, setAdding] = useState<'group' | 'dept' | null>(null)
  const [newName, setNewName] = useState('')
  const [newGroup, setNewGroup] = useState('')
  const [groupEdit, setGroupEdit] = useState<{ id: string; name: string } | null>(null)
  const paneRef = useRef<HTMLDivElement>(null)
  // 폰: 부서를 누르면 목록 대신 상세가 나오니 그 위치로 올림
  const pick = (id: string | null) => { setSel(id); setMsg(null); if (window.innerWidth < 1024) requestAnimationFrame(() => paneRef.current?.scrollIntoView({ block: 'start' })) }

  async function load() {
    const r = await api<{ yearMonth: string; departments: Dept[]; groups?: Group[]; groupsReady?: boolean; mismatches: Mismatch[] }>('/api/admin/departments')
    if (!r.ok) { setMsg({ tone: 'error', text: r.message }); setFailed(true); setList([]); return }
    setFailed(false)
    setList(r.data.departments)
    setGroups(r.data.groups ?? [])
    setGroupsReady(r.data.groupsReady !== false)
    setMismatches(r.data.mismatches ?? [])
    setYm((v) => v || r.data.yearMonth)
    if (!SHOW_DEPT_GARDEN) { setGardenNotices([]); return }
    const g = await api<{ notices: GardenNotice[] }>('/api/admin/garden')
    setGardenNotices(g.ok ? g.data.notices ?? [] : [])
  }
  useEffect(() => { load() }, [])

  // 대분류 순서대로 묶고, 대분류 없는 부서는 맨 끝 '대분류 없음'
  const sections = useMemo(() => {
    const ds = list ?? []
    const out = groups.map((g) => ({ group: g as Group | null, depts: ds.filter((d) => d.group_id === g.id) }))
    const known = new Set(groups.map((g) => g.id))
    const rest = ds.filter((d) => !d.group_id || !known.has(d.group_id))
    if (rest.length || groups.length === 0) out.push({ group: null, depts: rest })
    return out
  }, [list, groups])
  const total = (list ?? []).reduce((n, d) => n + d.members, 0)
  const current = list?.find((d) => d.id === sel) ?? null

  async function run(p: Promise<{ ok: boolean; message?: string }>, success: string) {
    const r = await p
    if (!r.ok) { setMsg({ tone: 'error', text: r.message || '저장하지 못했어요.' }); return false }
    await load()
    setMsg({ tone: 'success', text: success })
    return true
  }

  async function addNew() {
    const name = newName.trim()
    if (!name) return
    const ok = adding === 'group'
      ? await run(api('/api/admin/department-groups', { method: 'POST', body: { name } }), `대분류 '${name}'을 만들었어요.`)
      : await run(api('/api/admin/departments', { method: 'POST', body: { name, groupId: newGroup && newGroup !== NONE ? newGroup : null } }), `부서 '${name}'을 만들었어요.`)
    if (ok) { setNewName(''); setAdding(null) }
  }

  async function renameGroup() {
    if (!groupEdit) return
    const ok = await run(api(`/api/admin/department-groups/${groupEdit.id}`, { method: 'PATCH', body: { name: groupEdit.name } }), '대분류 이름을 바꿨어요.')
    if (ok) setGroupEdit(null)
  }

  async function removeGroup(g: Group, n: number) {
    const yes = await dialog.confirm({
      title: `대분류 '${g.name}'을 지울까요?`,
      message: n ? `안의 부서 ${n}개는 지워지지 않고 '대분류 없음'으로 옮겨져요.` : '안에 부서가 없어요.',
      confirmText: '지우기', tone: 'danger',
    })
    if (yes) await run(api(`/api/admin/department-groups/${g.id}`, { method: 'DELETE' }), `대분류 '${g.name}'을 지웠어요.`)
  }

  const deptOptions = (exclude?: string) => sections.map((s) => (
    <optgroup key={s.group?.id ?? NONE} label={s.group?.name ?? '대분류 없음'}>
      {s.depts.filter((d) => d.id !== exclude).map((d) => <option key={d.id} value={d.id}>{d.name} ({d.members}명)</option>)}
    </optgroup>
  ))

  if (!list) return <Loading />
  if (failed) return msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : null

  const listPane = (
    <div className="rounded-2xl border border-line bg-paper">
      <p className="px-4 pb-1 pt-3.5 text-[13px] font-semibold text-ink-500">세계로병원 · 배정 {total}명</p>
      {list.length === 0 && <div className="px-4 pb-4"><Empty title="아직 부서가 없어요." desc="위 '+ 부서'로 만들어 주세요." /></div>}
      {sections.map((s) => {
        const sum = s.depts.reduce((n, d) => n + d.members, 0)
        const g = s.group
        return (
          <div key={g?.id ?? NONE} className="pb-1">
            {groupEdit && g && groupEdit.id === g.id ? (
              <div className="flex items-center gap-2 px-3 pt-3">
                <input value={groupEdit.name} onChange={(e) => setGroupEdit({ ...groupEdit, name: e.target.value })} maxLength={20} className="input-field flex-1 py-1.5 text-[14px]" aria-label="대분류 이름" autoFocus />
                <button onClick={renameGroup} className="pill-action text-ink-900">저장</button>
                <button onClick={() => setGroupEdit(null)} className="pill-action -ml-2 text-ink-500">취소</button>
              </div>
            ) : (
              <div className="flex items-center gap-1 px-4 pt-3">
                <p className="flex-1 text-[14px] font-bold text-ink-900">{g?.name ?? (groups.length ? '대분류 없음' : '부서')}</p>
                {g && <button onClick={() => setGroupEdit({ id: g.id, name: g.name })} className="min-h-[32px] px-1.5 text-[12px] text-ink-500 hover:text-ink-900">이름 변경</button>}
                {g && <button onClick={() => removeGroup(g, s.depts.length)} className="min-h-[32px] px-1.5 text-[12px] text-ink-500 hover:text-red-700">삭제</button>}
                <span className="w-8 text-right text-[13px] tabular-nums text-ink-500">{sum}</span>
              </div>
            )}
            <ul className="mt-1 px-2">
              {s.depts.map((d) => (
                <li key={d.id}>
                  <button onClick={() => pick(d.id)} aria-current={sel === d.id ? 'true' : undefined}
                    className={`flex min-h-[40px] w-full items-center justify-between rounded-lg px-3 text-left text-[14px] transition-colors ${
                      sel === d.id ? 'bg-brand-100 font-bold text-ink-900' : 'text-ink-700 hover:bg-ink-50'}`}>
                    <span className="min-w-0 truncate">{d.name}</span>
                    <span className="ml-2 shrink-0 tabular-nums text-ink-500">{d.members}</span>
                  </button>
                </li>
              ))}
              {s.depts.length === 0 && <li className="px-3 py-2 text-[13px] text-ink-400">부서 없음</li>}
            </ul>
          </div>
        )
      })}
    </div>
  )

  return (
    <div className="space-y-5">
      {/* 위: 만들기 + 기준 월 */}
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={() => { setAdding(adding === 'group' ? null : 'group'); setNewName('') }} className="btn-secondary w-auto flex-none px-4">+ 대분류</button>
        <button onClick={() => { setAdding(adding === 'dept' ? null : 'dept'); setNewName(''); setNewGroup(current?.group_id ?? '') }} className="btn-secondary w-auto flex-none px-4">+ 부서</button>
        <label className="ml-auto flex items-center gap-2 text-[13px] text-ink-600">
          인사팀 인원 기준 월
          <input type="month" value={ym} onChange={(e) => setYm(e.target.value)} className="input-field w-auto py-1.5 text-[14px]" />
        </label>
      </div>
      {adding && (
        <div className="flex flex-wrap gap-2 rounded-2xl border border-line p-3">
          <input value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addNew()} autoFocus
            maxLength={adding === 'group' ? 20 : 30} placeholder={adding === 'group' ? '대분류 이름 (예: 진료부)' : '부서 이름'} className="input-field min-w-[160px] flex-1" aria-label="새 이름" />
          {adding === 'dept' && groups.length > 0 && (
            <select value={newGroup} onChange={(e) => setNewGroup(e.target.value)} className="input-field w-auto" aria-label="대분류">
              <option value="">대분류 없음</option>
              {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
          )}
          <button onClick={addNew} disabled={!newName.trim()} className="btn-primary w-auto px-5">만들기</button>
        </div>
      )}
      {!groupsReady && <Notice tone="info">대분류 기능은 DB 041을 실행하면 켜져요. 지금은 부서만 보여요.</Notice>}
      {mismatches.length > 0 && (
        <div role="alert" className="border-l-2 border-red-700 pl-3">
          <p className="text-[14px] font-bold text-red-700">인원 확인 필요 {mismatches.length}개 부서</p>
          <ul className="mt-1 space-y-0.5 text-[13px] text-ink-700">
            {mismatches.map((m) => <li key={m.id}>{m.name}: 이번 달 참여 {m.participants}명 &gt; 인사팀 인원 {m.headcount}명</li>)}
          </ul>
        </div>
      )}
      {gardenNotices.length > 0 && (
        <div className="border-l-2 border-ink-300 pl-3">
          <p className="text-[14px] font-bold text-ink-900">이번 주 부서 정원 목표를 못 정한 부서 {gardenNotices.length}개</p>
          <ul className="mt-1 space-y-0.5 text-[13px] text-ink-700">
            {gardenNotices.map((n) => <li key={n.departmentId}>{n.name}: {n.status === 'no_headcount' ? '이번 달 인사팀 인원 정보 없음' : `참여 ${n.participants}명 > 인사팀 인원 ${n.headcount}명`}</li>)}
          </ul>
        </div>
      )}
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}

      <div ref={paneRef} className="scroll-mt-4 lg:grid lg:grid-cols-[280px_minmax(0,1fr)] lg:items-start lg:gap-5">
        <div className={current ? 'hidden lg:block' : ''}>{listPane}</div>
        <div className={current ? '' : 'hidden lg:block'}>
          {current ? (
            <DeptDetail key={current.id} d={current} ym={ym} groups={groups} groupsReady={groupsReady}
              groupName={groups.find((g) => g.id === current.group_id)?.name ?? null}
              deptOptions={deptOptions} onBack={() => pick(null)} run={run}
              onGone={() => setSel(null)} />
          ) : (
            <div className="rounded-2xl border border-dashed border-line p-8 text-center text-[14px] text-ink-500">왼쪽에서 부서를 고르면 소속 직원이 보여요.</div>
          )}
        </div>
      </div>
    </div>
  )
}

function DeptDetail({ d, ym, groups, groupsReady, groupName, deptOptions, onBack, run, onGone }: {
  d: Dept; ym: string; groups: Group[]; groupsReady: boolean; groupName: string | null
  deptOptions: (exclude?: string) => JSX.Element[]
  onBack: () => void
  run: (p: Promise<{ ok: boolean; message?: string }>, success: string) => Promise<boolean>
  onGone: () => void
}) {
  const dialog = useDialog()
  const [mode, setMode] = useState<'rename' | 'group' | 'moveAll' | 'merge' | null>(null)
  const [name, setName] = useState(d.name)
  const [grp, setGrp] = useState(d.group_id ?? '')
  const [target, setTarget] = useState('')
  const [moving, setMoving] = useState<string | null>(null)
  const [moveTo, setMoveTo] = useState('')
  const [fix, setFix] = useState(true)
  const h = d.headcounts.find((x) => x.year_month === ym)
  const [hc, setHc] = useState(h ? String(h.headcount) : '')
  const [src, setSrc] = useState(h?.source ?? '')
  useEffect(() => { setHc(h ? String(h.headcount) : ''); setSrc(h?.source ?? '') }, [ym]) // eslint-disable-line react-hooks/exhaustive-deps
  const people = d.memberList ?? []

  const toggle = (m: typeof mode) => { setMode(mode === m ? null : m); setTarget('') }

  async function moveOne(m: Member) {
    if (!moveTo) return
    const ok = await run(api(`/api/admin/employees/${m.id}/department`, { method: 'POST', body: { departmentId: moveTo, correct: fix } }),
      `${m.name} 님을 옮겼어요${fix ? '(처음부터 그 부서로)' : '(오늘부터)'}.`)
    if (ok) { setMoving(null); setMoveTo('') }
  }

  async function moveAll() {
    if (!target) return
    const yes = await dialog.confirm({
      title: `${d.name} ${d.members}명을 모두 옮길까요?`,
      message: '지금 소속인 직원을 처음부터 고른 부서 소속으로 바꿔요(이동 이력 없음). 이 부서는 남아요.',
      confirmText: '모두 옮기기',
    })
    if (yes && await run(api(`/api/admin/departments/${d.id}/merge`, { method: 'POST', body: { intoId: target, keep: true } }), `${d.name} 직원을 모두 옮겼어요.`)) setMode(null)
  }

  async function merge() {
    if (!target) return
    const yes = await dialog.confirm({
      title: `'${d.name}'을 다른 부서에 합칠까요?`,
      message: `${d.name} 소속 직원(지난 이력 포함)을 처음부터 고른 부서 소속으로 바꾸고, ${d.name} 부서는 지워요. 인사팀 인원 자료도 함께 지워져요.`,
      confirmText: '합치기', tone: 'danger',
    })
    if (yes && await run(api(`/api/admin/departments/${d.id}/merge`, { method: 'POST', body: { intoId: target } }), `${d.name}을 합치고 지웠어요.`)) onGone()
  }

  async function remove() {
    const yes = await dialog.confirm({ title: `'${d.name}' 부서를 지울까요?`, message: '소속 이력이 없는 부서만 지울 수 있어요. 인사팀 인원 자료도 함께 지워져요.', confirmText: '지우기', tone: 'danger' })
    if (yes && await run(api(`/api/admin/departments/${d.id}`, { method: 'DELETE' }), `${d.name} 부서를 지웠어요.`)) onGone()
  }

  return (
    <div className="space-y-4">
      <button onClick={onBack} className="pill-action -ml-2.5 text-ink-700 lg:hidden">‹ 부서 목록</button>
      <div className="rounded-2xl border border-line bg-paper">
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-line px-5 py-4">
          <div className="min-w-0">
            <p className="text-[12px] text-ink-500">{groupName ?? '대분류 없음'}</p>
            <p className="text-[19px] font-extrabold tracking-[-0.02em] text-ink-900">{d.name} <span className="text-[14px] font-normal text-ink-500">{d.members}명</span></p>
          </div>
          <div className="flex gap-1.5">
            <button onClick={() => toggle('rename')} className="btn-secondary min-h-[36px] w-auto flex-none px-3 text-[13px]">이름 변경</button>
            {groupsReady && groups.length > 0 && <button onClick={() => toggle('group')} className="btn-secondary min-h-[36px] w-auto flex-none px-3 text-[13px]">대분류 변경</button>}
          </div>
        </div>
        {mode === 'rename' && (
          <div className="flex gap-2 border-b border-line px-5 py-3">
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={30} className="input-field flex-1 py-2" aria-label="부서 이름" autoFocus />
            <button disabled={!name.trim() || name.trim() === d.name} className="btn-primary w-auto px-4"
              onClick={async () => { if (await run(api(`/api/admin/departments/${d.id}`, { method: 'PATCH', body: { name: name.trim() } }), '부서 이름을 바꿨어요.')) setMode(null) }}>저장</button>
          </div>
        )}
        {mode === 'group' && (
          <div className="flex gap-2 border-b border-line px-5 py-3">
            <select value={grp} onChange={(e) => setGrp(e.target.value)} className="input-field flex-1 py-2" aria-label="대분류">
              <option value="">대분류 없음</option>
              {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
            <button disabled={grp === (d.group_id ?? '')} className="btn-primary w-auto px-4"
              onClick={async () => { if (await run(api(`/api/admin/departments/${d.id}`, { method: 'PATCH', body: { groupId: grp || null } }), '대분류를 바꿨어요.')) setMode(null) }}>저장</button>
          </div>
        )}

        {people.length === 0 ? (
          <p className="px-5 py-6 text-[14px] text-ink-500">지금 소속된 직원이 없어요.</p>
        ) : (
          <ul className="divide-y divide-line">
            {people.map((m) => (
              <li key={m.id} className="px-5 py-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[15px] font-bold text-ink-900">{m.name}{m.retired && <span className="ml-1.5 text-[12px] font-semibold text-ink-500">퇴사</span>}</p>
                    <p className="text-[12px] tabular-nums text-ink-500">{m.number} · {m.since}부터</p>
                  </div>
                  <button onClick={() => { setMoving(moving === m.id ? null : m.id); setMoveTo(''); setFix(true) }}
                    className="btn-secondary min-h-[36px] w-auto flex-none px-3 text-[13px]">{moving === m.id ? '닫기' : '부서 이동'}</button>
                </div>
                {moving === m.id && (
                  <div className="mt-2.5 space-y-2 rounded-xl bg-ink-50 p-3">
                    <div role="radiogroup" aria-label="이동 방식" className="flex flex-wrap gap-1.5">
                      <button type="button" role="radio" aria-checked={fix} className="chip" onClick={() => setFix(true)}>잘못 넣은 소속 바로잡기</button>
                      <button type="button" role="radio" aria-checked={!fix} className="chip" onClick={() => setFix(false)}>오늘부터 부서 이동</button>
                    </div>
                    <div className="flex gap-2">
                      <select value={moveTo} onChange={(e) => setMoveTo(e.target.value)} className="input-field flex-1 py-2" aria-label="옮길 부서">
                        <option value="">옮길 부서 고르기</option>
                        {deptOptions(d.id)}
                      </select>
                      <button onClick={() => moveOne(m)} disabled={!moveTo} className="btn-primary w-auto px-4">옮기기</button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {people.length > 0 && (
          <div className="border-t border-line px-5 py-3">
            <button onClick={() => toggle('moveAll')} className="text-[14px] font-bold text-brand-700">{people.length}명 모두 다른 부서로 이동</button>
            {mode === 'moveAll' && (
              <div className="mt-2 flex gap-2">
                <select value={target} onChange={(e) => setTarget(e.target.value)} className="input-field flex-1 py-2" aria-label="옮길 부서">
                  <option value="">옮길 부서 고르기</option>
                  {deptOptions(d.id)}
                </select>
                <button onClick={moveAll} disabled={!target} className="btn-primary w-auto px-4">옮기기</button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 인사팀 확인 인원 */}
      <div className="rounded-2xl border border-line p-4">
        <p className="text-[14px] font-bold text-ink-900">인사팀 확인 인원 · {ym}</p>
        <p className="mt-0.5 text-[12px] leading-relaxed text-ink-500">인사팀 자료로 확인한 인원만 넣어 주세요. 넣은 달만 부서 참여율이 나와요. 배정 {d.members}명은 참고용이에요.</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <input type="number" inputMode="numeric" min={1} value={hc} onChange={(e) => setHc(e.target.value)} placeholder="인원" className="input-field w-24 py-2 text-right tabular-nums" aria-label="인사팀 인원" />
          <input value={src} onChange={(e) => setSrc(e.target.value)} maxLength={60} placeholder="자료 출처 (예: 인사팀 11월 현황)" className="input-field min-w-[140px] flex-1 py-2" aria-label="자료 출처" />
          <button disabled={!hc} className="btn-primary w-auto px-4"
            onClick={() => run(api(`/api/admin/departments/${d.id}/headcount`, { method: 'PUT', body: { yearMonth: ym, headcount: Number(hc), source: src } }), `${d.name} ${ym} 인원을 저장했어요.`)}>저장</button>
          {h && <button className="btn-secondary w-auto flex-none px-4"
            onClick={() => run(api(`/api/admin/departments/${d.id}/headcount`, { method: 'PUT', body: { yearMonth: ym, headcount: null } }), `${d.name} ${ym} 인원 자료를 지웠어요.`)}>이 달 지우기</button>}
        </div>
      </div>

      {/* 없는 부서 정리 */}
      <div className="rounded-2xl border border-line p-4">
        <p className="text-[14px] font-bold text-ink-900">없는 부서라면</p>
        <div className="mt-1 flex flex-wrap gap-x-1">
          <button onClick={() => toggle('merge')} className="pill-action -ml-2.5 text-ink-700">다른 부서로 합치기</button>
          {d.members === 0 && <button onClick={remove} className="pill-action text-red-700">이 부서 지우기</button>}
        </div>
        {mode === 'merge' && (
          <div className="mt-1 space-y-2">
            <p className="text-[12px] leading-relaxed text-ink-500">이 부서 직원(지난 이력 포함)을 처음부터 고른 부서 소속으로 바꾸고 이 부서는 지워요.</p>
            <div className="flex gap-2">
              <select value={target} onChange={(e) => setTarget(e.target.value)} className="input-field flex-1 py-2" aria-label="합칠 부서">
                <option value="">합칠 부서 고르기</option>
                {deptOptions(d.id)}
              </select>
              <button onClick={merge} disabled={!target} className="btn-secondary w-auto flex-none px-4">합치기</button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

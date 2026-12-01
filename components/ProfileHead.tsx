'use client'

// 프로필 탭 제목 + 로그인·로그아웃(12-01 TK "개인 로그인/로그아웃이 어디 있노")
// 전에는 기록 탭의 작은 '다른 사람' 글자가 유일한 로그아웃이었다.
import { useMe } from '@/lib/me'
import { useDialog } from '@/lib/dialog'
import { PageHead } from '@/lib/ui'

export default function ProfileHead() {
  const { loaded, me, logout, requireMe } = useMe()
  const dialog = useDialog()

  async function out() {
    const ok = await dialog.confirm({
      title: '로그아웃할까요?',
      message: '이 기기에서 본인 확인이 풀려요.\n다음에 기록할 때 이름과 PIN을 다시 넣으면 돼요.',
      confirmText: '로그아웃',
    })
    if (ok) await logout()
  }

  return (
    <PageHead
      title="프로필"
      sub={loaded ? (me ? <><b className="font-bold text-ink-900">{me.name}</b>님으로 들어와 있어요 · {me.employee_number}</> : '본인 확인 전이에요') : undefined}
      right={!loaded ? null : me ? (
        <button type="button" onClick={out} className="btn-secondary w-auto flex-none px-4 text-[14px]">로그아웃</button>
      ) : (
        <button type="button" onClick={() => requireMe()} className="btn-primary min-h-[44px] w-auto flex-none px-5 text-[14px]">로그인</button>
      )}
    />
  )
}

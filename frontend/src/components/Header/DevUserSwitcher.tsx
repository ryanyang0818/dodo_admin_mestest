import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"

import { DevSwitchUserService } from "@/client"
import useCustomToast from "@/hooks/useCustomToast"
import { useTabStore } from "@/stores/tabStore"

// 測試區切換使用者：掛載後才向後端取清單；來源 IP 未通過（404）時不顯示任何東西。
export function DevUserSwitcher({ currentUserId }: { currentUserId?: string }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { showErrorToast } = useCustomToast()
  const users = useQuery({
    queryKey: ["dev-switch-users"],
    queryFn: () => DevSwitchUserService.readSwitchUsers(),
    retry: false,
    gcTime: 0,
  })
  const switchUser = useMutation({
    mutationFn: (userId: string) =>
      DevSwitchUserService.switchUser({ userId }),
    // 換 token 後清掉前一位使用者的頁籤與查詢快取，header 保持掛載可連續切換。
    onSuccess: async ({ access_token }) => {
      localStorage.setItem("access_token", access_token)
      useTabStore.getState().reset()
      await navigate({ to: "/" })
      await queryClient.resetQueries()
    },
    onError: () => showErrorToast("切換使用者失敗"),
  })

  if (!users.data) return null

  return (
    <select
      aria-label="切換使用者"
      className="h-7 max-w-52 rounded border border-amber-400 bg-amber-50 px-1.5 text-xs text-slate-900"
      value={currentUserId ?? ""}
      disabled={switchUser.isPending}
      onChange={(event) => switchUser.mutate(event.target.value)}
    >
      {users.data.map((user) => (
        <option key={user.id} value={user.id}>
          {user.full_name || user.account_no || user.email}
          {user.account_no && user.full_name ? `（${user.account_no}）` : ""}
          {user.is_superuser ? " ★" : ""}
        </option>
      ))}
    </select>
  )
}

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"

import { PageSystemRolesService, type RoleReportRow } from "@/client"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { LoadingButton } from "@/components/ui/loading-button"
import useCustomToast from "@/hooks/useCustomToast"
import { handleError } from "@/utils"

interface RoleMembersDialogProps {
  role: RoleReportRow
  onClose: () => void
}

// 指派角色成員：勾選為加入、取消為移除，按儲存才送出差異。
export function RoleMembersDialog({ role, onClose }: RoleMembersDialogProps) {
  const [keyword, setKeyword] = useState("")
  const [assignedOnly, setAssignedOnly] = useState(false)
  const [toggled, setToggled] = useState<Set<string>>(new Set())
  const [confirming, setConfirming] = useState(false)
  const queryClient = useQueryClient()
  const { showSuccessToast, showErrorToast } = useCustomToast()

  const query = useQuery({
    queryKey: ["roleMembers", role.id],
    queryFn: () => PageSystemRolesService.readRoleMembers({ roleId: role.id }),
    // 每次開啟都重讀，避免依舊資料勾選。
    gcTime: 0,
    // 失敗時立刻顯示錯誤，不要停在「正在讀取」重試好幾秒。
    retry: false,
  })

  const users = query.data ?? []
  const added = users.filter((user) => toggled.has(user.id) && !user.assigned)
  const removed = users.filter((user) => toggled.has(user.id) && user.assigned)
  const isChecked = (user: (typeof users)[number]) =>
    user.assigned !== toggled.has(user.id)
  const text = keyword.trim().toLowerCase()
  const visible = users.filter(
    (user) =>
      (!assignedOnly || isChecked(user)) &&
      `${user.account_no ?? ""} ${user.full_name ?? ""}`
        .toLowerCase()
        .includes(text),
  )

  const mutation = useMutation({
    mutationFn: () =>
      PageSystemRolesService.updateRoleMembers({
        roleId: role.id,
        requestBody: {
          add_user_ids: added.map((user) => user.id),
          remove_user_ids: removed.map((user) => user.id),
        },
      }),
    onSuccess: () => {
      showSuccessToast("角色成員已更新")
      onClose()
    },
    onError: handleError.bind(showErrorToast),
    // 成員異動會影響使用者清單與選單權限。
    onSettled: () => queryClient.invalidateQueries(),
  })

  const toggle = (id: string) =>
    setToggled((current) => {
      const next = new Set(current)
      if (!next.delete(id)) next.add(id)
      return next
    })

  const save = () => {
    if (removed.length > 0 && !confirming) setConfirming(true)
    else mutation.mutate()
  }

  const summary = `新增 ${added.length} 人、移除 ${removed.length} 人`

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {confirming ? "確認移除成員" : `指派成員 — ${role.name}`}
          </DialogTitle>
          <DialogDescription>
            {confirming
              ? `${summary}。以下使用者將移出「${role.name}」，帳號本身保留。`
              : "勾選代表加入此角色，取消勾選代表移除。"}
          </DialogDescription>
        </DialogHeader>

        {confirming ? (
          <ul className="max-h-72 overflow-y-auto rounded-md border p-2 text-sm">
            {removed.map((user) => (
              <li key={user.id} className="px-1 py-0.5">
                {user.account_no || "未設定帳號"} {user.full_name || "未命名"}
              </li>
            ))}
          </ul>
        ) : (
          <div className="flex flex-col gap-2">
            <Input
              aria-label="搜尋帳號或姓名"
              placeholder="搜尋帳號或姓名…"
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
            />
            <div className="flex items-center gap-2 text-sm">
              <Checkbox
                id="assigned-only"
                checked={assignedOnly}
                onCheckedChange={(value) => setAssignedOnly(value === true)}
              />
              <label htmlFor="assigned-only">只顯示已指派</label>
            </div>
            <div className="h-72 overflow-y-auto rounded-md border p-1 text-sm">
              {query.isPending ? (
                <p role="status" className="p-2 text-muted-foreground">
                  正在讀取使用者…
                </p>
              ) : query.isError ? (
                <p role="alert" className="p-2 text-destructive">
                  使用者查詢失敗，請關閉後再試。
                </p>
              ) : visible.length === 0 ? (
                <p className="p-2 text-muted-foreground">沒有符合的使用者</p>
              ) : (
                visible.map((user) => (
                  <label
                    key={user.id}
                    htmlFor={`member-${user.id}`}
                    className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 hover:bg-muted"
                  >
                    <Checkbox
                      id={`member-${user.id}`}
                      checked={isChecked(user)}
                      disabled={mutation.isPending}
                      onCheckedChange={() => toggle(user.id)}
                    />
                    <span className="min-w-24">
                      {user.account_no || "未設定帳號"}
                    </span>
                    <span className="truncate">
                      {user.full_name || "未命名"}
                      {!user.is_active && "（停用）"}
                    </span>
                  </label>
                ))
              )}
            </div>
          </div>
        )}

        <DialogFooter className="items-center">
          {!confirming && (
            <span
              role="status"
              className="text-sm text-muted-foreground sm:mr-auto"
            >
              {summary}
            </span>
          )}
          <Button
            variant="outline"
            disabled={mutation.isPending}
            onClick={() => (confirming ? setConfirming(false) : onClose())}
          >
            {confirming ? "返回" : "取消"}
          </Button>
          <LoadingButton
            variant={confirming ? "destructive" : "default"}
            loading={mutation.isPending}
            disabled={added.length + removed.length === 0}
            onClick={save}
          >
            {confirming ? "確認儲存" : "儲存"}
          </LoadingButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

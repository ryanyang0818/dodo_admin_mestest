import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useMemo, useState } from "react"

import {
  PageSystemRolesService,
  type RoleMenuCandidate,
  type RoleReportRow,
} from "@/client"
import { Badge } from "@/components/ui/badge"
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

interface RoleMenusDialogProps {
  role: RoleReportRow
  onClose: () => void
}

type MenuRow = { menu: RoleMenuCandidate; depth: number }

// 依父子關係排成樹狀順序；父選單不存在的視為根
function buildRows(menus: RoleMenuCandidate[]) {
  const ids = new Set(menus.map((menu) => menu.id))
  const children = new Map<string | null, RoleMenuCandidate[]>()
  for (const menu of menus) {
    const parent =
      menu.parent_id && ids.has(menu.parent_id) ? menu.parent_id : null
    children.set(parent, [...(children.get(parent) ?? []), menu])
  }
  const rows: MenuRow[] = []
  const walk = (parent: string | null, depth: number) => {
    for (const menu of children.get(parent) ?? []) {
      rows.push({ menu, depth })
      walk(menu.id, depth + 1)
    }
  }
  walk(null, 0)
  return { rows, children }
}

// 指派角色可見選單：勾選為授權、取消為移除，按儲存才送出差異。
export function RoleMenusDialog({ role, onClose }: RoleMenusDialogProps) {
  const [keyword, setKeyword] = useState("")
  const [assignedOnly, setAssignedOnly] = useState(false)
  const [selected, setSelected] = useState<Set<string> | null>(null)
  const [confirming, setConfirming] = useState(false)
  const queryClient = useQueryClient()
  const { showSuccessToast, showErrorToast } = useCustomToast()

  const query = useQuery({
    queryKey: ["roleMenus", role.id],
    queryFn: () => PageSystemRolesService.readRoleMenus({ roleId: role.id }),
    // 每次開啟都重讀，避免依舊資料勾選。
    gcTime: 0,
    // 失敗時立刻顯示錯誤，不要停在「正在讀取」重試好幾秒。
    retry: false,
  })

  const menus = query.data ?? []
  const { rows, children } = useMemo(() => buildRows(menus), [menus])
  const byId = useMemo(
    () => new Map(menus.map((menu) => [menu.id, menu])),
    [menus],
  )
  const initial = useMemo(
    () => new Set(menus.filter((menu) => menu.assigned).map((menu) => menu.id)),
    [menus],
  )
  const current = selected ?? initial
  const added = menus.filter((menu) => current.has(menu.id) && !menu.assigned)
  const removed = menus.filter((menu) => !current.has(menu.id) && menu.assigned)

  // 登入者皆可使用的選單不靠角色授權，不在此調整
  const locked = (menu: RoleMenuCandidate) =>
    menu.access_policy === "authenticated"

  const descendantsOf = (id: string): RoleMenuCandidate[] =>
    (children.get(id) ?? []).flatMap((child) => [
      child,
      ...descendantsOf(child.id),
    ])
  const ancestorsOf = (menu: RoleMenuCandidate): RoleMenuCandidate[] => {
    const parent = menu.parent_id ? byId.get(menu.parent_id) : undefined
    return parent ? [parent, ...ancestorsOf(parent)] : []
  }

  // 勾選父選單連同子選單；勾選子選單時一併勾選父選單，避免子選單單獨浮到根層
  const toggle = (menu: RoleMenuCandidate) => {
    const next = new Set(current)
    const on = !next.has(menu.id)
    for (const item of [menu, ...descendantsOf(menu.id)]) {
      if (locked(item)) continue
      if (on) next.add(item.id)
      else next.delete(item.id)
    }
    if (on)
      for (const ancestor of ancestorsOf(menu))
        if (!locked(ancestor)) next.add(ancestor.id)
    setSelected(next)
  }

  const text = keyword.trim().toLowerCase()
  // 符合搜尋的選單與其上層一併顯示，才看得出階層
  const shown = new Set<string>()
  for (const { menu } of rows) {
    const hit =
      `${menu.label} ${menu.key}`.toLowerCase().includes(text) &&
      (!assignedOnly || current.has(menu.id))
    if (!hit) continue
    shown.add(menu.id)
    for (const ancestor of ancestorsOf(menu)) shown.add(ancestor.id)
  }

  const mutation = useMutation({
    mutationFn: () =>
      PageSystemRolesService.updateRoleMenus({
        roleId: role.id,
        requestBody: {
          add_menu_ids: added.map((menu) => menu.id),
          remove_menu_ids: removed.map((menu) => menu.id),
        },
      }),
    onSuccess: () => {
      showSuccessToast("角色選單已更新")
      onClose()
    },
    onError: handleError.bind(showErrorToast),
    // 授權異動會影響側邊選單與各報表的數量
    onSettled: () => queryClient.invalidateQueries(),
  })

  const save = () => {
    if (removed.length > 0 && !confirming) setConfirming(true)
    else mutation.mutate()
  }

  const summary = `新增 ${added.length} 個、移除 ${removed.length} 個`

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {confirming ? "確認移除選單" : `指派選單 — ${role.name}`}
          </DialogTitle>
          <DialogDescription>
            {confirming
              ? `${summary}。此角色的使用者將看不到以下選單，選單本身保留。`
              : "勾選代表此角色可見，取消勾選代表移除。標示「登入者皆可」的選單不需授權。"}
          </DialogDescription>
        </DialogHeader>

        {confirming ? (
          <ul className="max-h-72 overflow-y-auto rounded-md border p-2 text-sm">
            {removed.map((menu) => (
              <li key={menu.id} className="px-1 py-0.5">
                {menu.label} ({menu.key})
              </li>
            ))}
          </ul>
        ) : (
          <div className="flex flex-col gap-2">
            <Input
              aria-label="搜尋選單名稱或 key"
              placeholder="搜尋選單名稱或 key…"
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
            />
            <div className="flex items-center gap-2 text-sm">
              <Checkbox
                id="menus-assigned-only"
                checked={assignedOnly}
                onCheckedChange={(value) => setAssignedOnly(value === true)}
              />
              <label htmlFor="menus-assigned-only">只顯示已授權</label>
            </div>
            <div className="h-80 overflow-y-auto rounded-md border p-1 text-sm">
              {query.isPending ? (
                <p role="status" className="p-2 text-muted-foreground">
                  正在讀取選單…
                </p>
              ) : query.isError ? (
                <p role="alert" className="p-2 text-destructive">
                  選單查詢失敗，請關閉後再試。
                </p>
              ) : shown.size === 0 ? (
                <p className="p-2 text-muted-foreground">沒有符合的選單</p>
              ) : (
                rows
                  .filter(({ menu }) => shown.has(menu.id))
                  .map(({ menu, depth }) => (
                    <label
                      key={menu.id}
                      htmlFor={`role-menu-${menu.id}`}
                      className="flex cursor-pointer items-center gap-2 rounded py-1 pr-2 hover:bg-muted"
                      style={{ paddingLeft: 8 + depth * 20 }}
                    >
                      <Checkbox
                        id={`role-menu-${menu.id}`}
                        checked={current.has(menu.id)}
                        disabled={mutation.isPending || locked(menu)}
                        onCheckedChange={() => toggle(menu)}
                      />
                      <span className="truncate">{menu.label}</span>
                      <span className="truncate text-xs text-muted-foreground">
                        {menu.key}
                      </span>
                      {locked(menu) && (
                        <Badge variant="secondary">登入者皆可</Badge>
                      )}
                      {!menu.is_active && <Badge variant="outline">停用</Badge>}
                      {!menu.is_visible && (
                        <Badge variant="outline">隱藏</Badge>
                      )}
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

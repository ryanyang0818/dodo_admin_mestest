import { EllipsisVertical, ListTree, Users } from "lucide-react"
import { useState } from "react"

import type { RoleReportRow } from "@/client"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { RoleMembersDialog } from "./RoleMembersDialog"
import { RoleMenusDialog } from "./RoleMenusDialog"

export function RoleActionsMenu({ role }: { role: RoleReportRow }) {
  const [membersOpen, setMembersOpen] = useState(false)
  const [menusOpen, setMenusOpen] = useState(false)
  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            aria-label={`角色操作：${role.name}`}
          >
            <EllipsisVertical />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setMembersOpen(true)}>
            <Users />
            指派成員
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setMenusOpen(true)}>
            <ListTree />
            指派選單
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {membersOpen && (
        <RoleMembersDialog role={role} onClose={() => setMembersOpen(false)} />
      )}
      {menusOpen && (
        <RoleMenusDialog role={role} onClose={() => setMenusOpen(false)} />
      )}
    </>
  )
}

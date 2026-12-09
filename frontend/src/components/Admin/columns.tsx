import type { ColumnDef } from "@tanstack/react-table"

import type { UserListPublic } from "@/client"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"
import { UserActionsMenu } from "./UserActionsMenu"

export type UserTableData = UserListPublic & {
  isCurrentUser: boolean
}

export const columns: ColumnDef<UserTableData>[] = [
  {
    accessorKey: "full_name",
    header: "Full Name",
    cell: ({ row }) => {
      const fullName = row.original.full_name
      return (
        <div className="flex items-center gap-2">
          <span
            className={cn("font-medium", !fullName && "text-muted-foreground")}
          >
            {fullName || "N/A"}
          </span>
          {row.original.isCurrentUser && (
            <Badge variant="outline" className="text-xs">
              You
            </Badge>
          )}
        </div>
      )
    },
  },
  {
    accessorKey: "account_no",
    header: "Account",
    cell: ({ row }) => (
      <span className="text-muted-foreground">
        {row.original.account_no || "—"}
      </span>
    ),
  },
  {
    accessorKey: "is_superuser",
    header: "帳號類型",
    cell: ({ row }) => (
      <Badge variant={row.original.is_superuser ? "default" : "secondary"}>
        {row.original.is_superuser ? "Superuser" : "User"}
      </Badge>
    ),
  },
  {
    id: "role_count",
    header: "角色數量",
    accessorFn: (user) => user.roles?.length ?? 0,
    cell: ({ row }) => {
      const roles = row.original.roles ?? []
      if (!roles.length) return <span className="text-muted-foreground">0</span>
      return (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              className="rounded px-1 text-primary underline decoration-dotted underline-offset-4 focus-visible:outline-2"
              aria-label={`${row.original.full_name || row.original.account_no}的角色，共 ${roles.length} 個`}
            >
              {roles.length}
            </button>
          </TooltipTrigger>
          <TooltipContent side="top" className="max-w-sm text-left">
            <ul className="space-y-1">
              {roles.map((role) => (
                <li key={role}>{role}</li>
              ))}
            </ul>
          </TooltipContent>
        </Tooltip>
      )
    },
  },
  {
    id: "menu_count",
    header: "選單數量",
    accessorFn: (user) => user.menus?.length ?? 0,
    cell: ({ row }) => {
      const menus = row.original.menus ?? []
      if (!menus.length) return <span className="text-muted-foreground">0</span>
      return (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              className="rounded px-1 text-primary underline decoration-dotted underline-offset-4 focus-visible:outline-2"
              aria-label={`${row.original.full_name || row.original.account_no}的選單，共 ${menus.length} 個`}
            >
              {menus.length}
            </button>
          </TooltipTrigger>
          <TooltipContent
            side="top"
            className="max-h-80 max-w-md overflow-y-auto text-left"
          >
            <p className="mb-2">最終可見選單（含資料夾；已套用個別權限）</p>
            <ul className="space-y-1">
              {menus.map((menu) => (
                <li key={menu.key}>
                  {menu.label} ({menu.key})
                  {menu.override_allow && " · 個別允許"}
                </li>
              ))}
            </ul>
          </TooltipContent>
        </Tooltip>
      )
    },
  },
  {
    accessorKey: "is_active",
    header: "Status",
    cell: ({ row }) => (
      <div className="flex items-center gap-2">
        <span
          className={cn(
            "size-2 rounded-full",
            row.original.is_active ? "bg-green-500" : "bg-gray-400",
          )}
        />
        <span className={row.original.is_active ? "" : "text-muted-foreground"}>
          {row.original.is_active ? "Active" : "Inactive"}
        </span>
      </div>
    ),
  },
  {
    id: "actions",
    header: () => <span className="sr-only">Actions</span>,
    cell: ({ row }) => (
      <div className="flex justify-end">
        <UserActionsMenu user={row.original} />
      </div>
    ),
  },
]

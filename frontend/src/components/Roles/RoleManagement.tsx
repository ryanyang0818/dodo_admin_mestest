import { useQuery } from "@tanstack/react-query"
import type { ColumnDef } from "@tanstack/react-table"
import { PageSystemRolesService, type RoleReportRow } from "@/client"
import { DataTable } from "@/components/Common/DataTable"
import { PageHeader } from "@/components/Common/PageHeader"
import { Button } from "@/components/ui/button"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { RoleActionsMenu } from "./RoleActionsMenu"

const columns: ColumnDef<RoleReportRow>[] = [
  { accessorKey: "code", header: "角色代碼" },
  { accessorKey: "name", header: "角色名稱" },
  {
    accessorKey: "description",
    header: "說明",
    cell: ({ row }) => row.original.description || "—",
  },
  {
    accessorKey: "user_count",
    header: "使用者數",
    cell: ({ row }) =>
      row.original.user_count > 0 ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              className="rounded px-1 text-primary underline decoration-dotted underline-offset-4 focus-visible:outline-2"
              aria-label={`${row.original.name}的使用者，共 ${row.original.user_count} 人`}
            >
              {row.original.user_count}
            </button>
          </TooltipTrigger>
          <TooltipContent
            side="top"
            className="max-h-80 max-w-md overflow-y-auto text-left"
          >
            <ul className="space-y-1">
              {row.original.users.map((user) => (
                <li key={user.id}>
                  {user.full_name || "未命名"} (
                  {user.account_no || "未設定帳號"})
                  {!user.is_active && "（停用）"}
                </li>
              ))}
            </ul>
          </TooltipContent>
        </Tooltip>
      ) : (
        <span className="text-muted-foreground">0</span>
      ),
  },
  {
    accessorKey: "menu_count",
    header: "功能數",
    cell: ({ row }) =>
      row.original.menu_count > 0 ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              className="rounded px-1 text-primary underline decoration-dotted underline-offset-4 focus-visible:outline-2"
              aria-label={`${row.original.name}的功能，共 ${row.original.menu_count} 個`}
            >
              {row.original.menu_count}
            </button>
          </TooltipTrigger>
          <TooltipContent
            side="top"
            className="max-h-80 max-w-md overflow-y-auto text-left"
          >
            <ul className="space-y-1">
              {row.original.menus.map((menu) => (
                <li key={menu.key}>
                  {menu.label} ({menu.key})
                </li>
              ))}
            </ul>
          </TooltipContent>
        </Tooltip>
      ) : (
        <span className="text-muted-foreground">0</span>
      ),
  },
  {
    accessorKey: "is_active",
    header: "狀態",
    cell: ({ row }) => (
      <span className="inline-flex items-center gap-2">
        <span
          className={`size-2 rounded-full ${row.original.is_active ? "bg-green-500" : "bg-gray-400"}`}
        />
        {row.original.is_active ? "啟用" : "停用"}
      </span>
    ),
  },
  {
    id: "actions",
    header: () => <span className="sr-only">操作</span>,
    cell: ({ row }) => (
      <div className="flex justify-end">
        <RoleActionsMenu role={row.original} />
      </div>
    ),
  },
]

// 角色總覽與成員指派，沿用一般管理頁的緊湊表格與頁次。
export function RoleManagement() {
  const query = useQuery({
    queryKey: ["roleManagement"],
    queryFn: () => PageSystemRolesService.readRoleReport(),
  })
  return (
    <div className="flex flex-col gap-2">
      <PageHeader
        tabKey="system.roles"
        title="角色管理"
        description="查看角色與已授權功能，指派角色成員"
      />
      <div className="flex w-[880px] max-w-full flex-col gap-2">
        <div className="standard-table-toolbar">
          <Button
            variant="outline"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            {query.isFetching ? "讀取中…" : "重新整理"}
          </Button>
        </div>
        {query.isPending ? (
          <p role="status" className="p-3 text-sm text-muted-foreground">
            正在讀取角色…
          </p>
        ) : query.isError ? (
          <p role="alert" className="p-3 text-sm text-destructive">
            角色查詢失敗，請重新整理後再試。
          </p>
        ) : (
          <DataTable
            columns={columns}
            data={query.data.data}
            density="compact"
          />
        )}
      </div>
    </div>
  )
}

import { useSuspenseQuery } from "@tanstack/react-query"
import { Suspense } from "react"

import { UsersService } from "@/client"
import AddUser from "@/components/Admin/AddUser"
import { columns, type UserTableData } from "@/components/Admin/columns"
import { DataTable } from "@/components/Common/DataTable"
import { PageHeader } from "@/components/Common/PageHeader"
import PendingUsers from "@/components/Pending/PendingUsers"
import useAuth from "@/hooks/useAuth"

// 取得 Admin 使用者列表查詢設定
function getUsersQueryOptions() {
  return {
    queryFn: () => UsersService.readUsers({ skip: 0, limit: 100 }),
    queryKey: ["users"],
  }
}

// 顯示 Admin 使用者資料表內容
function UsersTableContent() {
  const { user: currentUser } = useAuth()
  const { data: users } = useSuspenseQuery(getUsersQueryOptions())

  const tableData: UserTableData[] = users.data.map((user) => ({
    ...user,
    isCurrentUser: currentUser?.id === user.id,
  }))

  return <DataTable columns={columns} data={tableData} density="compact" />
}

// 以 Suspense 包裹 Admin 使用者資料表
function UsersTable() {
  return (
    <Suspense
      fallback={
        <div className="standard-table-compact">
          <PendingUsers />
        </div>
      }
    >
      <UsersTableContent />
    </Suspense>
  )
}

// Admin 純內容元件，供 Router 頁面以外的 Tab Header 工作區重用
export function AdminView() {
  return (
    <div className="flex flex-col gap-2">
      <PageHeader
        tabKey="system.users"
        title="Users"
        description="Manage user accounts and permissions"
      />
      <div className="flex w-[880px] max-w-full flex-col gap-2">
        <div className="standard-table-toolbar">
          <AddUser />
        </div>
        <UsersTable />
      </div>
    </div>
  )
}

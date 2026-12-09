import type { Table } from "@tanstack/react-table"
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"

// 沿用工單查詢的頁次操作方式；僅控制傳入表格，不引用 ERP 樣式。
export function StandardTablePagination<TData>({
  table,
  total,
}: {
  table: Table<TData>
  total: number
}) {
  const { pageIndex, pageSize } = table.getState().pagination
  const pages = Math.max(1, table.getPageCount())
  return (
    <div className="standard-table-pagination flex flex-wrap items-center justify-between gap-3 rounded-md border bg-muted/20 text-muted-foreground">
      <div className="flex items-center gap-3">
        <span>
          共{" "}
          <span className="font-medium text-foreground">
            {total.toLocaleString("zh-TW")}
          </span>{" "}
          筆
        </span>
        <div className="flex items-center gap-1.5">
          <span>每頁</span>
          <Select
            value={
              pageSize === Number.MAX_SAFE_INTEGER ? "0" : String(pageSize)
            }
            onValueChange={(value) => {
              table.setPageSize(Number(value) || Number.MAX_SAFE_INTEGER)
              table.setPageIndex(0)
            }}
          >
            <SelectTrigger
              size="sm"
              className="h-7 w-[76px]"
              aria-label="每頁筆數"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent side="top">
              {[25, 50, 100, 0].map((value) => (
                <SelectItem key={value} value={String(value)}>
                  {value === 0 ? "全部" : value}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="flex items-center gap-3">
        <span>
          第{" "}
          <span className="font-medium text-foreground">{pageIndex + 1}</span> /{" "}
          {pages} 頁
        </span>
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="size-7"
            aria-label="第一頁"
            disabled={!table.getCanPreviousPage()}
            onClick={() => table.setPageIndex(0)}
          >
            <ChevronsLeft className="size-4" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="size-7"
            aria-label="上一頁"
            disabled={!table.getCanPreviousPage()}
            onClick={() => table.previousPage()}
          >
            <ChevronLeft className="size-4" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="size-7"
            aria-label="下一頁"
            disabled={!table.getCanNextPage()}
            onClick={() => table.nextPage()}
          >
            <ChevronRight className="size-4" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="size-7"
            aria-label="最後頁"
            disabled={!table.getCanNextPage()}
            onClick={() => table.setPageIndex(pages - 1)}
          >
            <ChevronsRight className="size-4" />
          </Button>
        </div>
      </div>
    </div>
  )
}

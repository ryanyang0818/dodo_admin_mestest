import { useMutation } from "@tanstack/react-query"
import {
  type ColumnDef,
  type ColumnOrderState,
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  type PaginationState,
  type SortingState,
  useReactTable,
  type VisibilityState,
} from "@tanstack/react-table"
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Download,
  Search,
  Settings2,
} from "lucide-react"
import { type FormEvent, useEffect, useId, useMemo, useState } from "react"
import {
  ApiError,
  PageQaEdcParameterService,
  type QaEdcParameterListRow,
} from "@/client"
import { PageHeader } from "@/components/Common/PageHeader"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import useCustomToast from "@/hooks/useCustomToast"
import {
  dodoReportConfig as config,
  type QaEdcParameterFieldKey as FieldKey,
} from "./dodo-report.config"
import { compareParameterNumbers, parameterText } from "./format"
import { ParameterDetailDialog } from "./ParameterDetailDialog"
import { ParameterReferencesDialog } from "./ParameterReferences"

const STORAGE_KEY = "dodo-report:qa.edc_parameter:columns:v1"
const entries = Object.entries(config.fields) as Array<
  [FieldKey, (typeof config.fields)[FieldKey]]
>
const defaultOrder = entries.map(([key]) => key)
const defaultVisibility: VisibilityState = Object.fromEntries(
  entries.map(([key, field]) => [key, field.visible]),
)
const EMPTY_ROWS: QaEdcParameterListRow[] = []
type Datatype = "S" | "N" | "B"
type Filters = {
  paraNo: string
  parameter: string
  datatypes: Datatype[]
  enableFlag: "all" | "T" | "F"
}

// 每次進入功能重設搜尋條件，不從瀏覽器保存值還原。
function initialFilters(): Filters {
  return {
    paraNo: "",
    parameter: "",
    datatypes: ["S", "N", "B"],
    enableFlag: "all",
  }
}

// 僅載入有效欄位顯隱與順序；損壞資料回復預設。
function readColumns(): {
  order: ColumnOrderState
  visibility: VisibilityState
} {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}")
    const known = new Set<string>(defaultOrder)
    const order: string[] = Array.isArray(saved?.order)
      ? [
          ...new Set<string>(
            saved.order.filter(
              (key: unknown) => typeof key === "string" && known.has(key),
            ),
          ),
        ]
      : []
    const visibility = { ...defaultVisibility }
    for (const key of defaultOrder)
      if (typeof saved?.visibility?.[key] === "boolean")
        visibility[key] = saved.visibility[key]
    // 舊設定沒有的新欄位插回預設位置，避免被排到表格最右側。
    defaultOrder.forEach((key, index) => {
      if (!order.includes(key)) order.splice(index, 0, key)
    })
    return { order, visibility }
  } catch {
    return { order: defaultOrder, visibility: defaultVisibility }
  }
}

// 建立報表欄位，點擊工程參數編號開啟唯讀明細，點擊參照群組數開啟引用清單。
function buildColumns(
  onView: (row: QaEdcParameterListRow) => void,
  onViewReferences: (row: QaEdcParameterListRow) => void,
): ColumnDef<QaEdcParameterListRow>[] {
  return entries.map(
    ([key, field]): ColumnDef<QaEdcParameterListRow> => ({
      id: key,
      accessorKey: key,
      size: field.width,
      enableSorting: config.enableSorting && field.sortable,
      enableHiding: config.enableColumnVisibility,
      enableGlobalFilter: field.filterable,
      sortingFn:
        field.format === "number"
          ? (a, b) => compareParameterNumbers(a.original[key], b.original[key])
          : (a, b) =>
              parameterText(key, a.original[key]).localeCompare(
                parameterText(key, b.original[key]),
                "zh-TW",
                { numeric: true },
              ),
      header: ({ column }) => (
        <button
          type="button"
          className="flex items-center gap-1 whitespace-nowrap"
          disabled={!column.getCanSort()}
          onClick={column.getToggleSortingHandler()}
        >
          {field.label}
          {column.getCanSort() &&
            (column.getIsSorted() === "asc" ? (
              <ArrowUp className="size-3" />
            ) : column.getIsSorted() === "desc" ? (
              <ArrowDown className="size-3" />
            ) : (
              <ArrowUpDown className="size-3 opacity-60" />
            ))}
        </button>
      ),
      cell: ({ getValue, row }) => {
        const text = parameterText(key, getValue())
        if (key !== "para_no" && key !== "reference_count") return text
        const opensDetail = key === "para_no"
        return (
          <button
            type="button"
            aria-label={
              opensDetail
                ? `檢視 ${row.original.para_no}`
                : `查看 ${row.original.para_no} 的參照群組（${text}）`
            }
            aria-haspopup="dialog"
            onClick={() =>
              (opensDetail ? onView : onViewReferences)(row.original)
            }
            className="cursor-pointer text-left text-sky-700 underline underline-offset-2 hover:text-sky-900 focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            {text}
          </button>
        )
      },
    }),
  )
}

// 唯讀報表只在按下查詢時執行 GET；頁籤與直接網址共用。
export function QaEdcParameter() {
  const formId = useId()
  const toast = useCustomToast()
  const [filters, setFilters] = useState<Filters>(initialFilters)
  const [saved] = useState(readColumns)
  const [columnOrder, setColumnOrder] = useState<ColumnOrderState>(saved.order)
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>(
    saved.visibility,
  )
  const [sorting, setSorting] = useState<SortingState>([
    { id: "para_no", desc: false },
  ])
  const [pagination, setPagination] = useState<PaginationState>({
    pageIndex: 0,
    pageSize: 50,
  })
  const [globalFilter, setGlobalFilter] = useState("")
  const [showColumns, setShowColumns] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [selected, setSelected] = useState<QaEdcParameterListRow | null>(null)
  const [referenced, setReferenced] = useState<QaEdcParameterListRow | null>(
    null,
  )
  const columns = useMemo(() => buildColumns(setSelected, setReferenced), [])
  // 手動觸發 GET，不在掛載、重新連線或切回視窗時自動讀取。
  const report = useMutation({
    mutationFn: (submitted: Filters) =>
      PageQaEdcParameterService.readQaEdcParameters({
        ...submitted,
        noDatatypes: submitted.datatypes.length === 0,
      }),
    retry: false,
  })
  const rows = report.isSuccess ? report.data.data : EMPTY_ROWS
  const table = useReactTable({
    data: rows,
    columns,
    state: {
      sorting: config.enableSorting ? sorting : [],
      pagination,
      columnVisibility: config.enableColumnVisibility
        ? columnVisibility
        : defaultVisibility,
      columnOrder: config.enableColumnOrder ? columnOrder : defaultOrder,
      globalFilter: config.enableGlobalSearch ? globalFilter : "",
    },
    onSortingChange: setSorting,
    onPaginationChange: setPagination,
    onColumnVisibilityChange: setColumnVisibility,
    onGlobalFilterChange: setGlobalFilter,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: config.enablePagination
      ? getPaginationRowModel()
      : undefined,
    getRowId: (row) => row.edc_para_sid,
  })
  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ order: columnOrder, visibility: columnVisibility }),
      )
    } catch {
      /* 無法保存時仍可查詢。 */
    }
  }, [columnOrder, columnVisibility])

  // 提交當次條件並回第一頁；編輯條件本身不發出請求。
  function search(event: FormEvent) {
    event.preventDefault()
    if (report.isPending) return
    setPagination((current) => ({ ...current, pageIndex: 0 }))
    report.mutate(
      config.enableFilters
        ? { ...filters, datatypes: [...filters.datatypes] }
        : initialFilters(),
    )
  }

  // 上下移動資料欄位。
  function moveColumn(key: string, direction: number) {
    setColumnOrder((current) => {
      const next = [...current]
      const index = next.indexOf(key)
      const target = index + direction
      if (index < 0 || target < 0 || target >= next.length) return current
      ;[next[index], next[target]] = [next[target], next[index]]
      return next
    })
  }

  // 匯出全部查詢頁面，遵循目前欄位順序、顯隱與排序。
  async function exportExcel() {
    if (exporting || report.isPending || !report.isSuccess) return
    const fields = table
      .getVisibleLeafColumns()
      .map((column) => column.id)
      .filter(
        (id): id is FieldKey =>
          id in config.fields && config.fields[id as FieldKey].exportable,
      )
    setExporting(true)
    try {
      const { downloadExcel } = await import("./exportExcel")
      await downloadExcel(
        table.getPrePaginationRowModel().rows.map((row) => row.original),
        fields,
      )
      toast.showSuccessToast("Excel 已匯出")
    } catch {
      toast.showErrorToast("Excel 匯出失敗，請確認至少顯示一個資料欄位後再試。")
    } finally {
      setExporting(false)
    }
  }

  const errorBody = report.error instanceof ApiError ? report.error.body : null
  const errorDetail =
    errorBody && typeof errorBody === "object" && "detail" in errorBody
      ? errorBody.detail
      : null
  const errorMessage =
    report.error instanceof ApiError &&
    report.error.status === 422 &&
    typeof errorDetail === "string"
      ? errorDetail
      : "查詢失敗，請稍後按查詢重試。"
  const resultCount = table.getPrePaginationRowModel().rows.length
  return (
    <div className="space-y-3" data-testid="qa-edc-parameter">
      <ParameterDetailDialog row={selected} onClose={() => setSelected(null)} />
      <ParameterReferencesDialog
        row={referenced}
        onClose={() => setReferenced(null)}
      />
      <PageHeader
        tabKey={config.reportKey}
        title={config.reportTitle}
        description={config.reportDescription}
      />
      <form
        onSubmit={search}
        className="space-y-3 rounded-md border bg-background p-3 text-sm"
      >
        {config.enableFilters && (
          <div className="grid gap-x-8 gap-y-3 lg:grid-cols-2">
            <label
              htmlFor={`${formId}-number`}
              className="flex items-center gap-3"
            >
              <span className="w-28 shrink-0 text-right">
                {config.fields.para_no.label}
              </span>
              <Input
                id={`${formId}-number`}
                value={filters.paraNo}
                maxLength={255}
                onChange={(event) =>
                  setFilters({ ...filters, paraNo: event.target.value })
                }
                placeholder="請輸入編號"
                className="h-8"
              />
            </label>
            <label
              htmlFor={`${formId}-name`}
              className="flex items-center gap-3"
            >
              <span className="w-28 shrink-0 text-right">
                {config.fields.parameter.label}
              </span>
              <Input
                id={`${formId}-name`}
                value={filters.parameter}
                maxLength={255}
                onChange={(event) =>
                  setFilters({ ...filters, parameter: event.target.value })
                }
                placeholder="請輸入名稱"
                className="h-8"
              />
            </label>
            <fieldset className="flex items-center gap-3">
              <legend className="sr-only">資料型態</legend>
              <span aria-hidden="true" className="w-28 shrink-0 text-right">
                {config.fields.datatype.label}
              </span>
              {config.fields.datatype.options.map(({ value, label }) => (
                <label key={value} className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={filters.datatypes.includes(value)}
                    onChange={(event) =>
                      setFilters((current) => ({
                        ...current,
                        datatypes: event.target.checked
                          ? [...current.datatypes, value]
                          : current.datatypes.filter((type) => type !== value),
                      }))
                    }
                  />
                  {label}
                </label>
              ))}
            </fieldset>
            <fieldset className="flex items-center gap-3">
              <legend className="sr-only">啟用狀態</legend>
              <span aria-hidden="true" className="w-28 shrink-0 text-right">
                {config.fields.enable_flag.label}
              </span>
              {(
                [
                  ...config.fields.enable_flag.options,
                  { value: "all", label: "全部" },
                ] as const
              ).map(({ value, label }) => (
                <label key={value} className="flex items-center gap-1.5">
                  <input
                    type="radio"
                    name={`${formId}-status`}
                    checked={filters.enableFlag === value}
                    onChange={() =>
                      setFilters({ ...filters, enableFlag: value })
                    }
                  />
                  {label}
                </label>
              ))}
            </fieldset>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" size="sm" disabled={report.isPending}>
            <Search className="size-4" />
            {report.isPending ? "查詢中…" : "查詢"}
          </Button>
          {config.enableFilters && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setFilters(initialFilters())}
            >
              重設條件
            </Button>
          )}
          {config.enableExport && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!report.isSuccess || !rows.length || exporting}
              onClick={exportExcel}
            >
              <Download className="size-4" />
              {exporting ? "匯出中…" : "匯出 Excel"}
            </Button>
          )}
          {(config.enableColumnVisibility || config.enableColumnOrder) && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-expanded={showColumns}
              onClick={() => setShowColumns(!showColumns)}
            >
              <Settings2 className="size-4" />
              欄位設定
            </Button>
          )}
          {config.enableGlobalSearch && (
            <Input
              aria-label="搜尋查詢結果"
              value={globalFilter}
              onChange={(event) => table.setGlobalFilter(event.target.value)}
              className="h-8 w-48"
            />
          )}
          {report.isSuccess && (
            <span
              className="ml-auto text-xs text-muted-foreground"
              role="status"
            >
              共 {resultCount} 筆（最近一次查詢結果）
            </span>
          )}
        </div>
      </form>
      {showColumns &&
        (config.enableColumnVisibility || config.enableColumnOrder) && (
          <section
            className="rounded-md border p-3 text-sm"
            aria-label="欄位設定面板"
          >
            <div className="mb-2 flex items-center justify-between">
              <span>顯示欄位與順序</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setColumnOrder(defaultOrder)
                  setColumnVisibility(defaultVisibility)
                }}
              >
                還原欄位
              </Button>
            </div>
            <div className="grid gap-1 sm:grid-cols-2 xl:grid-cols-3">
              {(config.enableColumnOrder ? columnOrder : defaultOrder).map(
                (key, index) => (
                  <div
                    key={key}
                    className="flex items-center gap-2 rounded border px-2 py-1"
                  >
                    <div className="flex flex-1 items-center gap-2">
                      {config.enableColumnVisibility && (
                        <input
                          aria-label={`顯示${config.fields[key as FieldKey].label}`}
                          type="checkbox"
                          checked={table.getColumn(key)?.getIsVisible()}
                          onChange={(event) =>
                            table
                              .getColumn(key)
                              ?.toggleVisibility(event.target.checked)
                          }
                        />
                      )}
                      {config.fields[key as FieldKey].label}
                    </div>
                    {config.enableColumnOrder && (
                      <>
                        <button
                          type="button"
                          aria-label={`上移${config.fields[key as FieldKey].label}`}
                          disabled={index === 0}
                          className="disabled:opacity-30"
                          onClick={() => moveColumn(key, -1)}
                        >
                          <ArrowUp className="size-4" />
                        </button>
                        <button
                          type="button"
                          aria-label={`下移${config.fields[key as FieldKey].label}`}
                          disabled={index === columnOrder.length - 1}
                          className="disabled:opacity-30"
                          onClick={() => moveColumn(key, 1)}
                        >
                          <ArrowDown className="size-4" />
                        </button>
                      </>
                    )}
                  </div>
                ),
              )}
            </div>
          </section>
        )}
      {report.isError && (
        <p
          role="alert"
          className="rounded-md border border-destructive/30 p-3 text-sm text-destructive"
        >
          {errorMessage}
        </p>
      )}
      <div
        className="max-h-[65vh] overflow-auto rounded-md border"
        aria-busy={report.isPending}
      >
        <table
          className="w-full border-collapse text-xs"
          style={{ minWidth: table.getTotalSize() }}
        >
          <thead className="sticky top-0 z-10 bg-muted text-muted-foreground">
            {table.getHeaderGroups().map((group) => (
              <tr key={group.id}>
                {group.headers.map((header) => (
                  <th
                    key={header.id}
                    scope="col"
                    aria-sort={
                      header.column.getIsSorted() === "asc"
                        ? "ascending"
                        : header.column.getIsSorted() === "desc"
                          ? "descending"
                          : undefined
                    }
                    className="border-b px-3 py-2 text-left font-medium"
                    style={{ width: header.getSize() }}
                  >
                    {flexRender(
                      header.column.columnDef.header,
                      header.getContext(),
                    )}
                  </th>
                ))}
              </tr>
            ))}
          </thead>
          <tbody>
            {table.getRowModel().rows.map((row) => (
              <tr
                key={row.id}
                className="border-b last:border-0 hover:bg-muted/30"
              >
                {row.getVisibleCells().map((cell) => (
                  <td
                    key={cell.id}
                    className="px-3 py-1.5 align-middle"
                    style={{
                      maxWidth: cell.column.getSize(),
                      overflowWrap: "anywhere",
                    }}
                  >
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </td>
                ))}
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td
                  colSpan={table.getVisibleLeafColumns().length}
                  className="p-8 text-center text-muted-foreground"
                >
                  {report.isPending
                    ? "查詢中…"
                    : report.isError
                      ? "資料未載入"
                      : report.isIdle
                        ? "請設定條件後按「查詢」"
                        : "查無符合條件的資料"}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {config.enablePagination && (
        <div className="flex flex-wrap items-center justify-end gap-3 text-xs">
          <label>
            每頁{" "}
            <select
              aria-label="每頁筆數"
              value={pagination.pageSize}
              onChange={(event) =>
                table.setPageSize(Number(event.target.value))
              }
              className="rounded border bg-background px-2 py-1"
            >
              {[25, 50, 100].map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>{" "}
            筆
          </label>
          <span>
            第 {pagination.pageIndex + 1} / {Math.max(1, table.getPageCount())}{" "}
            頁
          </span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!table.getCanPreviousPage() || report.isPending}
            onClick={() => table.previousPage()}
          >
            上一頁
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!table.getCanNextPage() || report.isPending}
            onClick={() => table.nextPage()}
          >
            下一頁
          </Button>
        </div>
      )}
    </div>
  )
}

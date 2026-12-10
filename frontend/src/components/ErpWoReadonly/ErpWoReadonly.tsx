import { keepPreviousData, useQuery } from "@tanstack/react-query"
import {
  type ColumnDef,
  type ColumnOrderState,
  type ColumnSizingState,
  flexRender,
  getCoreRowModel,
  type SortingState,
  useReactTable,
  type VisibilityState,
} from "@tanstack/react-table"
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Copy,
  RefreshCw,
  Settings2,
} from "lucide-react"
import {
  type FormEvent,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react"
import {
  PageErpWoReadonlyService as Api,
  type ErpWoRow,
  type PageErpWoReadonlyReadErpWoData,
} from "@/client"
import { PageHeader } from "@/components/Common/PageHeader"
import { SlidePanel } from "@/components/Common/SlidePanel"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { copyTextToClipboard } from "@/hooks/useCopyToClipboard"
import useCustomToast from "@/hooks/useCustomToast"
import {
  dodoReportConfig as config,
  type ErpWoFieldKey,
} from "./dodo-report.config"
import { ErpWoDetailDialog } from "./ErpWoDetailDialog"
import { woError, woText } from "./format"
import { SaveTrackingDialog } from "./SaveTrackingDialog"
import { TrackingPanel } from "./TrackingPanel"
import "@/components/ErpItemReadonly/ErpItemReadonly.css"

type PageSize = 0 | 25 | 50 | 100

// 即時過濾比對的欄位
const quickFilterKeys = [
  "wo",
  "part_no",
  "specification",
  "name",
  "lot_no",
] as const

type Filters = {
  inputDateFrom: string
  inputDateTo: string
  wo: string
  partNo: string
  lotNo: string
  status: string[]
  woType: string[]
  mesFlowType: string[]
  lineNo: string[]
}
type Preferences = {
  layoutVersion?: number
  order?: ColumnOrderState
  visibility?: VisibilityState
  sizing?: ColumnSizingState
}
const STORAGE_KEY = "dodo-report:erp.wo-readonly:v2"
const keys = Object.keys(config.fields) as ErpWoFieldKey[]
const emptyRows: ErpWoRow[] = []
const flowTypes = [
  ...["1", "2", "3", "4"].map((value) => ({
    value,
    label: `${value}（中文說明待確認）`,
  })),
  { value: "none", label: "未設定" },
]

// 每次進入與清除時重新計算台灣當月，避免跨月仍沿用舊日期。
function defaultFilters(): Filters {
  const today = new Date().toLocaleDateString("sv-SE", {
    timeZone: "Asia/Taipei",
  })
  const [year, month] = today.split("-").map(Number)
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return {
    inputDateFrom: `${today.slice(0, 7)}-01`,
    inputDateTo: `${today.slice(0, 7)}-${lastDay}`,
    wo: "",
    partNo: "",
    lotNo: "",
    status: [],
    woType: [],
    mesFlowType: [],
    lineNo: [],
  }
}

// 僅還原已知欄位的顯示偏好，不保存查詢日期或每頁筆數。
function readPreferences(): Preferences {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}")
    if (!value || typeof value !== "object" || Array.isArray(value)) return {}
    const order = Array.isArray(value.order)
      ? value.order.filter((key: unknown) =>
          keys.includes(key as ErpWoFieldKey),
        )
      : []
    const visibility = Object.fromEntries(
      keys.map((key) => [
        key,
        typeof value.visibility?.[key] === "boolean"
          ? value.visibility[key]
          : config.fields[key].visible,
      ]),
    )
    const sizing = Object.fromEntries(
      keys
        .filter((key) => Number.isFinite(value.sizing?.[key]))
        .map((key) => [key, Math.max(60, Math.min(700, value.sizing[key]))]),
    )
    let restoredOrder = [...new Set([...order, ...keys])] as ErpWoFieldKey[]
    if (value.layoutVersion !== 1) {
      const moved: ErpWoFieldKey[] = [
        "status",
        "wo_type",
        "mes_flow_type",
        "line_no",
      ]
      restoredOrder = restoredOrder.filter((key) => !moved.includes(key))
      restoredOrder.splice(
        restoredOrder.indexOf("specification") + 1,
        0,
        ...moved,
      )
      for (const key of moved) visibility[key] = true
    }
    return { order: restoredOrder, visibility, sizing }
  } catch {
    return {}
  }
}

// 查詢前先驗證日期跨度與前綴條件，後端仍獨立驗證。
function normalizePrefixes(value: string): string[] {
  return [
    ...new Set(
      value
        .split(/[,，]/)
        .map((part) => part.trim())
        .filter(Boolean),
    ),
  ]
}

function validate(filters: Filters): string | null {
  const days =
    (Date.parse(filters.inputDateTo) - Date.parse(filters.inputDateFrom)) /
    86400000
  if (!Number.isFinite(days)) return "請輸入有效的開單日期區間。"
  if (days < 0) return "日期迄不可早於日期起。"
  if (days + 1 > 100) return "日期區間不可超過 100 天（含起迄日）。"
  for (const [label, value] of [
    ["工單前綴", filters.wo],
    ["料號前綴", filters.partNo],
    ["生產批號前綴", filters.lotNo],
  ]) {
    if (value.length > 1000) return `${label}輸入總長度不可超過 1000 字元。`
    const prefixes = normalizePrefixes(value)
    if (prefixes.some((prefix) => prefix.length > 50))
      return `每個${label}不可超過 50 字元。`
    if (prefixes.some((prefix) => !/^[A-Za-z0-9._-]+$/.test(prefix)))
      return `${label}只允許英數字、「.」「_」「-」，多項請以逗號分隔。`
  }
  return null
}

// 將已送出的條件與排序轉換成後端查詢參數。
function params(
  filters: Filters,
  sorting: SortingState,
  page: number,
  pageSize: PageSize,
): PageErpWoReadonlyReadErpWoData {
  return {
    inputDateFrom: filters.inputDateFrom,
    inputDateTo: filters.inputDateTo,
    wo: normalizePrefixes(filters.wo).join(",") || undefined,
    partNo: normalizePrefixes(filters.partNo).join(",") || undefined,
    lotNo: normalizePrefixes(filters.lotNo).join(",") || undefined,
    status: filters.status.join(",") || undefined,
    woType: filters.woType.join(",") || undefined,
    mesFlowType: filters.mesFlowType.join(",") || undefined,
    lineNo: filters.lineNo.join(",") || undefined,
    sortBy: (sorting[0]?.id ??
      "wo") as PageErpWoReadonlyReadErpWoData["sortBy"],
    sortDirection: sorting[0]?.desc ? "desc" : "asc",
    page,
    pageSize,
  }
}

// 共用公開工單報表，保留原篩選及 SQL，提供 ERP 表格與基本明細。
export function ErpWoReadonly() {
  const toast = useCustomToast()
  const formId = useId()
  const [searchExpanded, setSearchExpanded] = useState(true)
  const [selectedOrders, setSelectedOrders] = useState<Set<string>>(new Set())
  const [savingOrders, setSavingOrders] = useState<string[] | null>(null)
  const [selectingAll, setSelectingAll] = useState(false)
  const [quickFilter, setQuickFilter] = useState("")
  const [trackingOpen, setTrackingOpen] = useState(false)
  const closeTracking = useCallback(() => setTrackingOpen(false), [])
  const selectionVersion = useRef(0)
  const [exporting, setExporting] = useState(false)
  const exportInProgress = useRef(false)
  const [draft, setDraft] = useState(defaultFilters)
  const [submitted, setSubmitted] = useState(defaultFilters)
  const [sorting, setSorting] = useState<SortingState>([
    { id: "wo", desc: false },
  ])
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState<PageSize>(50)
  const [preferences] = useState(readPreferences)
  const [visibility, setVisibility] = useState<VisibilityState>(
    preferences.visibility ??
      Object.fromEntries(keys.map((key) => [key, config.fields[key].visible])),
  )
  const [order, setOrder] = useState<ColumnOrderState>(
    preferences.order ?? keys,
  )
  const [sizing, setSizing] = useState<ColumnSizingState>(
    preferences.sizing ?? {},
  )
  const selectedRow = useRef<HTMLTableRowElement | null>(null)
  const [detailWo, setDetailWo] = useState<string | null>(null)
  const tableWrap = useRef<HTMLDivElement | null>(null)
  const [sqlOpen, setSqlOpen] = useState(false)
  const error = validate(draft)
  const queryParams = params(submitted, sorting, page, pageSize)
  const sqlParams = params(draft, sorting, page, pageSize)
  const query = useQuery({
    queryKey: [config.reportKey, "report", queryParams],
    queryFn: () => Api.readErpWo(queryParams),
    placeholderData: keepPreviousData,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
  const options = useQuery({
    queryKey: [config.reportKey, "options"],
    queryFn: () => Api.readErpWoOptions(),
    staleTime: 600000,
    retry: false,
  })
  const lines = useQuery({
    queryKey: [config.reportKey, "lines"],
    queryFn: () => Api.readErpWoLines(),
    staleTime: 600000,
    retry: false,
  })
  const sql = useQuery({
    queryKey: [config.reportKey, "sql", sqlParams],
    queryFn: () => Api.readErpWoSql(sqlParams),
    enabled: sqlOpen && !error,
    retry: false,
  })
  const total = query.data?.total ?? 0
  const pages = pageSize === 0 ? 1 : Math.max(1, Math.ceil(total / pageSize))
  const columns = useMemo<ColumnDef<ErpWoRow>[]>(
    () =>
      keys.map((key) => ({
        id: key,
        accessorKey: key,
        header: config.fields[key].label,
        size: config.fields[key].width,
        minSize: 60,
        maxSize: 700,
        cell: ({ getValue, row }) => {
          const text = woText(key, getValue())
          if (key !== "wo") return text
          return (
            <span className="flex min-w-0 items-center gap-1">
              <button
                type="button"
                className="max-w-full cursor-pointer overflow-hidden text-left text-ellipsis whitespace-nowrap underline decoration-dotted underline-offset-2"
                title={`${text}（雙擊查看明細）`}
                disabled={query.isPlaceholderData}
                onDoubleClick={() => setDetailWo(row.original.wo)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault()
                    setDetailWo(row.original.wo)
                  }
                }}
              >
                {text}
              </button>
              <button
                type="button"
                className="inline-flex size-4 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50"
                title={`複製工單 ${text}`}
                aria-label={`複製工單 ${text}`}
                disabled={query.isPlaceholderData}
                onDoubleClick={(event) => event.stopPropagation()}
                onClick={async (event) => {
                  event.stopPropagation()
                  try {
                    await copyTextToClipboard(row.original.wo)
                    toast.showSuccessToast(`已複製工單：${row.original.wo}`)
                  } catch {
                    toast.showErrorToast(
                      "無法存取剪貼簿，請選取工單編號手動複製。",
                    )
                  }
                }}
              >
                <Copy className="size-3" aria-hidden="true" />
              </button>
            </span>
          )
        },
      })),
    [query.isPlaceholderData, toast],
  )
  // 只過濾已載入的資料，不重新查詢 ERP
  const visibleRows = useMemo(() => {
    const rows = query.data?.data ?? emptyRows
    const keyword = quickFilter.trim().toLowerCase()
    if (!keyword) return rows
    return rows.filter((row) =>
      quickFilterKeys.some((key) => row[key]?.toLowerCase().includes(keyword)),
    )
  }, [query.data, quickFilter])
  const table = useReactTable({
    data: visibleRows,
    columns,
    getRowId: (row) => row.wo,
    state: {
      sorting,
      columnVisibility: visibility,
      columnOrder: order,
      columnSizing: sizing,
    },
    getCoreRowModel: getCoreRowModel(),
    manualSorting: true,
    enableSortingRemoval: false,
    onSortingChange: (update) => {
      setSorting((current) =>
        typeof update === "function" ? update(current) : update,
      )
      setPage(1)
    },
    onColumnVisibilityChange: setVisibility,
    onColumnOrderChange: setOrder,
    onColumnSizingChange: setSizing,
    columnResizeMode: "onChange",
  })

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ layoutVersion: 1, order, visibility, sizing }),
      )
    } catch {
      /* 儲存失敗不影響查詢。 */
    }
  }, [order, visibility, sizing])

  useEffect(() => {
    if (query.isSuccess && !query.isPlaceholderData && page > pages)
      setPage(pages)
  }, [query.isSuccess, query.isPlaceholderData, page, pages])

  // 詳細視窗的上一張／下一張順序＝列表目前顯示順序。
  const rowWos = useMemo(() => visibleRows.map((row) => row.wo), [visibleRows])

  // 切換明細時，列表選取列同步移動並捲到可見位置。
  function navigateDetail(wo: string) {
    setDetailWo(wo)
    const row = [
      ...(tableWrap.current?.querySelectorAll("tr[data-wo]") ?? []),
    ].find((el) => el.getAttribute("data-wo") === wo) as
      | HTMLTableRowElement
      | undefined
    if (row) {
      selectRow(row)
      row.scrollIntoView({ block: "nearest" })
    }
  }

  // 更新表單草稿，按查詢才送出條件。
  function update<K extends keyof Filters>(key: K, value: Filters[K]) {
    setDraft((current) => ({ ...current, [key]: value }))
  }

  // 直接切換列樣式，避免選取時重繪整張表格。
  function selectRow(row: HTMLTableRowElement) {
    selectedRow.current?.classList.remove("is-selected")
    selectedRow.current?.setAttribute("aria-selected", "false")
    row.classList.add("is-selected")
    row.setAttribute("aria-selected", "true")
    selectedRow.current = row
  }

  // 查詢或重新整理已輸入的條件。
  function submit(event: FormEvent) {
    event.preventDefault()
    if (error) return
    selectionVersion.current += 1
    setSelectedOrders(new Set())
    setPage(1)
    if (page === 1 && JSON.stringify(draft) === JSON.stringify(submitted))
      void query.refetch()
    else setSubmitted({ ...draft })
  }

  // 清除後恢復當月、工單升序與第一頁。
  function clear() {
    selectionVersion.current += 1
    setSelectedOrders(new Set())
    const defaults = defaultFilters()
    setPageSize(50)
    setDraft(defaults)
    setSubmitted(defaults)
    setSorting([{ id: "wo", desc: false }])
    setPage(1)
  }

  // 將指定欄位往左或往右移動一格。
  function moveColumn(index: number, offset: number) {
    setOrder((current) => {
      const next = [...current]
      const target = index + offset
      if (target < 0 || target >= next.length) return current
      ;[next[index], next[target]] = [next[target], next[index]]
      return next
    })
  }

  // 複製目前草稿所產生的 SQL，剪貼簿失敗時保留可手動選取內容。
  async function copySql() {
    if (!sql.data) return
    try {
      await navigator.clipboard.writeText(sql.data.sql)
      toast.showSuccessToast("已複製 SQL")
    } catch {
      toast.showErrorToast("無法存取剪貼簿，請在下方選取 SQL 手動複製。")
    }
  }

  async function selectAllMatching() {
    const version = ++selectionVersion.current
    setSelectingAll(true)
    try {
      const result = await Api.readErpWo(params(submitted, sorting, 1, 0))
      if (version !== selectionVersion.current) return
      if (result.data.length !== result.total)
        throw new Error("Incomplete result")
      setSelectedOrders(new Set(result.data.map((row) => row.wo)))
    } catch {
      if (version === selectionVersion.current)
        toast.showErrorToast("全選失敗，請稍後重試。")
    } finally {
      setSelectingAll(false)
    }
  }

  async function exportExcel() {
    if (exportInProgress.current) return
    const fields = table
      .getVisibleLeafColumns()
      .map((column) => column.id as ErpWoFieldKey)
      .filter((key) => config.fields[key].exportable)
    if (!fields.length) return
    const exportParams = params(submitted, sorting, 1, 0)
    exportInProgress.current = true
    setExporting(true)
    try {
      const [result, { downloadExcel }] = await Promise.all([
        Api.readErpWo(exportParams),
        import("./exportExcel"),
      ])
      if (result.data.length !== result.total)
        throw new Error("Incomplete export")
      await downloadExcel(result.data, fields)
      toast.showSuccessToast(`已匯出 ${result.data.length} 筆工單`)
    } catch {
      toast.showErrorToast("Excel 下載失敗，請稍後重試或縮小查詢範圍。")
    } finally {
      exportInProgress.current = false
      setExporting(false)
    }
  }

  const searchSummary = [
    `${draft.inputDateFrom || "未填起日"}～${draft.inputDateTo || "未填迄日"}`,
    ...(
      [
        ["工單前綴", normalizePrefixes(draft.wo)],
        ["料號前綴", normalizePrefixes(draft.partNo)],
        ["生產批號前綴", normalizePrefixes(draft.lotNo)],
        ["工單狀態", draft.status],
        ["工單型態", draft.woType],
        ["MES 流程類型", draft.mesFlowType],
        ["生產線", draft.lineNo],
      ] as const
    )
      .filter(([, values]) => values.length > 0)
      .map(([label, values]) => `${label} ${values.length} 項`),
  ].join("｜")
  const hasUnsubmittedFilters =
    JSON.stringify(draft) !== JSON.stringify(submitted)

  return (
    <section className="flex min-w-0 flex-col gap-4">
      <PageHeader
        tabKey={config.reportKey}
        title={config.reportTitle}
        description={config.reportDescription}
      />
      <div className="rounded-lg border">
        <div className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
          <div className="min-w-0">
            <span className="font-medium">搜尋條件</span>
            {!searchExpanded && (
              <span className="ml-3 break-words text-xs text-muted-foreground">
                {searchSummary}
                {hasUnsubmittedFilters && (
                  <span className="ml-2">（條件已修改，尚未查詢）</span>
                )}
                {error && (
                  <span className="ml-2 text-destructive">
                    （條件有誤，請展開修正）
                  </span>
                )}
              </span>
            )}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="shrink-0"
            aria-expanded={searchExpanded}
            aria-controls={`${formId}-search`}
            onClick={() => setSearchExpanded((expanded) => !expanded)}
          >
            {searchExpanded ? "收合搜尋" : "展開搜尋"}
          </Button>
        </div>
        <form
          id={`${formId}-search`}
          onSubmit={submit}
          className={
            searchExpanded
              ? "flex flex-wrap items-end gap-3 border-t p-3 text-sm"
              : "hidden"
          }
        >
          <label htmlFor={`${formId}-inputDateFrom`} className="grid gap-1">
            開單日期起
            <Input
              id={`${formId}-inputDateFrom`}
              type="date"
              required
              className="h-8 w-40"
              value={draft.inputDateFrom}
              onChange={(e) => update("inputDateFrom", e.target.value)}
            />
          </label>
          <label htmlFor={`${formId}-inputDateTo`} className="grid gap-1">
            開單日期迄（含起迄日最多 100 天）
            <Input
              id={`${formId}-inputDateTo`}
              type="date"
              required
              className="h-8 w-40"
              value={draft.inputDateTo}
              onChange={(e) => update("inputDateTo", e.target.value)}
            />
          </label>
          <label htmlFor={`${formId}-wo`} className="grid gap-1">
            工單前綴
            <Input
              id={`${formId}-wo`}
              className="h-8 w-60"
              placeholder="例如：5101,5102（逗號分隔）"
              title="支援半形或全形逗號；符合任一前綴即可。每項最多 50 字元。"
              maxLength={1000}
              value={draft.wo}
              onChange={(e) => update("wo", e.target.value)}
            />
          </label>
          <label htmlFor={`${formId}-partNo`} className="grid gap-1">
            料號前綴
            <Input
              id={`${formId}-partNo`}
              className="h-8 w-60"
              placeholder="多個料號前綴以逗號分隔"
              title="支援半形或全形逗號；符合任一前綴即可。每項最多 50 字元。"
              maxLength={1000}
              value={draft.partNo}
              onChange={(e) => update("partNo", e.target.value)}
            />
          </label>

          <label htmlFor={`${formId}-lotNo`} className="grid gap-1">
            生產批號前綴
            <Input
              id={`${formId}-lotNo`}
              className="h-8 w-60"
              placeholder="多個生產批號前綴以逗號分隔"
              title="支援半形或全形逗號；符合任一前綴即可。每項最多 50 字元。"
              maxLength={1000}
              value={draft.lotNo}
              onChange={(e) => update("lotNo", e.target.value)}
            />
          </label>

          <div className="flex w-full flex-wrap items-start gap-3">
            <fieldset className="min-w-0 rounded-lg border px-3 pb-3 pt-2">
              <legend className="px-1 text-xs">工單狀態</legend>
              <p className="mb-2 text-xs text-muted-foreground">
                可多選，未勾選為全部
              </p>
              <div className="flex flex-col items-start gap-2">
                {options.data?.statuses.map((item) => (
                  <label
                    key={item.value}
                    className="flex items-center gap-1 whitespace-nowrap"
                  >
                    <input
                      type="checkbox"
                      className="size-4"
                      checked={draft.status.includes(item.value)}
                      onChange={(event) => {
                        const checked = event.target.checked
                        setDraft((current) => ({
                          ...current,
                          status: checked
                            ? [...new Set([...current.status, item.value])]
                            : current.status.filter(
                                (value) => value !== item.value,
                              ),
                        }))
                      }}
                    />
                    {item.label}
                  </label>
                ))}
                {options.isPending && (
                  <span role="status">載入狀態選項中…</span>
                )}
                {options.isError && (
                  <span role="alert">狀態選項載入失敗，請重新整理頁面。</span>
                )}
              </div>
            </fieldset>
            {(
              [
                {
                  key: "woType",
                  title: "工單型態",
                  items: options.data?.wo_types,
                  pending: options.isPending,
                  failed: options.isError,
                },
                {
                  key: "mesFlowType",
                  title: "MES 工單流程類型",
                  items: flowTypes,
                  pending: false,
                  failed: false,
                },
                {
                  key: "lineNo",
                  title: "生產線（機器編號）",
                  items: lines.data,
                  pending: lines.isPending,
                  failed: lines.isError,
                },
              ] as const
            ).map(({ key, title, items, pending, failed }) => (
              <fieldset
                key={key}
                className={
                  key === "lineNo"
                    ? "min-w-0 flex-[1_1_28rem] rounded-lg border px-3 pb-3 pt-2"
                    : "min-w-0 rounded-lg border px-3 pb-3 pt-2"
                }
              >
                <legend className="px-1 text-xs">{title}</legend>
                <p className="mb-2 text-xs text-muted-foreground">
                  可多選，未勾選為全部
                </p>
                <div
                  className={
                    key === "lineNo"
                      ? "grid grid-cols-[repeat(auto-fit,minmax(min(100%,14rem),1fr))] items-start gap-x-4 gap-y-2"
                      : "flex flex-col items-start gap-2"
                  }
                >
                  {items?.map((item) => (
                    <label key={item.value} className="flex items-start gap-1">
                      <input
                        type="checkbox"
                        className="mt-0.5 size-4 shrink-0"
                        checked={draft[key].includes(item.value)}
                        onChange={(event) => {
                          const checked = event.target.checked
                          setDraft((current) => ({
                            ...current,
                            [key]: checked
                              ? [...new Set([...current[key], item.value])]
                              : current[key].filter(
                                  (value) => value !== item.value,
                                ),
                          }))
                        }}
                      />
                      {item.label}
                    </label>
                  ))}
                  {pending && <span role="status">載入選項中…</span>}
                  {failed && (
                    <span role="alert">選項載入失敗，請重新整理頁面。</span>
                  )}
                  {!pending && !failed && items?.length === 0 && (
                    <span>無可用選項</span>
                  )}
                </div>
              </fieldset>
            ))}
          </div>

          <div className="flex w-full flex-wrap gap-2">
            <Button
              type="submit"
              size="sm"
              disabled={Boolean(error) || query.isFetching}
            >
              查詢
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={clear}>
              清除條件
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={query.isFetching}
              onClick={() => void query.refetch()}
            >
              <RefreshCw className="size-3.5" />
              刷新
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={Boolean(error)}
              onClick={() => setSqlOpen(true)}
            >
              SQL
            </Button>
          </div>
          {error && (
            <p role="alert" className="w-full text-destructive">
              {error}
            </p>
          )}
        </form>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span>已選 {selectedOrders.size} 張工單</span>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={selectingAll || query.isFetching || query.isError || !total}
          onClick={() => void selectAllMatching()}
        >
          {selectingAll ? "選取中…" : "選取全部符合條件"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!selectedOrders.size && !selectingAll}
          onClick={() => {
            selectionVersion.current += 1
            setSelectedOrders(new Set())
          }}
        >
          清除選取
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={!selectedOrders.size || selectingAll}
          onClick={() => setSavingOrders([...selectedOrders])}
        >
          保存為追蹤清單
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-expanded={trackingOpen}
          onClick={() => setTrackingOpen((open) => !open)}
        >
          追蹤清單
        </Button>
      </div>
      {trackingOpen && (
        <SlidePanel title="追蹤清單" onClose={closeTracking}>
          <TrackingPanel selectedOrders={selectedOrders} />
        </SlidePanel>
      )}
      {savingOrders !== null && (
        <SaveTrackingDialog
          workOrders={savingOrders}
          onClose={() => setSavingOrders(null)}
        />
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <Input
            type="search"
            aria-label="即時過濾查詢結果"
            placeholder="即時過濾：工單、料號、品名、規格、批號"
            className="h-8 w-72"
            value={quickFilter}
            onChange={(event) => setQuickFilter(event.target.value)}
          />
          {quickFilter.trim() && (
            <span role="status">
              本頁顯示 {visibleRows.length} / {query.data?.data.length ?? 0} 筆
            </span>
          )}
          <span>雙擊工單編號查看明細。</span>
        </div>
        <div className="ml-auto flex items-center gap-2">
          {config.enableExport && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={
                exporting || query.isFetching || query.isError || !total
              }
              onClick={() => void exportExcel()}
            >
              {exporting ? "正在產生 Excel…" : "下載 Excel（全部頁次）"}
            </Button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" size="sm" variant="outline">
                <Settings2 className="size-3.5" />
                欄位
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              className="max-h-[65vh] w-80 overflow-y-auto"
            >
              <DropdownMenuLabel>欄位顯示與順序</DropdownMenuLabel>
              <DropdownMenuSeparator />
              {order.map((id, index) => (
                <div key={id} className="flex items-center gap-1 pr-1">
                  <DropdownMenuCheckboxItem
                    className="flex-1"
                    checked={table.getColumn(id)?.getIsVisible()}
                    disabled={
                      table.getColumn(id)?.getIsVisible() &&
                      table.getVisibleLeafColumns().length === 1
                    }
                    onCheckedChange={(checked) =>
                      table.getColumn(id)?.toggleVisibility(Boolean(checked))
                    }
                    onSelect={(event) => event.preventDefault()}
                  >
                    {config.fields[id as ErpWoFieldKey].label}
                  </DropdownMenuCheckboxItem>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-6"
                    aria-label={`${config.fields[id as ErpWoFieldKey].label}往前`}
                    disabled={index === 0}
                    onClick={() => moveColumn(index, -1)}
                  >
                    <ArrowUp className="size-3" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-6"
                    aria-label={`${config.fields[id as ErpWoFieldKey].label}往後`}
                    disabled={index === order.length - 1}
                    onClick={() => moveColumn(index, 1)}
                  >
                    <ArrowDown className="size-3" />
                  </Button>
                </div>
              ))}
              <DropdownMenuSeparator />
              <Button
                type="button"
                variant="ghost"
                className="w-full"
                onClick={() => {
                  setOrder(keys)
                  setVisibility(
                    Object.fromEntries(
                      keys.map((key) => [key, config.fields[key].visible]),
                    ),
                  )
                  setSizing({})
                }}
              >
                恢復預設欄位
              </Button>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      {query.isFetching && <p role="status">查詢中…</p>}
      {query.isError && (
        <p role="alert" className="text-destructive">
          {woError(query.error)}
        </p>
      )}
      {options.isError && (
        <p role="alert" className="text-destructive">
          篩選選項載入失敗。
          <button
            type="button"
            className="underline"
            onClick={() => void options.refetch()}
          >
            重新載入
          </button>
        </p>
      )}
      {query.isSuccess && !query.isFetching && query.data.data.length === 0 && (
        <p>查無符合條件的工單。</p>
      )}
      {query.isSuccess && (
        <div
          ref={tableWrap}
          className="max-h-[65vh] overflow-auto border border-[#8b8b8b] bg-white"
          aria-busy={query.isFetching}
        >
          <table
            aria-label="工單查詢結果"
            className="border-collapse select-none text-[12px] leading-[16px] text-[#1f2937]"
            style={{ width: table.getTotalSize() + 36, tableLayout: "fixed" }}
          >
            <thead className="sticky top-0 z-10 bg-[#eeeeee]">
              <tr>
                <th
                  style={{ width: 36 }}
                  className="border-b border-r text-center"
                >
                  <input
                    type="checkbox"
                    aria-label="全選當頁工單"
                    disabled={query.isPlaceholderData || selectingAll}
                    checked={
                      visibleRows.length > 0 &&
                      visibleRows.every((row) => selectedOrders.has(row.wo))
                    }
                    ref={(node) => {
                      if (node)
                        node.indeterminate =
                          Boolean(
                            visibleRows.some((row) =>
                              selectedOrders.has(row.wo),
                            ),
                          ) &&
                          !visibleRows.every((row) =>
                            selectedOrders.has(row.wo),
                          )
                    }}
                    onChange={(event) => {
                      const checked = event.target.checked
                      setSelectedOrders((current) => {
                        const next = new Set(current)
                        for (const row of visibleRows) {
                          if (checked) next.add(row.wo)
                          else next.delete(row.wo)
                        }
                        return next
                      })
                    }}
                  />
                </th>
                {table.getHeaderGroups()[0].headers.map((header) => (
                  <th
                    key={header.id}
                    className="relative h-[22px] overflow-hidden whitespace-nowrap border-b border-r border-[#8b8b8b] px-1 py-0.5 text-left font-normal"
                    style={{ width: header.getSize() }}
                    aria-sort={
                      header.column.getIsSorted() === "asc"
                        ? "ascending"
                        : header.column.getIsSorted() === "desc"
                          ? "descending"
                          : "none"
                    }
                  >
                    <button
                      type="button"
                      onClick={header.column.getToggleSortingHandler()}
                    >
                      {flexRender(
                        header.column.columnDef.header,
                        header.getContext(),
                      )}
                      {header.column.getIsSorted() === "asc"
                        ? " ↑"
                        : header.column.getIsSorted() === "desc"
                          ? " ↓"
                          : ""}
                    </button>
                    <hr
                      tabIndex={0}
                      aria-label={`調整${config.fields[header.id as ErpWoFieldKey].label}寬度`}
                      aria-orientation="vertical"
                      aria-valuenow={header.getSize()}
                      className="absolute right-0 top-0 h-full w-2 cursor-col-resize touch-none"
                      onMouseDown={header.getResizeHandler()}
                      onTouchStart={header.getResizeHandler()}
                      onKeyDown={(event) => {
                        if (
                          event.key === "ArrowLeft" ||
                          event.key === "ArrowRight"
                        ) {
                          event.preventDefault()
                          setSizing((current) => ({
                            ...current,
                            [header.id]: Math.max(
                              60,
                              Math.min(
                                700,
                                header.getSize() +
                                  (event.key === "ArrowRight" ? 10 : -10),
                              ),
                            ),
                          }))
                        }
                      }}
                    />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.getRowModel().rows.map((row) => (
                <tr
                  key={row.id}
                  data-wo={row.id}
                  tabIndex={0}
                  className="erp-item-row"
                  onClick={(event) => selectRow(event.currentTarget)}
                  onFocus={(event) => selectRow(event.currentTarget)}
                >
                  <td className="border-r text-center">
                    <input
                      type="checkbox"
                      aria-label={`選取工單 ${row.id}`}
                      disabled={query.isPlaceholderData || selectingAll}
                      checked={selectedOrders.has(row.id)}
                      onClick={(event) => event.stopPropagation()}
                      onChange={(event) => {
                        const checked = event.target.checked
                        setSelectedOrders((current) => {
                          const next = new Set(current)
                          if (checked) next.add(row.id)
                          else next.delete(row.id)
                          return next
                        })
                      }}
                    />
                  </td>
                  {row.getVisibleCells().map((cell) => (
                    <td
                      key={cell.id}
                      title={woText(
                        cell.column.id as ErpWoFieldKey,
                        cell.getValue(),
                      )}
                      className="h-[17px] overflow-hidden text-ellipsis whitespace-nowrap border-r border-[#b8b8b8] px-1 py-0"
                    >
                      {flexRender(
                        cell.column.columnDef.cell,
                        cell.getContext(),
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="-mt-4 flex flex-wrap items-center justify-between gap-3 rounded-b-md border border-t-0 bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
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
              value={String(pageSize)}
              disabled={query.isFetching}
              onValueChange={(value) => {
                setPageSize(Number(value) as PageSize)
                setPage(1)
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
            第 <span className="font-medium text-foreground">{page}</span> /{" "}
            {pages} 頁
          </span>
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="size-7"
              aria-label="第一頁"
              disabled={page <= 1 || query.isFetching}
              onClick={() => setPage(1)}
            >
              <ChevronsLeft className="size-4" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="size-7"
              aria-label="上一頁"
              disabled={page <= 1 || query.isFetching}
              onClick={() => setPage((value) => value - 1)}
            >
              <ChevronLeft className="size-4" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="size-7"
              aria-label="下一頁"
              disabled={page >= pages || query.isFetching}
              onClick={() => setPage((value) => value + 1)}
            >
              <ChevronRight className="size-4" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="size-7"
              aria-label="最後頁"
              disabled={page >= pages || query.isFetching}
              onClick={() => setPage(pages)}
            >
              <ChevronsRight className="size-4" />
            </Button>
          </div>
        </div>
      </div>
      {detailWo && (
        <ErpWoDetailDialog
          wo={detailWo}
          wos={rowWos}
          onNavigate={navigateDetail}
          onClose={() => setDetailWo(null)}
        />
      )}
      <Dialog open={sqlOpen} onOpenChange={setSqlOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>預計執行的 SQL</DialogTitle>
            <DialogDescription>
              依目前輸入的查詢條件產生，僅供檢視及複製。
            </DialogDescription>
          </DialogHeader>
          {sql.isPending && <p role="status">產生 SQL 中…</p>}
          {sql.isError && <p role="alert">{woError(sql.error)}</p>}
          {sql.data && (
            <>
              <Button
                type="button"
                variant="outline"
                className="justify-self-start"
                onClick={copySql}
              >
                <Copy className="size-4" />
                複製 SQL
              </Button>
              <pre className="overflow-x-auto whitespace-pre-wrap rounded border bg-muted p-3 text-xs">
                {sql.data.sql}
              </pre>
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  )
}

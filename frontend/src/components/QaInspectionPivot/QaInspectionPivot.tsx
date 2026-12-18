import {
  type CollisionDetection,
  DndContext,
  type DragEndEvent,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  pointerWithin,
  rectIntersection,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core"
import { useMutation } from "@tanstack/react-query"
import { ChevronDown, ChevronRight, Download, Search } from "lucide-react"
import {
  type FormEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react"
import {
  ApiError,
  PageQaInspectionPivotService,
  type QaPivotRow,
} from "@/client"
import { PageHeader } from "@/components/Common/PageHeader"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import useCustomToast from "@/hooks/useCustomToast"
import { DropZone, PivotChip } from "./PivotChip"
import {
  branchKeys,
  buildGrid,
  cellText,
  computePivot,
  DEFAULT_LAYOUT,
  DIMENSIONS,
  fieldLabel,
  fieldValues,
  type HeadCell,
  type Layout,
  MEASURES,
  moveField,
  sanitizeLayout,
  VERDICTS,
  type Verdict,
  type Zone,
  zoneOf,
} from "./pivot"

const REPORT_KEY = "qa.inspection_pivot"
const TITLE = "檢驗單判定樞紐"
const STORAGE_KEY = `dodo-report:${REPORT_KEY}:layout:v1`
const BASES = {
  created: "起單（巡檢）",
  reviewed: "審核時間",
  judged: "判定時間",
} as const
type Basis = keyof typeof BASES
type Filters = { basis: Basis; from: string; to: string; statuses: Verdict[] }
const EMPTY: QaPivotRow[] = []

// 預設本月一日到台灣今天，判定結果全選。
function initialFilters(): Filters {
  const today = new Date().toLocaleDateString("sv-SE", {
    timeZone: "Asia/Taipei",
  })
  return {
    basis: "created",
    from: `${today.slice(0, 8)}01`,
    to: today,
    statuses: VERDICTS.map(([key]) => key),
  }
}

function readLayout(): Layout {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    return saved ? sanitizeLayout(JSON.parse(saved)) : DEFAULT_LAYOUT
  } catch {
    return DEFAULT_LAYOUT
  }
}

// 優先命中欄位標籤（插入位置），其次是區塊（加到最後）。
const collision: CollisionDetection = (args) => {
  const hits = pointerWithin(args).filter((hit) => hit.id !== args.active.id)
  const chips = hits.filter((hit) => String(hit.id).startsWith("chip:"))
  if (chips.length) return chips
  if (hits.length) return hits
  return rectIntersection(args).filter((hit) => hit.id !== args.active.id)
}

// 列區最後一格兼作放置區，列欄位為空時整格即放置區。
function RowZoneCell({
  children,
  last,
}: {
  children: ReactNode
  last: boolean
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: "zone:rows",
    disabled: !last,
  })
  return (
    <th
      ref={last ? setNodeRef : undefined}
      data-pivot-zone={last ? "rows" : undefined}
      className={`border-r border-b px-1 py-1 text-left align-bottom font-normal ${isOver ? "bg-sky-50 dark:bg-sky-950" : ""}`}
    >
      {children}
    </th>
  )
}

const headClass: Record<HeadCell["kind"], string> = {
  node: "",
  subtotal: "bg-slate-100 dark:bg-slate-800",
  grand: "bg-emerald-50 dark:bg-emerald-950",
  measure: "",
}

// 資料改由專用唯讀 API 取得單據明細，彙總、拖拉與篩選在前端進行。
export function QaInspectionPivot() {
  const toast = useCustomToast()
  const [filters, setFilters] = useState<Filters>(initialFilters)
  const [layout, setLayoutState] = useState<Layout>(readLayout)
  const [collapsedRows, setCollapsedRows] = useState<Set<string>>(new Set())
  const [collapsedCols, setCollapsedCols] = useState<Set<string>>(new Set())
  const [showBars, setShowBars] = useState(true)
  const [dragging, setDragging] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor),
  )
  const report = useMutation({
    mutationFn: (next: Filters) =>
      PageQaInspectionPivotService.readQaInspectionPivot({
        basis: next.basis,
        dateFrom: next.from || undefined,
        dateTo: next.to || undefined,
        statuses: next.statuses,
      }),
    retry: false,
  })
  const records = report.data ?? EMPTY
  const pivot = useMemo(() => computePivot(records, layout), [records, layout])
  const grid = useMemo(
    () =>
      layout.data.length
        ? buildGrid(pivot, layout, collapsedRows, collapsedCols)
        : null,
    [pivot, layout, collapsedRows, collapsedCols],
  )

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(layout))
    } catch {
      /* 無法保存時仍可使用。 */
    }
  }, [layout])

  // 改變列欄欄位時展開狀態失去意義，一併重置。
  const setLayout = useCallback((next: Layout, resetExpand = true) => {
    setLayoutState(next)
    if (resetExpand) {
      setCollapsedRows(new Set())
      setCollapsedCols(new Set())
    }
  }, [])
  const move = (field: string, zone: Zone, index?: number) =>
    setLayout(moveField(layout, field, zone, index))

  function onDragEnd(event: DragEndEvent) {
    setDragging(null)
    const { active, over } = event
    if (!over) return
    const field = String(active.id).slice(5)
    const target = String(over.id)
    if (target.startsWith("zone:")) {
      move(field, target.slice(5) as Zone)
      return
    }
    const other = target.slice(5)
    const zone = zoneOf(layout, other)
    if (zone === "list") {
      move(field, "list")
      return
    }
    // 依放開時游標在目標標籤的左半或右半，決定插在前面或後面。
    const start = event.activatorEvent as PointerEvent
    const x = (start.clientX ?? 0) + event.delta.x
    const after = x > over.rect.left + over.rect.width / 2
    move(field, zone, layout[zone].indexOf(other) + (after ? 1 : 0))
  }

  function search(event: FormEvent) {
    event.preventDefault()
    if (report.isPending) return
    if (!filters.statuses.length) {
      toast.showErrorToast("請至少選擇一項判定結果")
      return
    }
    setCollapsedRows(new Set())
    setCollapsedCols(new Set())
    report.mutate(filters)
  }

  async function exportExcel() {
    if (!grid || exporting) return
    setExporting(true)
    try {
      const { downloadPivot } = await import("./exportExcel")
      await downloadPivot(TITLE, grid, layout)
      toast.showSuccessToast("Excel 已匯出")
    } catch {
      toast.showErrorToast("Excel 匯出失敗，請稍後再試。")
    } finally {
      setExporting(false)
    }
  }

  const chip = (field: string, zone: Zone) => (
    <PivotChip
      key={field}
      field={field}
      zone={zone}
      layout={layout}
      values={() => fieldValues(records, field)}
      onMove={(z) => move(field, z)}
      onSort={(dir) =>
        setLayout({ ...layout, sort: { ...layout.sort, [field]: dir } }, false)
      }
      onExclude={(excluded) =>
        setLayout(
          { ...layout, excluded: { ...layout.excluded, [field]: excluded } },
          false,
        )
      }
    />
  )
  const toggle = (area: "rows" | "cols", key: string) => {
    const [state, set] =
      area === "rows"
        ? [collapsedRows, setCollapsedRows]
        : [collapsedCols, setCollapsedCols]
    const next = new Set(state)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    set(next)
  }
  const headLabel = (cell: HeadCell, area: "rows" | "cols") =>
    cell.toggle ? (
      <button
        type="button"
        className="inline-flex items-center gap-1 text-left"
        aria-expanded={!cell.toggle.collapsed}
        aria-label={`${cell.toggle.collapsed ? "展開" : "收合"} ${cell.label}`}
        onClick={() => toggle(area, cell.toggle?.key ?? "")}
      >
        {cell.toggle.collapsed ? (
          <ChevronRight className="size-3 shrink-0" />
        ) : (
          <ChevronDown className="size-3 shrink-0" />
        )}
        {cell.label}
      </button>
    ) : (
      cell.label
    )

  const detail =
    report.error instanceof ApiError &&
    report.error.status === 422 &&
    typeof (report.error.body as { detail?: unknown })?.detail === "string"
      ? (report.error.body as { detail: string }).detail
      : "查詢失敗，請稍後按查詢重試。"
  const unused = (list: { key: string }[]) =>
    list.filter((f) => zoneOf(layout, f.key) === "list")
  const n = layout.rows.length
  const N = Math.max(n, 1)
  const H = grid?.headerRows.length ?? 0
  const filtered = Object.values(layout.excluded).some((v) => v.length)
  const totalSheets = new Set(records.map((r) => r.qc_no)).size

  return (
    <div className="space-y-3" data-testid="qa-inspection-pivot">
      <PageHeader
        tabKey={REPORT_KEY}
        title={TITLE}
        description="拖拉欄位到列、欄、資料區，自由彙總已審核檢驗單的判定張數與比率。"
      />
      <form
        onSubmit={search}
        className="space-y-3 rounded-md border bg-background p-3 text-sm"
      >
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <label className="flex items-center gap-2">
            日期基準
            <select
              className="h-8 rounded-md border bg-background px-2 text-sm"
              value={filters.basis}
              onChange={(e) =>
                setFilters({ ...filters, basis: e.target.value as Basis })
              }
            >
              {Object.entries(BASES).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <div className="flex items-center gap-2">
            <Input
              type="date"
              aria-label="日期起"
              className="h-8 w-36 px-1 text-xs md:text-xs"
              value={filters.from}
              onChange={(e) => setFilters({ ...filters, from: e.target.value })}
            />
            <span>～</span>
            <Input
              type="date"
              aria-label="日期迄"
              className="h-8 w-36 px-1 text-xs md:text-xs"
              value={filters.to}
              onChange={(e) => setFilters({ ...filters, to: e.target.value })}
            />
          </div>
          <fieldset className="flex flex-wrap items-center gap-3">
            <legend className="sr-only">判定結果</legend>
            <span aria-hidden="true">判定結果</span>
            {VERDICTS.map(([key, label]) => (
              <label key={key} className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={filters.statuses.includes(key)}
                  onChange={(e) =>
                    setFilters({
                      ...filters,
                      statuses: e.target.checked
                        ? [...filters.statuses, key]
                        : filters.statuses.filter((v) => v !== key),
                    })
                  }
                />
                {label}
              </label>
            ))}
          </fieldset>
        </div>
        {filters.basis === "judged" && filters.statuses.includes("pending") && (
          <p className="text-xs text-amber-700">
            待判定的檢驗單沒有判定時間，以判定時間為基準時不會被列入。
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" size="sm" disabled={report.isPending}>
            <Search className="size-4" />
            {report.isPending ? "查詢中…" : "查詢"}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setFilters(initialFilters())}
          >
            重設條件
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!grid || !records.length || exporting}
            onClick={exportExcel}
          >
            <Download className="size-4" />
            {exporting ? "匯出中…" : "匯出 Excel"}
          </Button>
          <span className="mx-1 h-5 border-l" />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setCollapsedRows(new Set())
              setCollapsedCols(new Set())
            }}
          >
            全部展開
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setCollapsedRows(new Set(branchKeys(pivot.rowTree)))
              setCollapsedCols(new Set(branchKeys(pivot.colTree)))
            }}
          >
            全部收合
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setLayout(DEFAULT_LAYOUT)}
          >
            還原版面
          </Button>
          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={showBars}
              onChange={(e) => setShowBars(e.target.checked)}
            />
            資料條
          </label>
          {report.isSuccess && (
            <span
              className="ml-auto text-xs text-muted-foreground"
              role="status"
            >
              共 {totalSheets.toLocaleString()} 筆單據
              {filtered && `，篩選後 ${pivot.records.toLocaleString()} 筆`}
            </span>
          )}
        </div>
      </form>
      {report.isError && (
        <p
          role="alert"
          className="rounded-md border border-destructive/30 p-3 text-sm text-destructive"
        >
          {detail}
        </p>
      )}
      <DndContext
        sensors={sensors}
        collisionDetection={collision}
        onDragStart={(e) => setDragging(String(e.active.id).slice(5))}
        onDragCancel={() => setDragging(null)}
        onDragEnd={onDragEnd}
      >
        <div className="rounded-md border bg-slate-50 text-xs dark:bg-slate-900">
          <DropZone
            zone="list"
            label="欄位清單"
            className="m-1 gap-x-3 bg-background/60"
          >
            {(
              [
                ["維度", unused(DIMENSIONS.filter((f) => f.group === "維度"))],
                ["日期", unused(DIMENSIONS.filter((f) => f.group === "日期"))],
                ["資料", unused(MEASURES)],
              ] as const
            ).map(([group, fields]) => (
              <div key={group} className="flex flex-wrap items-center gap-1">
                <span className="text-muted-foreground">{group}</span>
                {fields.map((f) => chip(f.key, "list"))}
              </div>
            ))}
            <span className="ml-auto text-muted-foreground">
              拖曳欄位到列、欄、資料區；拖回此處即移除
            </span>
          </DropZone>
          <div className="max-h-[65vh] overflow-auto border-t bg-background">
            <table
              aria-label="檢驗單判定樞紐表"
              className="border-collapse text-xs"
            >
              <thead className="sticky top-0 z-10 bg-slate-50 text-slate-700 dark:bg-slate-900 dark:text-slate-200">
                <tr>
                  <th colSpan={N} className="border-r border-b p-0 text-left">
                    <DropZone zone="data" label="資料區">
                      {layout.data.length ? (
                        layout.data.map((f) => chip(f, "data"))
                      ) : (
                        <span className="px-1 text-muted-foreground">
                          拖曳資料欄位到此
                        </span>
                      )}
                    </DropZone>
                  </th>
                  <th
                    colSpan={Math.max(grid?.valueCount ?? 1, 1)}
                    className="border-b p-0 text-left"
                  >
                    <DropZone zone="columns" label="欄區">
                      {layout.columns.length ? (
                        layout.columns.map((f) => chip(f, "columns"))
                      ) : (
                        <span className="px-1 text-muted-foreground">
                          拖曳欄位到此作為欄
                        </span>
                      )}
                    </DropZone>
                  </th>
                </tr>
                {(grid ? grid.headerRows : [[]]).map((cells, i) => (
                  <tr key={i}>
                    {i === 0 && H > 1 && (
                      <th
                        colSpan={N}
                        rowSpan={H - 1}
                        className="border-r border-b"
                      />
                    )}
                    {i === Math.max(H - 1, 0) &&
                      (n ? (
                        layout.rows.map((f, index) => (
                          <RowZoneCell key={f} last={index === n - 1}>
                            {chip(f, "rows")}
                          </RowZoneCell>
                        ))
                      ) : (
                        <RowZoneCell last>
                          <span className="px-1 font-normal text-muted-foreground">
                            拖曳欄位到此作為列
                          </span>
                        </RowZoneCell>
                      ))}
                    {cells.map((cell, j) => (
                      <th
                        key={j}
                        scope="col"
                        colSpan={cell.colSpan}
                        rowSpan={cell.rowSpan}
                        className={`whitespace-nowrap border-r border-b px-2 py-1 text-left font-medium ${headClass[cell.kind]}`}
                      >
                        {headLabel(cell, "cols")}
                      </th>
                    ))}
                  </tr>
                ))}
              </thead>
              <tbody>
                {grid &&
                  records.length > 0 &&
                  grid.body.map((row, i) => (
                    <tr
                      key={i}
                      className={
                        row.kind === "grand"
                          ? "font-semibold"
                          : row.kind === "subtotal"
                            ? "font-medium"
                            : ""
                      }
                    >
                      {row.heads.map((cell, j) => (
                        <th
                          key={j}
                          scope="row"
                          rowSpan={cell.rowSpan}
                          colSpan={cell.colSpan}
                          className={`max-w-72 border-r border-b px-2 py-1 text-left align-top font-[inherit] ${headClass[cell.kind] || "bg-slate-50/60 dark:bg-slate-900/60"}`}
                        >
                          {headLabel(cell, "rows")}
                        </th>
                      ))}
                      {row.values.map((cell, j) => {
                        const kind =
                          row.kind === "node" ? grid.valueKinds[j] : row.kind
                        const pct = Math.round((cell.bar ?? 0) * 100)
                        const color = cell.percent
                          ? "rgba(239,68,68,.28)"
                          : "rgba(14,165,233,.28)"
                        return (
                          <td
                            key={j}
                            className={`min-w-20 whitespace-nowrap border-r border-b px-2 py-1 text-right tabular-nums ${headClass[kind]}`}
                            style={
                              showBars && cell.bar !== null
                                ? {
                                    background: `linear-gradient(90deg, ${color} ${pct}%, transparent ${pct}%)`,
                                  }
                                : undefined
                            }
                          >
                            {cellText(cell.value, cell.percent)}
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                {(!grid || !records.length) && (
                  <tr>
                    <td
                      colSpan={N + Math.max(grid?.valueCount ?? 1, 1)}
                      className="p-8 text-center text-muted-foreground"
                    >
                      {!layout.data.length
                        ? "請把資料欄位（例如檢驗張數）拖到左上角的資料區"
                        : report.isPending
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
        </div>
        <DragOverlay dropAnimation={null}>
          {dragging && (
            <div className="inline-flex h-7 items-center rounded border border-sky-400 bg-background px-2 text-xs shadow-lg">
              {fieldLabel(dragging)}
            </div>
          )}
        </DragOverlay>
      </DndContext>
    </div>
  )
}

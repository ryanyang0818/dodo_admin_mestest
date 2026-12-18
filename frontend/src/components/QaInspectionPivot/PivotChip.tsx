import { useDraggable, useDroppable } from "@dnd-kit/core"
import { ArrowDown, ArrowUp, Filter, GripVertical } from "lucide-react"
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { Input } from "@/components/ui/input"
import {
  DIM_MAP,
  fieldLabel,
  type Layout,
  MEASURE_MAP,
  type SortDir,
  type Zone,
} from "./pivot"

const MOVES: Record<"dim" | "measure", [Zone, string][]> = {
  dim: [
    ["rows", "移到列區"],
    ["columns", "移到欄區"],
    ["list", "移回欄位清單"],
  ],
  measure: [
    ["data", "加入資料區"],
    ["list", "移回欄位清單"],
  ],
}

// 欄位標籤：可拖曳、可當放置目標；點名稱切換排序，漏斗開啟篩選與移動選單。
export function PivotChip({
  field,
  zone,
  layout,
  values,
  onMove,
  onSort,
  onExclude,
}: {
  field: string
  zone: Zone
  layout: Layout
  values: () => { value: string; count: number }[]
  onMove: (zone: Zone) => void
  onSort: (dir: SortDir) => void
  onExclude: (excluded: string[]) => void
}) {
  const id = `chip:${field}`
  const drag = useDraggable({ id })
  const drop = useDroppable({ id })
  const [open, setOpen] = useState(false)
  const anchor = useRef<HTMLDivElement | null>(null)
  const isDim = DIM_MAP.has(field)
  const sort = layout.sort[field] ?? "asc"
  const excluded = layout.excluded[field] ?? []
  const label = fieldLabel(field)
  return (
    <div
      ref={(node) => {
        drag.setNodeRef(node)
        drop.setNodeRef(node)
        anchor.current = node
      }}
      data-pivot-chip={field}
      className={`inline-flex h-7 shrink-0 select-none items-center rounded border bg-background text-xs shadow-sm ${drag.isDragging ? "opacity-40" : ""} ${drop.isOver && !drag.isDragging ? "ring-2 ring-sky-400" : ""} ${MEASURE_MAP.has(field) ? "border-emerald-300" : "border-slate-300"}`}
    >
      <button
        type="button"
        aria-label={`拖曳${label}`}
        className="flex h-full cursor-grab items-center px-1 text-muted-foreground active:cursor-grabbing"
        {...drag.listeners}
        {...drag.attributes}
      >
        <GripVertical className="size-3" />
      </button>
      <button
        type="button"
        className="flex h-full items-center gap-1 whitespace-nowrap pr-1"
        disabled={!isDim}
        aria-label={isDim ? `${label}排序` : label}
        onClick={() => onSort(sort === "asc" ? "desc" : "asc")}
      >
        {label}
        {isDim &&
          (sort === "asc" ? (
            <ArrowUp className="size-3 opacity-60" />
          ) : (
            <ArrowDown className="size-3 opacity-60" />
          ))}
      </button>
      <button
        type="button"
        aria-label={`${label}選單`}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={`flex h-full items-center border-l px-1 ${excluded.length ? "text-sky-600" : "text-muted-foreground"}`}
        onClick={() => setOpen(!open)}
      >
        <Filter className="size-3" />
      </button>
      {open && anchor.current && (
        <ChipMenu
          anchor={anchor.current}
          label={label}
          moves={MOVES[isDim ? "dim" : "measure"].filter(([z]) => z !== zone)}
          values={isDim ? values() : null}
          excluded={excluded}
          onClose={() => setOpen(false)}
          onMove={(z) => {
            setOpen(false)
            onMove(z)
          }}
          onExclude={onExclude}
        />
      )}
    </div>
  )
}

// 以 portal 浮在表格捲動區之外，點外面或 Esc 關閉。
function ChipMenu({
  anchor,
  label,
  moves,
  values,
  excluded,
  onClose,
  onMove,
  onExclude,
}: {
  anchor: HTMLElement
  label: string
  moves: [Zone, string][]
  values: { value: string; count: number }[] | null
  excluded: string[]
  onClose: () => void
  onMove: (zone: Zone) => void
  onExclude: (excluded: string[]) => void
}) {
  const panel = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState({ top: 0, left: 0 })
  const [search, setSearch] = useState("")
  useLayoutEffect(() => {
    const rect = anchor.getBoundingClientRect()
    setPosition({
      top: rect.bottom + 4,
      left: Math.min(rect.left, window.innerWidth - 300),
    })
  }, [anchor])
  useEffect(() => {
    const down = (event: MouseEvent) => {
      const target = event.target as Node
      if (!panel.current?.contains(target) && !anchor.contains(target))
        onClose()
    }
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose()
    }
    document.addEventListener("mousedown", down)
    document.addEventListener("keydown", key)
    return () => {
      document.removeEventListener("mousedown", down)
      document.removeEventListener("keydown", key)
    }
  }, [anchor, onClose])
  const hidden = useMemo(() => new Set(excluded), [excluded])
  const shown = (values ?? []).filter((v) =>
    v.value.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
  )
  return createPortal(
    <div
      ref={panel}
      role="dialog"
      aria-label={`${label}設定`}
      className="fixed z-50 w-72 rounded-md border bg-popover p-2 text-xs text-popover-foreground shadow-lg"
      style={position}
    >
      <div className="mb-2 flex flex-wrap gap-1">
        {moves.map(([zone, text]) => (
          <button
            key={zone}
            type="button"
            className="rounded border px-2 py-1 hover:bg-accent"
            onClick={() => onMove(zone)}
          >
            {text}
          </button>
        ))}
      </div>
      {values && (
        <>
          <Input
            aria-label={`搜尋${label}`}
            placeholder="搜尋值"
            className="mb-1 h-7 text-xs md:text-xs"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <div className="mb-1 flex gap-2">
            <button
              type="button"
              className="text-sky-700 hover:underline"
              onClick={() =>
                onExclude(
                  excluded.filter((v) => !shown.some((s) => s.value === v)),
                )
              }
            >
              全選
            </button>
            <button
              type="button"
              className="text-sky-700 hover:underline"
              onClick={() =>
                onExclude([
                  ...new Set([...excluded, ...shown.map((s) => s.value)]),
                ])
              }
            >
              全不選
            </button>
            <span className="ml-auto text-muted-foreground">
              已選 {(values.length - hidden.size).toLocaleString()}／
              {values.length.toLocaleString()}
            </span>
          </div>
          <div className="max-h-64 overflow-y-auto">
            {shown.map((item) => (
              <label
                key={item.value}
                className="flex items-center gap-2 rounded px-1 py-0.5 hover:bg-accent"
              >
                <input
                  type="checkbox"
                  checked={!hidden.has(item.value)}
                  onChange={(e) =>
                    onExclude(
                      e.target.checked
                        ? excluded.filter((v) => v !== item.value)
                        : [...excluded, item.value],
                    )
                  }
                />
                <span className="flex-1 truncate" title={item.value}>
                  {item.value}
                </span>
                <span className="text-muted-foreground">{item.count}</span>
              </label>
            ))}
            {!shown.length && (
              <p className="p-2 text-muted-foreground">
                {values.length ? "沒有符合的值" : "查詢後才有可篩選的值"}
              </p>
            )}
          </div>
        </>
      )}
    </div>,
    document.body,
  )
}

// 拖放區：放在區塊空白處時加到最後。
export function DropZone({
  zone,
  className,
  children,
  label,
}: {
  zone: Zone
  className?: string
  children: React.ReactNode
  label: string
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `zone:${zone}` })
  return (
    <section
      ref={setNodeRef}
      aria-label={label}
      data-pivot-zone={zone}
      className={`flex min-h-9 flex-wrap items-center gap-1 rounded border border-dashed p-1 ${isOver ? "border-sky-400 bg-sky-50 dark:bg-sky-950" : "border-transparent"} ${className ?? ""}`}
    >
      {children}
    </section>
  )
}

import { useQuery } from "@tanstack/react-query"
import { lazy, Suspense, useState } from "react"
import { ApiError, OpenAPI } from "@/client"
import { request } from "@/client/core/request"
import { PageHeader } from "@/components/Common/PageHeader"
import { PurchaseOrderDialog } from "@/components/PurchaseOrderDialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

const CalendarView = lazy(() => import("@/components/Common/CalendarView"))

type Arrival = {
  po: string
  line_no: number
  arrival: string
  item: string
  item_name: string | null
  slip_name: string | null
}

// 固定常用單別的顏色，切換月份或取消勾選時不重新配色。
const slipColors: Record<string, string> = {
  "3201": "#1d4ed8",
  "3202": "#0f766e",
  "3203": "#a34a08",
  "3221": "#7041b3",
}

function slipCode(row: Arrival) {
  return row.po.split("-", 1)[0]
}

function monthToDate() {
  const end = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Taipei",
  }).format(new Date())
  return { start: `${end.slice(0, 8)}01`, end }
}

function fullMonth(date: Date) {
  const year = date.getFullYear()
  const month = date.getMonth() + 1
  const prefix = `${year}-${String(month).padStart(2, "0")}`
  const lastDay = new Date(year, month, 0).getDate()
  return { start: `${prefix}-01`, end: `${prefix}-${lastDay}` }
}

export function PurchaseArrivalCalendar() {
  const [range, setRange] = useState(monthToDate)
  const [draft, setDraft] = useState(range)
  const [itemFilter, setItemFilter] = useState("")
  const [calendarVersion, setCalendarVersion] = useState(0)
  const [selected, setSelected] = useState<Arrival | null>(null)
  // null 表示全選，空集合表示全部取消。指定單別時跨月沿用勾選結果。
  const [checked, setChecked] = useState<Set<string> | null>(
    () => new Set(["3201"]),
  )
  const {
    data = [],
    isFetching,
    error,
    refetch,
  } = useQuery({
    queryKey: ["purchase.arrival-calendar", range],
    queryFn: async () =>
      request<Arrival[]>(OpenAPI, {
        method: "GET",
        url: "/api/v1/page/purchase_arrival-calendar/report",
        query: range,
      }),
    retry: false,
    staleTime: 0,
    refetchOnWindowFocus: false,
  })
  const prefixes = itemFilter
    .toUpperCase()
    .split(/[,，]/)
    .map((s) => s.trim())
    .filter(Boolean)
  const matching = prefixes.length
    ? data.filter((row) => {
        const item = row.item?.trim().toUpperCase()
        return prefixes.some((prefix) => item?.startsWith(prefix))
      })
    : data
  const slips = new Map<string, { name: string; count: number }>()
  for (const row of data) {
    const code = slipCode(row)
    const entry = slips.get(code)
    if (entry) entry.count++
    else slips.set(code, { name: row.slip_name?.trim() || "未建檔", count: 1 })
  }
  const codes = [...slips.keys()].sort()
  const visible =
    checked === null
      ? matching
      : matching.filter((row) => checked.has(slipCode(row)))
  const events = visible.map((row) => ({
    id: `${row.po}:${row.line_no}`,
    color: slipColors[slipCode(row)] ?? "#475569",
    extendedProps: { row },
    start: row.arrival,
    allDay: true,
    title: [row.po, row.line_no, row.item, row.item_name]
      .filter(Boolean)
      .join(" · "),
  }))
  return (
    <section className="flex min-w-0 flex-col gap-4">
      <PageHeader tabKey="purchase.arrival-calendar" title="採購預計到貨月曆" />
      <form
        className="flex flex-wrap items-center gap-3 text-sm"
        onSubmit={(e) => {
          e.preventDefault()
          if (draft.start === range.start && draft.end === range.end)
            void refetch()
          else {
            // 只有手動查詢才重新定位到起日，導覽時保留目前的月／週／日檢視。
            setCalendarVersion((value) => value + 1)
            setRange(draft)
          }
        }}
      >
        <label htmlFor="arrival-start" className="flex items-center gap-2">
          預計到貨日
          <Input
            id="arrival-start"
            className="w-40"
            type="date"
            required
            aria-label="預計到貨起日"
            value={draft.start}
            onChange={(e) => setDraft({ ...draft, start: e.target.value })}
          />
        </label>
        <label htmlFor="arrival-end" className="flex items-center gap-2">
          至
          <Input
            id="arrival-end"
            className="w-40"
            type="date"
            required
            min={draft.start}
            aria-label="預計到貨迄日"
            value={draft.end}
            onChange={(e) => setDraft({ ...draft, end: e.target.value })}
          />
        </label>
        <label htmlFor="arrival-item" className="flex flex-col gap-1">
          料號前綴
          <Input
            id="arrival-item"
            type="search"
            className="w-64"
            placeholder="多個料號前綴以逗號分隔"
            value={itemFilter}
            onChange={(e) => setItemFilter(e.target.value)}
          />
        </label>
        <Button disabled={isFetching} type="submit">
          查詢
        </Button>
        <span aria-live="polite" className="text-muted-foreground">
          {isFetching
            ? "查詢中…"
            : error
              ? null
              : `${range.start} ～ ${range.end} 共 ${data.length} 筆明細${visible.length === data.length ? "" : `，顯示 ${visible.length} 筆`}`}
        </span>
      </form>
      {codes.length > 0 && (
        <fieldset className="w-fit max-w-full rounded-lg border px-3 pb-3 pt-1 text-sm">
          <legend className="px-1 text-xs">採購單單別</legend>
          <div className="mb-2 flex items-center gap-3 text-xs">
            <span className="text-muted-foreground">
              可多選，勾選後立即篩選
            </span>
            <button
              type="button"
              className="cursor-pointer text-primary underline"
              onClick={() => setChecked(null)}
            >
              全選
            </button>
            <button
              type="button"
              className="cursor-pointer text-primary underline"
              onClick={() => setChecked(new Set())}
            >
              全部取消
            </button>
          </div>
          <div className="flex flex-col gap-1.5">
            {codes.map((code) => {
              const option = slips.get(code)
              return (
                <label
                  key={code}
                  className="flex cursor-pointer items-center gap-2"
                >
                  <input
                    type="checkbox"
                    className="size-4 shrink-0"
                    checked={checked === null || checked.has(code)}
                    onChange={(e) => {
                      const next = new Set(checked ?? codes)
                      if (e.target.checked) next.add(code)
                      else next.delete(code)
                      setChecked(
                        codes.every((id) => next.has(id)) ? null : next,
                      )
                    }}
                  />
                  <span
                    className="size-2.5 shrink-0 rounded-sm"
                    style={{ backgroundColor: slipColors[code] ?? "#475569" }}
                  />
                  <span>
                    {code} {option?.name}
                  </span>
                  <span className="ml-auto whitespace-nowrap pl-2 text-xs tabular-nums text-muted-foreground">
                    {option?.count} 筆
                  </span>
                </label>
              )
            })}
          </div>
        </fieldset>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {error instanceof ApiError &&
          error.body !== null &&
          typeof error.body === "object" &&
          "detail" in error.body &&
          typeof error.body.detail === "string"
            ? error.body.detail
            : "無法取得採購明細，請稍後重新查詢"}
        </p>
      )}
      <div className="min-w-0 isolate overflow-x-auto [&_.fc]:min-w-[950px] [&_.fc-event]:cursor-pointer [&_.fc-popover-body]:max-h-[45vh] [&_.fc-popover-body]:overflow-y-auto">
        <Suspense fallback={<p>載入日曆中…</p>}>
          <CalendarView
            key={calendarVersion}
            initialDate={range.start}
            datesSet={({ view }) => {
              // 月曆第一格可能是上月底，依導覽後的焦點日期判斷月份。
              const month = fullMonth(view.calendar.getDate())
              if (month.start.slice(0, 7) === range.start.slice(0, 7)) return
              setDraft(month)
              setRange(month)
            }}
            events={events}
            dayMaxEvents={2}
            height="auto"
            eventInteractive
            eventContent={({ event }) => {
              const row = event.extendedProps.row as Arrival
              return (
                <div className="min-w-0 px-1" title={event.title}>
                  <div className="truncate font-medium">
                    {row.po} · {row.line_no}
                  </div>
                  <div className="truncate rounded-sm bg-amber-100 px-1 font-mono font-semibold text-amber-950">
                    {row.item}
                  </div>
                  <div className="truncate text-white">{row.item_name}</div>
                </div>
              )
            }}
            eventClick={({ event }) =>
              setSelected(event.extendedProps.row as Arrival)
            }
          />
        </Suspense>
      </div>
      {selected && (
        <PurchaseOrderDialog
          po={selected.po}
          initialLine={selected.line_no}
          orders={[...new Set(visible.map((row) => row.po))]}
          onNavigate={(po) =>
            setSelected(visible.find((row) => row.po === po) ?? null)
          }
          onClose={() => setSelected(null)}
        />
      )}
    </section>
  )
}

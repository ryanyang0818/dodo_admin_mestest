import { useQueryClient } from "@tanstack/react-query"
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react"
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

function currentMonth() {
  const today = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Taipei",
  }).format(new Date())
  return fullMonth(new Date(`${today}T00:00:00`))
}

function fullMonth(date: Date) {
  const year = date.getFullYear()
  const month = date.getMonth() + 1
  const prefix = `${year}-${String(month).padStart(2, "0")}`
  const lastDay = new Date(year, month, 0).getDate()
  return { start: `${prefix}-01`, end: `${prefix}-${lastDay}` }
}

const quantityFilters = [
  ["delivery_zero", "交貨量 = 0"],
  ["received_zero", "入庫量 = 0"],
] as const

function defaults() {
  return {
    ...currentMonth(),
    item: "",
    exact: false,
    codes: ["3201"],
    received_zero: false,
    delivery_zero: false,
  }
}
type Filters = ReturnType<typeof defaults>

export function PurchaseArrivalCalendar({
  publicView = false,
}: {
  publicView?: boolean
} = {}) {
  const client = useQueryClient()
  const [initial] = useState(defaults)
  const [draft, setDraft] = useState(initial)
  const [result, setResult] = useState<{
    filters: Filters
    rows: Arrival[]
  } | null>(null)
  const [calendarVersion, setCalendarVersion] = useState(0)
  const [selected, setSelected] = useState<Arrival | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const focusMonth = useRef(initial.start.slice(0, 7))
  const latest = useRef(0)
  const [isFetching, setFetching] = useState(false)
  const [error, setError] = useState<unknown>(null)
  // 快速切月時，只有最後一次請求可以更新結果。
  const load = useCallback(
    async (filters: Filters, reposition = false) => {
      const id = ++latest.current
      const query = {
        start: filters.start,
        end: filters.end,
        received_zero: filters.received_zero,
        delivery_zero: filters.delivery_zero,
      }
      setFetching(true)
      setError(null)
      try {
        const rows = await client.fetchQuery({
          queryKey: ["purchase.arrival-calendar", publicView, query],
          queryFn: () =>
            request<Arrival[]>(OpenAPI, {
              method: "GET",
              url: publicView
                ? "/api/v1/public/purchase-arrivals"
                : "/api/v1/page/purchase_arrival-calendar/report",
              query,
            }),
          retry: false,
          staleTime: 0,
        })
        if (id !== latest.current) return
        setResult({ filters, rows })
        if (reposition) {
          focusMonth.current = filters.start.slice(0, 7)
          setCalendarVersion((v) => v + 1)
        }
      } catch (reason) {
        if (id === latest.current) setError(reason)
      } finally {
        if (id === latest.current) setFetching(false)
      }
    },
    [client, publicView],
  )
  useEffect(() => {
    void load(initial)
  }, [initial, load])
  const applied = result?.filters ?? initial
  const data = result?.rows ?? []
  const sameDates = draft.start === applied.start && draft.end === applied.end
  const quantitiesChanged = quantityFilters.some(
    ([key]) => draft[key] !== applied[key],
  )
  const dirty =
    quantitiesChanged ||
    !sameDates ||
    draft.item !== applied.item ||
    draft.exact !== applied.exact ||
    draft.codes.join() !== applied.codes.join()
  const values = applied.item
    .toUpperCase()
    .split(/[,，]/)
    .map((value) => value.trim())
    .filter(Boolean)
  const matching = values.length
    ? data.filter((row) => {
        const item = row.item?.trim().toUpperCase()
        return values.some((value) =>
          applied.exact ? item === value : item?.startsWith(value),
        )
      })
    : data
  const slips = new Map<string, string>()
  for (const row of data)
    slips.set(slipCode(row), row.slip_name?.trim() || "未建檔")
  const codes = [
    ...new Set([...slips.keys(), ...draft.codes, ...applied.codes, "3201"]),
  ].sort()
  const counts = new Map<string, number>()
  for (const row of matching) {
    const code = slipCode(row)
    counts.set(code, (counts.get(code) ?? 0) + 1)
  }
  const visible = applied.codes.length
    ? matching.filter((row) => applied.codes.includes(slipCode(row)))
    : matching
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
      {!publicView && (
        <PageHeader
          tabKey="purchase.arrival-calendar"
          title="採購預計到貨月曆"
        />
      )}
      <form
        className="flex flex-col gap-2 rounded-lg border p-3 text-sm"
        onSubmit={(e) => {
          e.preventDefault()
          if (isFetching) return
          if (result && sameDates && !quantitiesChanged && dirty && !error)
            setResult({ ...result, filters: draft })
          else
            void load(
              draft,
              !sameDates || focusMonth.current !== draft.start.slice(0, 7),
            )
        }}
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="arrival-start" className="flex items-center gap-2">
              預計到貨日
              <Input
                id="arrival-start"
                className="h-8 w-[150px] px-2"
                type="date"
                required
                aria-label="預計到貨起日"
                value={draft.start}
                onChange={(e) => setDraft({ ...draft, start: e.target.value })}
              />
            </label>
            <label htmlFor="arrival-end" className="flex items-center gap-2">
              ～
              <Input
                id="arrival-end"
                className="h-8 w-[150px] px-2"
                type="date"
                required
                min={draft.start}
                aria-label="預計到貨迄日"
                value={draft.end}
                onChange={(e) => setDraft({ ...draft, end: e.target.value })}
              />
            </label>
          </div>
          <div className="flex max-w-full flex-wrap items-center gap-2">
            <label htmlFor="arrival-item">料號</label>
            <div className="relative w-64 max-w-full">
              <Input
                ref={input}
                id="arrival-item"
                className="h-8 pr-8"
                placeholder={
                  draft.exact
                    ? "完整料號，多個以逗號分隔"
                    : "料號前綴，多個以逗號分隔"
                }
                value={draft.item}
                onChange={(e) => setDraft({ ...draft, item: e.target.value })}
              />
              {draft.item && (
                <button
                  type="button"
                  aria-label="清空料號"
                  className="absolute inset-y-0 right-0 w-8 cursor-pointer text-lg text-muted-foreground"
                  onClick={() => {
                    setDraft({ ...draft, item: "" })
                    input.current?.focus()
                  }}
                >
                  ×
                </button>
              )}
            </div>
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                className="size-4"
                checked={draft.exact}
                onChange={(e) =>
                  setDraft({ ...draft, exact: e.target.checked })
                }
              />
              精準搜尋
            </label>
          </div>
        </div>
        <div className="flex flex-wrap gap-4">
          <fieldset className="w-fit min-w-0 max-w-full rounded-lg border px-3 pb-3 pt-1">
            <legend className="px-1 text-xs">採購單單別</legend>
            <div className="mb-2 flex flex-wrap items-center gap-3 text-xs">
              <span className="text-muted-foreground">
                可多選，未勾選時不限單別
              </span>
              <button
                type="button"
                className="cursor-pointer text-primary underline"
                onClick={() => setDraft({ ...draft, codes })}
              >
                全選
              </button>
              <button
                type="button"
                className="cursor-pointer text-primary underline"
                onClick={() => setDraft({ ...draft, codes: [] })}
              >
                全部取消
              </button>
            </div>
            <div className="flex flex-col gap-1.5">
              {codes.map((code) => (
                <label
                  key={code}
                  className="flex cursor-pointer items-center gap-2"
                >
                  <input
                    type="checkbox"
                    className="size-4 shrink-0"
                    checked={draft.codes.includes(code)}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        codes: e.target.checked
                          ? [...draft.codes, code].sort()
                          : draft.codes.filter((value) => value !== code),
                      })
                    }
                  />
                  <span
                    className="size-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: slipColors[code] ?? "#475569" }}
                  />
                  <span>
                    {code} {slips.get(code)}
                  </span>
                  <span className="ml-auto whitespace-nowrap pl-2 text-xs tabular-nums text-muted-foreground">
                    {counts.get(code) ?? 0} 筆
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset className="min-w-0 rounded-lg border px-3 pb-3 pt-1">
            <legend className="px-1 text-xs">常見過濾用途</legend>
            <div className="flex flex-col gap-1.5">
              {quantityFilters.map(([key, label]) => (
                <label
                  key={key}
                  className="flex cursor-pointer items-center gap-2"
                >
                  <input
                    type="checkbox"
                    className="size-4 shrink-0"
                    checked={draft[key]}
                    onChange={(e) =>
                      setDraft({ ...draft, [key]: e.target.checked })
                    }
                  />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
        </div>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button className="h-8" disabled={isFetching} type="submit">
            {isFetching ? "查詢中…" : "查詢"}
          </Button>
          <Button
            className="h-8"
            variant="outline"
            type="button"
            title="恢復預設日期、單別及常見過濾用途，清空料號"
            onClick={() => setDraft(defaults())}
          >
            清除條件
          </Button>
          {dirty && (
            <span className="text-xs text-muted-foreground">條件已變更</span>
          )}
        </div>
        {result && (
          <div
            role="status"
            className="flex flex-wrap items-center gap-x-4 border-t pt-2 text-xs text-muted-foreground"
          >
            <span>
              查詢期間 {applied.start.replaceAll("-", "/")} ～{" "}
              {applied.end.replaceAll("-", "/")}
            </span>
            <span>單別 {applied.codes.join("、") || "不限"}</span>
            {quantityFilters.map(
              ([key, label]) => applied[key] && <span key={key}>{label}</span>,
            )}
            {values.length > 0 && (
              <span className="break-all">
                {applied.exact ? "完整料號" : "料號前綴"} {values.join("、")}
              </span>
            )}
            <span className="ml-auto">
              共 {data.length} 筆　顯示{" "}
              <strong className="text-foreground">{visible.length}</strong> 筆
            </span>
          </div>
        )}
      </form>
      {error != null && (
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
      <div
        className={`min-w-0 isolate overflow-x-auto [&_.fc]:min-w-[950px] ${publicView ? "" : "[&_.fc-event]:cursor-pointer"} [&_.fc-popover-body]:max-h-[45vh] [&_.fc-popover-body]:overflow-y-auto`}
      >
        <Suspense fallback={<p>載入日曆中…</p>}>
          <CalendarView
            key={calendarVersion}
            initialDate={applied.start}
            datesSet={({ view }) => {
              // 月曆第一格可能是上月底，依導覽後的焦點日期判斷月份。
              const month = fullMonth(view.calendar.getDate())
              if (month.start.slice(0, 7) === focusMonth.current) return
              focusMonth.current = month.start.slice(0, 7)
              setDraft((current) => ({ ...current, ...month }))
              void load({ ...applied, ...month })
            }}
            events={events}
            dayMaxEvents={2}
            height="auto"
            eventInteractive={!publicView}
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
            eventClick={
              publicView
                ? undefined
                : ({ event }) => setSelected(event.extendedProps.row as Arrival)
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

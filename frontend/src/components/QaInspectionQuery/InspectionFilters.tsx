import { useQuery } from "@tanstack/react-query"
import { ChevronDown } from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"
import {
  PageQaInspectionQueryService as Api,
  type PageQaInspectionQueryReadQaInspectionsData,
  type QaInspector,
} from "@/client"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { dodoReportConfig as config } from "./dodo-report.config"

// 依帳號或姓名即時縮小清單，支援鍵盤選取。
function InspectorSelect({
  forms,
  value,
  onChange,
  loading,
  error,
}: {
  forms: QaInspector[]
  value: string
  onChange: (sid: string) => void
  loading: boolean
  error: boolean
}) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState("")
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const selected = forms.find((form) => form.account === value)
  const filtered = useMemo(
    () =>
      forms.filter((form) =>
        `${form.account} ${form.name ?? ""}`
          .toLocaleLowerCase()
          .includes(search.trim().toLocaleLowerCase()),
      ),
    [forms, search],
  )

  // 選取後保留名稱並關閉清單。
  function selectForm(form: QaInspector) {
    onChange(form.account)
    setOpen(false)
    setSearch("")
    input.current?.focus()
  }

  // 鍵盤移動時讓目前選項保持在捲動區內。
  useEffect(() => {
    if (open)
      document
        .getElementById(`qa-person-option-${active}`)
        ?.scrollIntoView({ block: "nearest" })
  }, [active, open])

  return (
    <fieldset
      className="relative min-w-0 flex-1"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setOpen(false)
          setSearch("")
        }
      }}
    >
      <div className="relative">
        <Input
          id="qa-inspector"
          ref={input}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls="qa-inspector-options"
          aria-activedescendant={
            open && filtered[active] ? `qa-person-option-${active}` : undefined
          }
          placeholder={loading ? "載入人員中…" : "輸入工號或姓名搜尋"}
          disabled={loading || error}
          className="h-8 pr-16"
          value={
            open
              ? search
              : selected
                ? `${selected.account}｜${selected.name ?? ""}`
                : ""
          }
          onFocus={() => {
            setOpen(true)
            setActive(0)
          }}
          onChange={(event) => {
            setSearch(event.target.value)
            setOpen(true)
            setActive(0)
            onChange("")
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault()
              setOpen(true)
              setActive((index) =>
                Math.max(
                  0,
                  Math.min(
                    filtered.length - 1,
                    index + (event.key === "ArrowDown" ? 1 : -1),
                  ),
                ),
              )
            } else if (event.key === "Enter" && open) {
              event.preventDefault()
              if (filtered[active]) selectForm(filtered[active])
            } else if (event.key === "Escape") {
              event.preventDefault()
              setOpen(false)
              setSearch("")
            }
          }}
        />
        {value && (
          <button
            type="button"
            className="absolute right-9 top-1"
            aria-label="清除檢驗人員"
            onClick={() => {
              onChange("")
              setSearch("")
              setOpen(false)
            }}
          >
            ×
          </button>
        )}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="absolute right-0 top-0 h-8 w-8"
          aria-label="展開檢驗人員"
          disabled={loading || error}
          onClick={() => {
            input.current?.focus()
            setOpen(true)
            setSearch("")
            setActive(0)
          }}
        >
          <ChevronDown className="size-4" />
        </Button>
      </div>
      {open && (
        <div className="absolute z-30 mt-1 w-full rounded-md border bg-popover text-popover-foreground shadow-md">
          <div
            className="px-3 py-2 text-xs text-muted-foreground"
            role="status"
          >
            符合 {filtered.length} 筆／全部 {forms.length} 筆
          </div>
          <div
            id="qa-inspector-options"
            role="listbox"
            aria-label="全部檢驗人員"
            className="max-h-64 overflow-y-auto"
          >
            {filtered.map((form, index) => (
              <div
                key={form.account}
                id={`qa-person-option-${index}`}
                role="option"
                tabIndex={-1}
                onKeyDown={(e) => {
                  if (e.key === "Enter") selectForm(form)
                }}
                aria-selected={form.account === value}
                className={`cursor-pointer px-3 py-2 text-sm ${active === index ? "bg-accent text-accent-foreground" : ""}`}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActive(index)}
                onClick={() => selectForm(form)}
              >
                <span className="font-medium">{form.account}</span>｜
                {form.name ?? ""}
              </div>
            ))}
            {!filtered.length && (
              <p className="p-3 text-sm text-muted-foreground">
                找不到符合的檢驗人員
              </p>
            )}
          </div>
        </div>
      )}
    </fieldset>
  )
}

const results = [
  ["T", "合格"],
  ["F", "不合格"],
  ["pending", "待判定"],
  ["R", "判定退回"],
] as const
export type Filters = PageQaInspectionQueryReadQaInspectionsData & {
  statuses: (typeof results)[number][0][]
}

// 進入及重設時重新取得台灣今天，僅預填起單日期。
export function initialFilters(): Filters {
  const today = new Date().toLocaleDateString("sv-SE", {
    timeZone: "Asia/Taipei",
  })
  return {
    createdFrom: today,
    createdTo: today,
    statuses: results.map(([key]) => key),
  }
}

// 三組日期獨立輸入，空白端不傳到 API。
export function InspectionFilters({
  filters,
  setFilters,
}: {
  filters: Filters
  setFilters: (next: Filters) => void
}) {
  const people = useQuery({
    queryKey: [config.reportKey, "inspectors"],
    queryFn: () => Api.readInspectors(),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  })
  return (
    <div className="grid gap-x-6 gap-y-3 xl:grid-cols-2">
      {(
        [
          ["partno", "partExact", "料號", "INS57,HBS52"],
          ["lot", "lotExact", "批號", "26L049,26L047"],
        ] as const
      ).map(([key, exact, label, example]) => (
        <div key={key} className="flex items-center gap-3">
          <label
            htmlFor={`qa-${key}`}
            className="flex min-w-0 flex-1 items-center gap-3"
          >
            <span className="w-24 shrink-0 text-right">{label}</span>
            <Input
              className="h-8 min-w-0"
              id={`qa-${key}`}
              maxLength={1000}
              placeholder={`例如：${example}（逗號分隔）`}
              value={filters[key] ?? ""}
              onChange={(e) =>
                setFilters({ ...filters, [key]: e.target.value })
              }
            />
          </label>
          <label className="flex shrink-0 items-center gap-1.5">
            <input
              type="checkbox"
              aria-label={`${label}精準搜尋`}
              checked={filters[exact] ?? false}
              onChange={(e) =>
                setFilters({ ...filters, [exact]: e.target.checked })
              }
            />
            精準搜尋
          </label>
        </div>
      ))}
      {(
        [
          ["wo", "工單", "輸入部分工單編號，例如 5101-M261201"],
          [
            "inspectionCode",
            "檢驗單代號",
            "輸入部分檢驗單號或表單代碼，例如 INSP2612 或 HBS52",
          ],
        ] as const
      ).map(([key, label, placeholder]) => (
        <label
          key={key}
          htmlFor={`qa-${key}`}
          className="flex min-w-0 items-center gap-3"
        >
          <span className="w-24 shrink-0 text-right">{label}</span>
          <Input
            id={`qa-${key}`}
            className="h-8 min-w-0"
            maxLength={255}
            placeholder={placeholder}
            value={filters[key] ?? ""}
            onChange={(e) => setFilters({ ...filters, [key]: e.target.value })}
          />
        </label>
      ))}
      <fieldset className="flex flex-wrap items-center gap-3">
        <legend className="sr-only">判定結果</legend>
        <span className="w-24 text-right" aria-hidden="true">
          判定結果
        </span>
        {results.map(([key, label]) => (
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
      <div className="flex items-center gap-3">
        <label htmlFor="qa-inspector" className="w-24 shrink-0 text-right">
          檢驗人員
        </label>
        <InspectorSelect
          forms={people.data ?? []}
          value={filters.inspector ?? ""}
          loading={people.isPending}
          error={people.isError}
          onChange={(inspector) => setFilters({ ...filters, inspector })}
        />
        {people.isError && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => people.refetch()}
          >
            重新載入人員
          </Button>
        )}
      </div>
      {(
        [
          ["createdFrom", "createdTo", "起單（巡檢）"],
          ["reviewedFrom", "reviewedTo", "審核時間"],
          ["judgedFrom", "judgedTo", "判定時間"],
        ] as const
      ).map(([start, end, label]) => (
        <div key={start} className="flex items-center gap-3">
          <span className="w-24 shrink-0 text-right">{label}</span>
          <div className="grid min-w-0 flex-1 items-center gap-2 sm:grid-cols-[1fr_auto_1fr]">
            <Input
              type="date"
              aria-label={`${label}起`}
              className="min-w-0 h-8 px-1 text-xs md:text-xs"
              value={filters[start] ?? ""}
              onChange={(e) =>
                setFilters({ ...filters, [start]: e.target.value || undefined })
              }
            />
            <span className="hidden sm:inline">～</span>
            <Input
              type="date"
              aria-label={`${label}迄`}
              className="min-w-0 h-8 px-1 text-xs md:text-xs"
              value={filters[end] ?? ""}
              onChange={(e) =>
                setFilters({ ...filters, [end]: e.target.value || undefined })
              }
            />
          </div>
        </div>
      ))}
    </div>
  )
}

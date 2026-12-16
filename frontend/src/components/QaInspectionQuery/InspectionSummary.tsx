import { type ReactNode, useMemo } from "react"
import type { QaMeasurement, QaSheetDetail } from "@/client"
import { dateText } from "./format"
import "./inspection-summary.css"

// 布林值只用圖示顯示，不產生可操作的表單控制項。
export function MeasurementValue({ item }: { item: QaMeasurement }) {
  const value = item.qc_data
  if (item.datatype !== "B" || (value !== "T" && value !== "F"))
    return <>{value}</>
  const yes = value === "T"
  return (
    <span
      role="img"
      aria-label={value}
      title={value}
      className={`inline-flex h-4 w-8 items-center rounded-full p-0.5 align-middle ${yes ? "justify-end bg-emerald-500" : "justify-start bg-red-400"}`}
    >
      <span className="size-3 rounded-full bg-white shadow-sm" />
    </span>
  )
}

type Sheet = QaSheetDetail
type Column = {
  label: string
  width: number
  render: (sheet: Sheet) => ReactNode
}
const fields: Column[] = [
  { label: "判定說明", width: 136, render: (s) => s.inv_desc },
  { label: "判定結果", width: 94, render: (s) => s.verdict },
  { label: "判定人員", width: 106, render: (s) => s.judge },
  { label: "判定時間", width: 108, render: (s) => dateText(s.judged) },
  { label: "審核人員", width: 106, render: (s) => s.reviewer },
  { label: "審核時間", width: 108, render: (s) => dateText(s.reviewed) },
  { label: "審核說明", width: 140, render: (s) => s.review_desc },
  { label: "檢驗人員", width: 106, render: (s) => s.inspector },
  {
    label: "檢驗日期",
    width: 106,
    render: (s) => dateText(s.inspection_date).slice(0, 10),
  },
  {
    label: "檢驗時間",
    width: 92,
    render: (s) => dateText(s.inspection_date).slice(11),
  },
  { label: "檢驗說明", width: 144, render: (s) => s.description },
]

// 合併不同單據的項目，避免同名不同代碼或不同型別互相覆蓋。
function pivot(sheets: Sheet[]) {
  const columns = new Map<string, QaMeasurement>()
  const rows = sheets.map((sheet) => {
    const cells = new Map<string, QaMeasurement[]>()
    for (const item of sheet.measurements) {
      const key = JSON.stringify([item.item_no, item.item_name, item.datatype])
      if (!columns.has(key)) columns.set(key, item)
      const values = cells.get(key) ?? []
      values.push(item)
      cells.set(key, values)
    }
    return { sheet, cells }
  })
  return {
    rows,
    columns: [...columns].sort(
      ([, a], [, b]) => (a.item_seq ?? Infinity) - (b.item_seq ?? Infinity),
    ),
  }
}

// 表格常駐，切換模式只隱藏，保留水平與垂直捲動位置。
export function InspectionSummary({
  sheets,
  openSheet,
  visible,
  selected,
}: {
  sheets: Sheet[]
  openSheet: (index: number) => void
  visible: boolean
  selected: number
}) {
  const { rows, columns } = useMemo(() => pivot(sheets), [sheets])
  const width =
    fields.reduce((total, c) => total + c.width, 0) + columns.length * 124
  return (
    <div
      className="qa-inspection-scroll min-h-0 flex-1 overflow-auto rounded-md border"
      hidden={!visible}
    >
      <table
        aria-label="檢驗單總表"
        className="table-fixed border-separate border-spacing-0 text-left text-xs"
        style={{ width }}
      >
        <colgroup>
          {fields.map((c) => (
            <col key={c.label} style={{ width: c.width }} />
          ))}
          {columns.map(([key]) => (
            <col key={key} style={{ width: 124 }} />
          ))}
        </colgroup>
        <thead>
          <tr>
            {fields.map((c) => (
              <th key={c.label} scope="col">
                {c.label}
              </th>
            ))}
            {columns.map(([key, m]) => (
              <th scope="col" key={key} title={m.item_no ?? ""}>
                {m.item_name || m.item_no || "未命名項目"}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ sheet, cells }, index) => (
            <tr
              key={sheet.qc_no}
              title={sheet.qc_no}
              data-selected={selected === index}
              onClick={() => openSheet(index)}
            >
              {fields.map((c, i) => (
                <td key={c.label}>
                  {i === 1 ? (
                    <button
                      type="button"
                      className="cursor-pointer text-sky-700 underline underline-offset-2 dark:text-sky-300"
                      aria-label={`查看 ${sheet.qc_no} 單筆明細`}
                    >
                      {sheet.verdict}
                    </button>
                  ) : (
                    c.render(sheet)
                  )}
                </td>
              ))}
              {columns.map(([key]) => {
                const values = cells.get(key)
                return (
                  <td key={key} className="text-center">
                    {values?.map((item, i) => (
                      <div key={i}>
                        {values.length > 1 && (
                          <span className="mr-1 text-muted-foreground">
                            #{item.qc_seq ?? i + 1}
                          </span>
                        )}
                        <MeasurementValue item={item} />
                      </div>
                    ))}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

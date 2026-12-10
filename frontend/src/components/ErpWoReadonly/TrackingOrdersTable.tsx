import { Copy } from "lucide-react"
import { useState } from "react"
import type { ErpWoRow } from "@/client"
import { copyTextToClipboard } from "@/hooks/useCopyToClipboard"
import useCustomToast from "@/hooks/useCustomToast"
import { dodoReportConfig as config } from "./dodo-report.config"
import { ErpWoDetailDialog } from "./ErpWoDetailDialog"
import { woText } from "./format"
import "@/components/ErpItemReadonly/ErpItemReadonly.css"

// 清單明細固定顯示的欄位；標題、寬度與格式沿用工單查詢設定
const columns = [
  "wo",
  "plan_start_date",
  "part_no",
  "name",
  "specification",
  "status",
  "wo_type",
  "mes_flow_type",
  "line_no",
] as const

const tableWidth =
  36 + columns.reduce((sum, key) => sum + config.fields[key].width, 0)

export function TrackingOrdersTable({
  rows,
  checked,
  disabled,
  onCheck,
}: {
  rows: ErpWoRow[]
  checked: Set<string>
  disabled: boolean
  onCheck: (orders: string[], value: boolean) => void
}) {
  const toast = useCustomToast()
  const [selected, setSelected] = useState<string | null>(null)
  const [detailWo, setDetailWo] = useState<string | null>(null)
  const wos = rows.map((row) => row.wo)
  const checkedCount = wos.filter((wo) => checked.has(wo)).length

  return (
    <div className="min-h-0 flex-1 overflow-auto border border-[#8b8b8b] bg-white">
      <table
        aria-label="追蹤清單工單"
        className="border-collapse select-none text-[12px] leading-[16px] text-[#1f2937]"
        style={{ width: tableWidth, tableLayout: "fixed" }}
      >
        <thead className="sticky top-0 z-10 bg-[#eeeeee]">
          <tr>
            <th style={{ width: 36 }} className="border-b border-r text-center">
              <input
                type="checkbox"
                aria-label="全選當頁清單工單"
                disabled={disabled}
                checked={wos.length > 0 && checkedCount === wos.length}
                ref={(node) => {
                  if (node)
                    node.indeterminate =
                      checkedCount > 0 && checkedCount < wos.length
                }}
                onChange={(event) => onCheck(wos, event.target.checked)}
              />
            </th>
            {columns.map((key) => (
              <th
                key={key}
                className="h-[22px] overflow-hidden whitespace-nowrap border-b border-r border-[#8b8b8b] px-1 py-0.5 text-left font-normal"
                style={{ width: config.fields[key].width }}
              >
                {config.fields[key].label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.wo}
              tabIndex={0}
              className={`erp-item-row ${selected === row.wo ? "is-selected" : ""}`}
              onClick={() => setSelected(row.wo)}
              onFocus={() => setSelected(row.wo)}
            >
              <td className="border-r text-center">
                <input
                  type="checkbox"
                  aria-label={`勾選清單工單 ${row.wo}`}
                  disabled={disabled}
                  checked={checked.has(row.wo)}
                  onClick={(event) => event.stopPropagation()}
                  onChange={(event) => onCheck([row.wo], event.target.checked)}
                />
              </td>
              {columns.map((key) => {
                const value = woText(key, row[key])
                return (
                  <td
                    key={key}
                    title={value}
                    className="h-[17px] overflow-hidden text-ellipsis whitespace-nowrap border-r border-[#b8b8b8] px-1 py-0"
                  >
                    {key === "wo" ? (
                      <span className="flex min-w-0 items-center gap-1">
                        <button
                          type="button"
                          className="max-w-full cursor-pointer overflow-hidden text-left text-ellipsis whitespace-nowrap underline decoration-dotted underline-offset-2"
                          title={`${value}（雙擊查看明細）`}
                          onDoubleClick={() => setDetailWo(row.wo)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter") {
                              event.preventDefault()
                              setDetailWo(row.wo)
                            }
                          }}
                        >
                          {value}
                        </button>
                        <button
                          type="button"
                          className="inline-flex size-4 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
                          title={`複製工單 ${value}`}
                          aria-label={`複製工單 ${value}`}
                          onDoubleClick={(event) => event.stopPropagation()}
                          onClick={async (event) => {
                            event.stopPropagation()
                            try {
                              await copyTextToClipboard(row.wo)
                              toast.showSuccessToast(`已複製工單：${row.wo}`)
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
                    ) : (
                      value
                    )}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <p className="p-2 text-sm">清單內沒有工單</p>}
      {detailWo && (
        <ErpWoDetailDialog
          wo={detailWo}
          wos={wos}
          onNavigate={(wo) => {
            setDetailWo(wo)
            setSelected(wo)
          }}
          onClose={() => setDetailWo(null)}
        />
      )}
    </div>
  )
}

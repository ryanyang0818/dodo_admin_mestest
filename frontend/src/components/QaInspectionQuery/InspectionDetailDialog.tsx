import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import {
  PageQaInspectionQueryService as Api,
  ApiError,
  type QaInspectionRow,
  type QaSheetDetail,
} from "@/client"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { dodoReportConfig as config } from "./dodo-report.config"
import { dateText } from "./format"

import { InspectionSummary, MeasurementValue } from "./InspectionSummary"

// 以列表的已篩選單據索引分批載入，避免逐張往返與過長的 GET 網址。
async function loadSheets(row: QaInspectionRow) {
  const sheets: QaSheetDetail[] = []
  for (let start = 0; start < row.sheets.length; start += 25) {
    const linkIds = row.sheets.slice(start, start + 25).map((s) => s.link_id)
    sheets.push(...(await Api.readSheetDetails({ linkIds })))
  }
  return sheets
}

// 共用表頭顯示相異值，避免用第一張單代表所有單據。
function distinct(
  sheets: QaSheetDetail[],
  get: (sheet: QaSheetDetail) => string | null,
) {
  return [...new Set(sheets.map(get).filter(Boolean))].join("、")
}

// 預設開啟總表，單筆模式沿用同一份查詢結果。
export function InspectionDetailDialog({
  row,
  onClose,
}: {
  row: QaInspectionRow
  onClose: () => void
}) {
  const [index, setIndex] = useState(0)
  const [single, setSingle] = useState(false)
  const detail = useQuery({
    queryKey: [config.reportKey, "details", row.sheets],
    queryFn: () => loadSheets(row),
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    gcTime: 0,
  })
  const sheets = detail.data ?? []
  const data = sheets[index]
  const error = detail.error instanceof ApiError ? detail.error.body : null
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent className="flex h-[90vh] w-[96vw] max-w-[96vw] flex-col gap-3 overflow-hidden p-4 sm:max-w-[96vw]">
        <DialogHeader className="flex-row flex-wrap items-center justify-between gap-2 border-b pb-2 pr-8">
          <DialogTitle className="text-base">檢驗單明細</DialogTitle>
          <DialogDescription className="sr-only">
            {row.insp_name}，批號 {row.lot}
          </DialogDescription>
          <div className="flex gap-1 rounded-md bg-muted p-1">
            {[false, true].map((mode) => (
              <Button
                key={String(mode)}
                size="sm"
                variant={single === mode ? "default" : "ghost"}
                aria-pressed={single === mode}
                onClick={() => setSingle(mode)}
              >
                {mode ? "單筆模式" : "總表模式"}
              </Button>
            ))}
          </div>
        </DialogHeader>
        {detail.isPending ? (
          <p role="status">載入中…</p>
        ) : detail.isError || !data ? (
          <div role="alert">
            {error &&
            typeof error === "object" &&
            "detail" in error &&
            typeof error.detail === "string"
              ? error.detail
              : "明細載入失敗"}
            <Button
              size="sm"
              variant="outline"
              onClick={() => detail.refetch()}
            >
              重新載入
            </Button>
          </div>
        ) : (
          <>
            <dl className="grid max-h-[26vh] shrink-0 grid-cols-1 gap-x-5 gap-y-1.5 overflow-auto text-sm sm:grid-cols-2 xl:grid-cols-4">
              {[
                ["表單代碼", row.insp_no],
                ["表單名稱", row.insp_name],
                ["工單編號", row.wo],
                ["批號", row.lot],
                [
                  "流程",
                  distinct(sheets, (s) =>
                    s.route_version
                      ? [s.route, "Ver.", s.route_version].join(" ")
                      : s.route,
                  ),
                ],
                ["料號", row.partno],
                [
                  "數量",
                  distinct(
                    sheets,
                    (s) =>
                      s.quantity
                        ?.replace(/(\.\d*?)0+$/, "$1")
                        .replace(/\.$/, "") ?? null,
                  ),
                ],
                ["檢驗張數", String(sheets.length)],
              ].map(([label, value]) => (
                <div
                  key={label}
                  className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-2"
                >
                  <dt className="text-right text-muted-foreground">{label}</dt>
                  <dd className="break-words rounded border bg-muted/40 px-2 py-1">
                    {value || "—"}
                  </dd>
                </div>
              ))}
            </dl>
            <InspectionSummary
              sheets={sheets}
              visible={!single}
              selected={index}
              openSheet={(i) => {
                setIndex(i)
                setSingle(true)
              }}
            />
            {single && (
              <>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <label>
                    檢驗單號{" "}
                    <select
                      className="h-8 rounded border bg-background px-2"
                      value={index}
                      onChange={(e) => setIndex(Number(e.target.value))}
                    >
                      {sheets.map((s, i) => (
                        <option key={s.qc_no} value={i}>
                          {s.qc_no}
                        </option>
                      ))}
                    </select>
                  </label>
                  <span className="text-xs text-muted-foreground">
                    第 {index + 1}／{row.sheet_count} 張
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={index === 0}
                    onClick={() => setIndex(index - 1)}
                  >
                    上一張
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={index === row.sheet_count - 1}
                    onClick={() => setIndex(index + 1)}
                  >
                    下一張
                  </Button>
                </div>

                <div
                  key={data.qc_no}
                  className="min-h-0 flex-1 overflow-auto text-sm"
                >
                  <div className="grid items-start gap-3 md:grid-cols-3">
                    {[
                      {
                        title: "檢驗與起單",
                        fields: [
                          ["檢驗人員", data.inspector],
                          ["起單時間", dateText(data.created)],
                          ["檢驗說明", data.description],
                          ["工單編號", data.wo],
                          ["關聯批號", data.lots.join("、")],
                        ],
                      },
                      {
                        title: "審核",
                        fields: [
                          ["審核人員", data.reviewer],
                          ["審核時間", dateText(data.reviewed)],
                          ["審核說明", data.review_desc],
                        ],
                      },
                      {
                        title: "判定",
                        fields: [
                          ["判定人員", data.judge],
                          ["判定時間", dateText(data.judged)],
                          ["判定說明", data.inv_desc],
                          ["判定結果", data.verdict],
                        ],
                      },
                    ].map(({ title, fields }) => (
                      <dl
                        key={title}
                        aria-label={title}
                        className="grid min-w-0 gap-2"
                      >
                        {fields.map(([label, value]) => (
                          <div
                            key={label}
                            className="grid grid-cols-[5rem_minmax(0,1fr)] items-start gap-2"
                          >
                            <dt className="py-1.5 text-right text-muted-foreground">
                              {label}
                            </dt>
                            <dd className="min-h-8 whitespace-pre-wrap break-words rounded border bg-muted/40 px-2 py-1.5">
                              {value || "—"}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    ))}
                  </div>
                  <h3 className="mt-4 mb-2 font-medium">
                    量測項目（{data.measurements.length} 筆）
                  </h3>
                  {data.lots.length > 1 && (
                    <p className="mb-2 text-xs text-muted-foreground">
                      本單含多個批號，以下量測資料屬整張檢驗單。
                    </p>
                  )}
                  <table className="w-full table-fixed border-collapse text-xs">
                    <thead className="sticky top-0 bg-muted text-muted-foreground">
                      <tr>
                        {["項目編號", "量測項目", "序號", "量測值"].map(
                          (label) => (
                            <th className="px-3 py-2 text-left" key={label}>
                              {label}
                            </th>
                          ),
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {data.measurements.map((m, i) => (
                        <tr
                          key={`${data.qc_no}-${i}`}
                          className="border-b hover:bg-muted/30"
                        >
                          {[
                            m.item_no,
                            m.item_name,
                            m.qc_seq,
                            <MeasurementValue key="value" item={m} />,
                          ].map((v, n) => (
                            <td
                              className="whitespace-pre-wrap break-words px-3 py-1.5"
                              key={n}
                            >
                              {v ?? "—"}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {!data.measurements.length && (
                    <p className="p-6 text-center text-muted-foreground">
                      此單無量測項目
                    </p>
                  )}
                </div>
              </>
            )}
          </>
        )}
        <div className="flex items-center justify-between gap-2 border-t pt-2 text-xs text-muted-foreground">
          <span>
            {!single && data && "點選任一列查看單筆明細。"}
            {!single &&
              sheets.some((s) => s.lots.length > 1) &&
              " 多批號單據的量測值屬整張檢驗單。"}
          </span>
          <Button variant="outline" size="sm" onClick={onClose}>
            關閉
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

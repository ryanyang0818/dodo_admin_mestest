import { useQuery } from "@tanstack/react-query"
import { Download } from "lucide-react"
import { useState } from "react"
import {
  PageQaEdcParameterService as Api,
  ApiError,
  type QaEdcParameterListRow,
  type QaEdcParameterReference,
} from "@/client"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import useCustomToast from "@/hooks/useCustomToast"
import { dodoReportConfig as config } from "./dodo-report.config"
import { referenceHeaders as headers, referenceValues } from "./format"

const PAGE_SIZE = 20
// 一列引用：版本保存的型態與規格若與主檔顯示文字不同，加底色與記號。
function ReferenceRow({
  reference,
  master,
}: {
  reference: QaEdcParameterReference
  master: QaEdcParameterListRow
}) {
  const { plain, compared } = referenceValues(reference, master)
  return (
    <tr className="border-b last:border-0">
      {plain.map((value, index) => (
        <td key={headers[index]} className="px-2 py-1">
          {value}
        </td>
      ))}
      {compared.map(({ key, value, masterValue, differs }) => {
        const hint = `與主檔不同，主檔值：${masterValue || "空白"}`
        return (
          <td
            key={key}
            data-differs={differs || undefined}
            title={differs ? hint : undefined}
            className={
              differs
                ? "bg-amber-100 px-2 py-1 dark:bg-amber-900/40"
                : "px-2 py-1"
            }
          >
            {value}
            {differs && (
              <>
                <span aria-hidden="true" className="ml-1">
                  ≠
                </span>
                <span className="sr-only">（{hint}）</span>
              </>
            )}
          </td>
        )
      })}
    </tr>
  )
}

// 引用此參數的群組版本；視窗開啟即查詢，篩選與分頁在前端處理。
function ParameterReferences({ master }: { master: QaEdcParameterListRow }) {
  const [includeHistory, setIncludeHistory] = useState(false)
  const [keyword, setKeyword] = useState("")
  const [pageIndex, setPageIndex] = useState(0)
  const [exporting, setExporting] = useState(false)
  const toast = useCustomToast()
  const references = useQuery({
    queryKey: [
      config.reportKey,
      "references",
      master.edc_para_sid,
      includeHistory,
    ],
    queryFn: () =>
      Api.readQaEdcParameterReferences({
        parameterId: master.edc_para_sid,
        includeHistory,
      }),
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    gcTime: 0,
  })

  const rows = references.data?.data ?? []
  const search = keyword.trim().toLowerCase()
  const filtered = search
    ? rows.filter((row) =>
        `${row.edc_no}\n${row.edc_name}`.toLowerCase().includes(search),
      )
    : rows
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const visible = filtered.slice(
    pageIndex * PAGE_SIZE,
    (pageIndex + 1) * PAGE_SIZE,
  )
  const errorDetail =
    references.error instanceof ApiError && references.error.status === 422
      ? "引用結果超過 10000 筆，無法完整顯示。"
      : "引用查詢失敗，請重試。"

  const canExport =
    references.isSuccess && !references.isFetching && filtered.length > 0

  // 匯出目前版本範圍與篩選後的全部引用，不限於當頁。
  async function exportExcel() {
    setExporting(true)
    try {
      const { downloadReferenceExcel } = await import("./exportExcel")
      await downloadReferenceExcel(master, filtered)
      toast.showSuccessToast("Excel 已匯出")
    } catch {
      toast.showErrorToast("Excel 匯出失敗，請重試。")
    } finally {
      setExporting(false)
    }
  }

  return (
    <section
      aria-label="引用此參數的群組與版本"
      className="min-w-0 space-y-2 text-xs"
    >
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-1.5">
          <input
            type="checkbox"
            checked={includeHistory}
            onChange={(event) => {
              setIncludeHistory(event.target.checked)
              setPageIndex(0)
            }}
          />
          含非預設版本
        </label>
        <Input
          aria-label="篩選群組編號或名稱"
          placeholder="篩選群組編號或名稱"
          value={keyword}
          onChange={(event) => {
            setKeyword(event.target.value)
            setPageIndex(0)
          }}
          className="h-8 w-52 text-xs"
        />
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="ml-auto"
          disabled={!canExport || exporting}
          onClick={exportExcel}
        >
          <Download className="size-4" />
          {exporting ? "匯出中…" : "匯出 Excel"}
        </Button>
      </div>
      {references.isFetching ? (
        <p role="status" className="py-4 text-center">
          查詢中…
        </p>
      ) : references.isError ? (
        <div className="flex items-center gap-3">
          <p role="alert">{errorDetail}</p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => references.refetch()}
          >
            重新查詢
          </Button>
        </div>
      ) : !filtered.length ? (
        <p className="py-4 text-center text-muted-foreground">
          {rows.length
            ? "沒有符合篩選的群組"
            : includeHistory
              ? "沒有群組引用此參數"
              : "沒有群組的預設版本引用此參數"}
        </p>
      ) : (
        <>
          <div className="max-h-72 overflow-auto rounded border">
            <table className="w-full whitespace-nowrap">
              <thead className="sticky top-0 bg-muted text-muted-foreground">
                <tr>
                  {headers.map((label) => (
                    <th
                      key={label}
                      scope="col"
                      className="px-2 py-1.5 text-left font-medium"
                    >
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visible.map((reference) => (
                  <ReferenceRow
                    key={reference.edc_ver_para_sid}
                    reference={reference}
                    master={master}
                  />
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-3">
            <span className="mr-auto text-muted-foreground">
              ≠ 表示與工程參數主檔不同
            </span>
            <span role="status">
              共 {filtered.length} 筆，第 {pageIndex + 1} / {pageCount} 頁
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={pageIndex === 0}
              onClick={() => setPageIndex(pageIndex - 1)}
            >
              上一頁
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={pageIndex >= pageCount - 1}
              onClick={() => setPageIndex(pageIndex + 1)}
            >
              下一頁
            </Button>
          </div>
        </>
      )}
    </section>
  )
}

// 由清單的參照群組數開啟，只呈現引用清單。
export function ParameterReferencesDialog({
  row,
  onClose,
}: {
  row: QaEdcParameterListRow | null
  onClose: () => void
}) {
  return (
    <Dialog
      open={Boolean(row)}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent className="max-h-[85vh] overflow-y-auto p-4 sm:max-w-5xl">
        <DialogHeader className="gap-1 border-b pb-2">
          <DialogTitle className="text-base">
            引用此參數的群組與版本
          </DialogTitle>
          <DialogDescription className="text-xs">
            {row?.para_no} · {row?.parameter} · 唯讀檢視
          </DialogDescription>
        </DialogHeader>
        {row && <ParameterReferences key={row.edc_para_sid} master={row} />}
      </DialogContent>
    </Dialog>
  )
}

import { useQuery } from "@tanstack/react-query"
import { Download } from "lucide-react"
import { useState } from "react"
import { PageQaEdcGroupService as Api, type QaEdcGroupRow } from "@/client"
import { FloatingWindow } from "@/components/Common/FloatingWindow"
import { Button } from "@/components/ui/button"
import useCustomToast from "@/hooks/useCustomToast"
import { dodoReportConfig as config } from "./dodo-report.config"
import { detailFields, detailText, displayValue, reportError, versionState } from "./format"

// 群組切換只重建內容，不重建外層視窗位置與尺寸。
export function GroupDetailWindow({ group, onClose }: { group: QaEdcGroupRow; onClose: () => void }) {
  return (
    <FloatingWindow title={`工程參數群組明細 · ${group.edc_no}`} onClose={onClose}>
      <GroupDetail key={group.edc_sid} group={group} />
    </FloatingWindow>
  )
}

// 版本與明細按需讀取，查詢鍵隔離群組及版本，避免舊回應污染新選取內容。
function GroupDetail({ group }: { group: QaEdcGroupRow }) {
  const [chosen, setChosen] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)
  const toast = useCustomToast()
  const versions = useQuery({
    queryKey: [config.reportKey, "versions", group.edc_sid],
    queryFn: () => Api.readQaEdcGroupVersions({ groupId: group.edc_sid }),
    retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false, gcTime: 0,
  })
  const available = versions.isSuccess ? versions.data.data : []
  const selected = available.find((version) => version.edc_ver_sid === chosen)
    ?? available.find((version) => version.is_default)
  const items = useQuery({
    queryKey: [config.reportKey, "items", group.edc_sid, selected?.edc_ver_sid],
    queryFn: () => Api.readQaEdcGroupItems({ groupId: group.edc_sid, versionId: selected!.edc_ver_sid }),
    enabled: !!selected, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false, gcTime: 0,
  })

  // 捕捉下載時的群組與版本快照，避免非同步匯出時切換版本造成標頭不符。
  async function exportDetail() {
    if (!selected || !items.isSuccess || exporting) return
    const version = selected
    const rows = items.data.data
    const source = versions.data ?? group
    setExporting(true)
    try {
      const { downloadDetailExcel } = await import("./exportExcel")
      await downloadDetailExcel(source, version, rows)
      toast.showSuccessToast("Excel 已匯出")
    } catch {
      toast.showErrorToast("Excel 匯出失敗，請稍後重試。")
    } finally { setExporting(false) }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 text-sm">
      <div className="flex shrink-0 flex-wrap items-center gap-3">
        <span className="font-medium">{versions.data?.edc_name ?? group.edc_name}</span>
        {versions.isSuccess && <label className="flex items-center gap-2">
          版本
          <select aria-label="群組版本" className="h-8 rounded border bg-background px-2"
            value={selected?.edc_ver_sid ?? ""} onChange={(event) => setChosen(event.target.value)}>
            {!selected && <option value="">請選擇版本（無預設版本）</option>}
            {available.map((version) => <option key={version.edc_ver_sid} value={version.edc_ver_sid}>
              {displayValue(version.version, true)} · {versionState(version.version_state)}{version.is_default ? "（預設）" : ""}
            </option>)}
          </select>
        </label>}
        {config.enableExport && <Button type="button" variant="outline" size="sm" disabled={!items.isSuccess || !selected || exporting} onClick={exportDetail}>
          <Download className="size-4" />{exporting ? "匯出中…" : "匯出目前版本"}
        </Button>}
        {items.isSuccess && selected && <span className="text-xs text-muted-foreground">共 {items.data.count} 筆</span>}
      </div>
      {selected && <p className="shrink-0 whitespace-pre-wrap break-words text-xs text-muted-foreground">版本說明：{displayValue(selected.description)}</p>}
      {versions.isPending && <p role="status">版本載入中…</p>}
      {versions.isError && <div role="alert">{reportError(versions.error)} <Button variant="outline" size="sm" onClick={() => versions.refetch()}>重試</Button></div>}
      {versions.isSuccess && !available.length && <p>此群組沒有版本。</p>}
      {selected && items.isPending && <p role="status">參數載入中…</p>}
      {selected && items.isError && <div role="alert">{reportError(items.error)} <Button variant="outline" size="sm" onClick={() => items.refetch()}>重試</Button></div>}
      {selected && items.isSuccess && <div className="min-h-0 flex-1 overflow-auto rounded border">
        <table className="w-full min-w-[1000px] border-collapse text-xs">
          <thead className="sticky top-0 bg-muted text-muted-foreground"><tr>{detailFields.map((field) => <th key={field.key} scope="col" className="whitespace-nowrap border-b px-3 py-2 text-left font-medium">{field.label}</th>)}</tr></thead>
          <tbody>{items.data.data.map((item) => <tr key={item.edc_ver_para_sid} className="border-b last:border-0 hover:bg-muted/30">{detailFields.map((field) => <td key={field.key} className="max-w-64 whitespace-pre-wrap break-words px-3 py-1.5 align-top">{detailText(field, item[field.key])}</td>)}</tr>)}</tbody>
        </table>
        {!items.data.count && <p className="p-6 text-center text-muted-foreground">此版本沒有可顯示的參數。</p>}
      </div>}
    </div>
  )
}

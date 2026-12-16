import type { QaInspectionRow } from "@/client"
import type { QaInspectionQueryFieldKey } from "./dodo-report.config"

// API 回傳台灣時間與 +08:00，保留 MES 原有的秒級時間。
export function dateText(value: string | null) {
  return value?.slice(0, 19).replace("T", " ") ?? ""
}

// 表格及匯出共用文字格式。
export function inspectionText(
  key: QaInspectionQueryFieldKey,
  row: QaInspectionRow,
) {
  if (key === "action") return ""
  if (key === "inspection_date") return dateText(row.inspection_date)
  return String(row[key])
}

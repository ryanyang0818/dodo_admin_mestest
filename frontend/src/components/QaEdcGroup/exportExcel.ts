import ExcelJS from "exceljs"
import type { QaEdcGroupItem, QaEdcGroupRow, QaEdcGroupVersion } from "@/client"
import { dodoReportConfig as config, type QaEdcGroupFieldKey } from "./dodo-report.config"
import { detailFields, detailText, displayValue, groupText, versionState } from "./format"

// 共用匯出格式與下載；字串不轉成 Excel 公式，保留前導零及規格精度。
async function download(name: string, headers: string[], rows: (string | number)[][]) {
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet("查詢結果")
  sheet.columns = headers.map((header) => ({ header, width: 22 }))
  for (const row of rows) sheet.addRow(row)
  sheet.getRow(1).font = { bold: true }
  sheet.views = [{ state: "frozen", ySplit: 1 }]
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: headers.length } }
  const buffer = await workbook.xlsx.writeBuffer()
  const url = URL.createObjectURL(new Blob([new Uint8Array(buffer)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }))
  const anchor = document.createElement("a")
  anchor.href = url
  anchor.download = `${name.replace(/[<>:"/\\|?*]/g, "_")}_${new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Taipei" })}.xlsx`
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60000)
}

// 匯出篩選排序後全部摘要，依目前可見欄位順序。
export async function downloadExcel(rows: QaEdcGroupRow[], fields: QaEdcGroupFieldKey[]) {
  if (!fields.length) throw new Error("沒有可匯出的欄位")
  await download("工程參數群組查詢", fields.map((key) => config.fields[key].label), rows.map((row) => fields.map((key) => key === "parameter_count" ? row.parameter_count : groupText(key, row[key]))))
}

// 匯出目前群組選定版本的全部明細，每列帶群組與版本識別資訊。
export async function downloadDetailExcel(group: { edc_no: string; edc_name: string }, version: QaEdcGroupVersion, items: QaEdcGroupItem[]) {
  await download(`群組參數_${group.edc_no}_V${displayValue(version.version, true)}`,
    ["群組編號", "群組名稱", "版本", "版本狀態", ...detailFields.map((field) => field.label)],
    items.map((item) => [group.edc_no, group.edc_name, displayValue(version.version, true), versionState(version.version_state), ...detailFields.map((field) => detailText(field, item[field.key]))]),
  )
}

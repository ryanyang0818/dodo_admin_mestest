import ExcelJS from "exceljs"
import type { QaInspectionRow } from "@/client"
import {
  dodoReportConfig as config,
  type QaInspectionQueryFieldKey,
} from "./dodo-report.config"
import { inspectionText } from "./format"

// 匯出目前可見欄位與全部查詢結果；使用文字儲存以保留精度、前導零及避免公式解讀。
export async function createExcelBuffer(
  rows: QaInspectionRow[],
  fields: QaInspectionQueryFieldKey[],
) {
  if (!fields.length) throw new Error("沒有可匯出的欄位")
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet(config.reportTitle)
  sheet.columns = fields.map((key) => ({
    header: config.fields[key].label,
    key,
    width: Math.max(12, config.fields[key].width / 7),
  }))
  for (const row of rows)
    sheet.addRow(
      fields.map((key) =>
        // 檢驗張數是整數，保留數值型別供 Excel 加總與樞紐使用。
        key === "sheet_count" ? row.sheet_count : inspectionText(key, row),
      ),
    )
  sheet.getRow(1).font = { bold: true }
  sheet.views = [{ state: "frozen", ySplit: 1 }]
  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: fields.length },
  }
  return workbook.xlsx.writeBuffer()
}

// 觸發瀏覽器下載，檔名附台北日期，稍後釋放暫存網址。
function saveWorkbook(buffer: ArrayBuffer | Uint8Array, name: string) {
  const url = URL.createObjectURL(
    new Blob([new Uint8Array(buffer)], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
  )
  const anchor = document.createElement("a")
  anchor.href = url
  anchor.download = `${name}_${new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Taipei" })}.xlsx`
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60000)
}

// 下載清單的跨頁 Excel。
export async function downloadExcel(
  rows: QaInspectionRow[],
  fields: QaInspectionQueryFieldKey[],
) {
  saveWorkbook(await createExcelBuffer(rows, fields), config.reportTitle)
}

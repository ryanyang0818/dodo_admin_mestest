import ExcelJS from "exceljs"
import type { QaEdcParameterListRow, QaEdcParameterReference } from "@/client"
import {
  dodoReportConfig as config,
  type QaEdcParameterFieldKey,
} from "./dodo-report.config"
import { parameterText, referenceHeaders, referenceValues } from "./format"

// 匯出目前可見欄位與全部查詢結果；使用文字儲存以保留精度、前導零及避免公式解讀。
export async function createExcelBuffer(
  rows: QaEdcParameterListRow[],
  fields: QaEdcParameterFieldKey[],
) {
  if (!fields.length) throw new Error("沒有可匯出的欄位")
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet("工程參數查詢")
  sheet.columns = fields.map((key) => ({
    header: config.fields[key].label,
    key,
    width: Math.max(12, config.fields[key].width / 7),
  }))
  for (const row of rows)
    sheet.addRow(
      fields.map((key) =>
        // 群組數是整數，保留數值型別供 Excel 加總與樞紐使用。
        key === "reference_count"
          ? row.reference_count
          : parameterText(key, row[key]),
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
  rows: QaEdcParameterListRow[],
  fields: QaEdcParameterFieldKey[],
) {
  saveWorkbook(await createExcelBuffer(rows, fields), "工程參數查詢")
}

// 下載單一參數的引用清單；每列帶參數編號與名稱方便樞紐分析，與主檔不同的儲存格加底色。
export async function downloadReferenceExcel(
  master: QaEdcParameterListRow,
  references: QaEdcParameterReference[],
) {
  const headers = [
    config.fields.para_no.label,
    config.fields.parameter.label,
    ...referenceHeaders,
  ]
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet("引用群組與版本")
  sheet.columns = headers.map((header, index) => ({
    header,
    width: index < 4 ? 28 : 12,
  }))
  for (const reference of references) {
    const { plain, compared } = referenceValues(reference, master)
    const row = sheet.addRow([
      master.para_no,
      master.parameter,
      ...plain,
      ...compared.map((cell) => cell.value),
    ])
    compared.forEach((cell, index) => {
      if (cell.differs)
        row.getCell(3 + plain.length + index).fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FFFEF3C7" },
        }
    })
  }
  sheet.getRow(1).font = { bold: true }
  sheet.views = [{ state: "frozen", ySplit: 1 }]
  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: headers.length },
  }
  saveWorkbook(await workbook.xlsx.writeBuffer(), `引用群組_${master.para_no}`)
}

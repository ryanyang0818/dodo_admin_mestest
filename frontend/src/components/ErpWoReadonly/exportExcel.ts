import ExcelJS from "exceljs"
import type { ErpWoRow } from "@/client"
import {
  dodoReportConfig as config,
  type ErpWoFieldKey,
} from "./dodo-report.config"
import { woText } from "./format"

export async function createExcelBuffer(
  rows: ErpWoRow[],
  fields: ErpWoFieldKey[],
) {
  if (!fields.length) throw new Error("沒有可匯出的欄位")
  if (rows.length > 1048575) throw new Error("超過 Excel 工作表筆數上限")
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet("工單查詢")
  sheet.columns = fields.map((key) => ({
    header: config.fields[key].label,
    key,
    width: Math.max(12, Math.round(config.fields[key].width / 7)),
  }))
  for (const data of rows) {
    const row = sheet.addRow(
      fields.map((key) => {
        const value = data[key]
        if (value == null || value === "") return null
        const format = config.fields[key].format
        if (format === "number") return Number(value)
        if (format === "date")
          return new Date(`${String(value).slice(0, 10)}T00:00:00Z`)
        // Explicit strings preserve leading zeroes and do not become formulas.
        return woText(key, value)
      }),
    )
    fields.forEach((key, index) => {
      const format = config.fields[key].format
      row.getCell(index + 1).numFmt =
        format === "number" ? "0.000" : format === "date" ? "yyyy/mm/dd" : "@"
    })
  }
  sheet.getRow(1).font = { bold: true }
  sheet.views = [{ state: "frozen", ySplit: 1 }]
  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: fields.length },
  }
  return workbook.xlsx.writeBuffer()
}

export async function downloadExcel(rows: ErpWoRow[], fields: ErpWoFieldKey[]) {
  const buffer = await createExcelBuffer(rows, fields)
  const blob = new Blob([new Uint8Array(buffer)], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  })
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = `工單查詢_${new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Taipei" })}.xlsx`
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60000)
}

import ExcelJS from "exceljs"
import { fieldLabel, type Grid, type Layout } from "./pivot"

type Placed = {
  value: string | number | null
  rowSpan?: number
  colSpan?: number
  bold?: boolean
  percent?: boolean
  fill?: string
}

const FILL: Record<string, string> = {
  subtotal: "FFF1F5F9",
  grand: "FFECFDF5",
}

// 匯出目前畫面上的展開狀態；合併儲存格對應表頭跨欄，數值與比率保留數字型別。
export async function createPivotBuffer(
  title: string,
  grid: Grid,
  layout: Layout,
) {
  const N = Math.max(grid.rowFieldCount, 1)
  const H = grid.headerRows.length
  const rows: Placed[][] = []
  grid.headerRows.forEach((cells, i) => {
    const row: Placed[] = []
    if (i === 0 && H > 1)
      row.push({
        value: grid.measures.length === 1 ? grid.measures[0].label : null,
        rowSpan: H - 1,
        colSpan: N,
      })
    if (i === H - 1)
      for (let c = 0; c < N; c++)
        row.push({ value: layout.rows[c] ? fieldLabel(layout.rows[c]) : null })
    for (const cell of cells)
      row.push({
        value: cell.label,
        rowSpan: cell.rowSpan,
        colSpan: cell.colSpan,
        fill: FILL[cell.kind],
      })
    rows.push(row.map((p) => ({ ...p, bold: true })))
  })
  for (const body of grid.body) {
    const bold = body.kind !== "node"
    rows.push([
      ...body.heads.map((cell) => ({
        value: cell.label,
        rowSpan: cell.rowSpan,
        colSpan: cell.colSpan,
        bold,
        fill: FILL[cell.kind],
      })),
      ...body.values.map((cell, j) => ({
        value: cell.value,
        percent: cell.percent,
        bold,
        fill: FILL[body.kind === "node" ? grid.valueKinds[j] : body.kind],
      })),
    ])
  }
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet(title)
  // 依 HTML 表格規則略過被上方跨列佔用的位置。
  const taken = new Set<string>()
  rows.forEach((row, r) => {
    let c = 0
    for (const cell of row) {
      while (taken.has(`${r}:${c}`)) c++
      const rs = cell.rowSpan ?? 1
      const cs = cell.colSpan ?? 1
      for (let i = 0; i < rs; i++)
        for (let j = 0; j < cs; j++) taken.add(`${r + i}:${c + j}`)
      const target = sheet.getCell(r + 1, c + 1)
      target.value = cell.value
      if (cell.bold) target.font = { bold: true }
      if (cell.percent) target.numFmt = "0.0%"
      if (cell.fill)
        target.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: cell.fill },
        }
      if (rs > 1 || cs > 1) sheet.mergeCells(r + 1, c + 1, r + rs, c + cs)
      target.alignment = { vertical: "top" }
      c += cs
    }
  })
  sheet.columns.forEach((column, index) => {
    column.width = index < N ? 28 : 13
  })
  sheet.views = [{ state: "frozen", xSplit: N, ySplit: H }]
  return workbook.xlsx.writeBuffer()
}

// 觸發瀏覽器下載，檔名附台北日期。
export async function downloadPivot(title: string, grid: Grid, layout: Layout) {
  const buffer = await createPivotBuffer(title, grid, layout)
  const url = URL.createObjectURL(
    new Blob([new Uint8Array(buffer)], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
  )
  const anchor = document.createElement("a")
  anchor.href = url
  anchor.download = `${title}_${new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Taipei" })}.xlsx`
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60000)
}

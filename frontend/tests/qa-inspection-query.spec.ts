import { expect, test } from "@playwright/test"
import ExcelJS from "exceljs"

// 隔離登入與 MES，以跨頁樣本檢查手動查詢、逐張切換與匯出。
test("品保檢驗單查詢", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-16T16:01:00Z"))
  await page.addInitScript(() =>
    localStorage.setItem("access_token", "fixture"),
  )
  let detailCalls = 0
  const requests: URL[] = []
  const rows = Array.from({ length: 51 }, (_, i) => ({
    inspection: "成品微生物",
    insp_no: "FQC_01",
    insp_name: "成品微生物",
    lot: `LOT${i}`,
    partno: "INS57",
    wo: "5101-TEST",
    sheet_count: 2,
    verdict: "待判定(2)",
    inv_desc: "",
    inspector: "A01 測試員",
    inspection_date: "2026-12-16T09:18:31+08:00",
    sheets: [1, 2].map((n) => ({ link_id: `${i}-${n}`, qc_no: `QC${n}` })),
  }))
  await page.route("**/api/v1/**", (route) => {
    const url = new URL(route.request().url())
    const path = url.pathname
    let json: unknown = { data: [], count: 0 }
    if (path.endsWith("/menus/tree"))
      json = [
        {
          id: "qa",
          key: "qa",
          label: "品保管理",
          sortOrder: 1,
          children: [
            {
              id: "new",
              key: "qa.inspection_query",
              label: "檢驗單判定查詢",
              path: "/qa/inspection_query",
              sortOrder: 12,
              children: [],
            },
          ],
        },
      ]
    if (path.endsWith("/users/me"))
      json = {
        id: "1",
        full_name: "Test",
        email: "test@example.org",
        is_active: true,
      }
    if (path.endsWith("/inspectors"))
      json = [
        { account: "A01", name: "測試員" },
        { account: "B02", name: "其他" },
      ]
    if (path.endsWith("/inspection_query/report/")) {
      requests.push(url)
      json = { data: rows }
    }
    if (path.endsWith("/details")) {
      detailCalls++
      json = url.searchParams.getAll("link_ids").map((id, i) => ({
        ...rows[50],
        qc_no: `QC${i + 1}`,
        lots: ["LOT50"],
        quantity: "4362.00000",
        route: "充填包裝",
        route_version: "1",
        review_desc: `第${i + 1}板`,
        reviewer: "A01",
        judge: "A02",
        judged: null,
        inv_desc: "",
        description: "",
        reviewed: null,
        created: null,
        measurements: [
          {
            item_name: "測試項目",
            item_no: "01",
            qc_seq: 1,
            qc_data: id,
            datatype: "S",
            item_seq: 5,
          },
          {
            item_name: "布林測試",
            item_no: "02",
            qc_seq: 1,
            qc_data: i ? "F" : "T",
            datatype: "B",
            item_seq: 1,
          },
          {
            item_name: "文字測試",
            item_no: "03",
            qc_seq: 1,
            qc_data: "T",
            datatype: "S",
            item_seq: 6,
          },
          {
            item_name: "抽樣箱號",
            item_no: "04",
            qc_seq: 1,
            qc_data: "058",
            datatype: "S",
            item_seq: 7,
          },
          {
            item_name: "抽樣箱號",
            item_no: "04",
            qc_seq: 2,
            qc_data: "119",
            datatype: "S",
            item_seq: 7,
          },
          ...Array.from({ length: 12 }, (_, n) => ({
            item_name: `項目${n}`,
            item_no: `X${n}`,
            qc_seq: 1,
            qc_data: null,
            datatype: "B",
            item_seq: n + 10,
          })),
        ],
      }))
    }
    return route.fulfill({ json })
  })
  await page.goto("/qa/inspection_query")
  const report = page.getByTestId("qa-inspection-query")
  await expect(report).toBeVisible({ timeout: 15000 })
  await expect(report.locator("thead th")).toHaveCount(12)
  await report.getByRole("combobox", { name: "檢驗人員" }).fill("A01")
  await expect(report.getByRole("option")).toHaveCount(1)
  await report.getByRole("option").click()
  await report.getByLabel("料號", { exact: true }).fill("INS57,INS58")
  await report.getByLabel("料號精準搜尋").check()
  const order = report.getByLabel("工單", { exact: true })
  const code = report.getByLabel("檢驗單代號", { exact: true })
  await order.fill("101-TE")
  await code.fill("QC_0")
  const dates = report.locator('input[type="date"]')
  await expect(dates).toHaveCount(6)
  await expect(report.locator('input[type="datetime-local"]')).toHaveCount(0)
  for (const [i, input] of (await dates.all()).entries()) {
    await expect(input).toHaveValue(i < 2 ? "2026-12-17" : "")
    await input.fill("2026-12-16")
  }
  expect(requests.length).toBe(0)
  await report.getByRole("button", { name: "查詢", exact: true }).click()
  await expect(report.locator("tbody tr")).toHaveCount(50)
  for (const prefix of ["created", "reviewed", "judged"]) {
    for (const suffix of ["from", "to"]) {
      expect(requests[0].searchParams.get(`${prefix}_${suffix}`)).toBe(
        "2026-12-16",
      )
    }
  }
  await expect(report.locator("tbody tr").first()).toContainText(
    "2026-12-16 09:18:31",
  )
  expect(requests[0].searchParams.getAll("statuses")).toHaveLength(4)
  expect(requests[0].searchParams.get("inspector")).toBe("A01")
  expect(requests[0].searchParams.get("wo")).toBe("101-TE")
  expect(requests[0].searchParams.get("inspection_code")).toBe("QC_0")
  expect(requests[0].searchParams.get("part_exact")).toBe("true")
  await report.getByLabel("下一頁").click()
  await expect(report.locator("tbody tr")).toHaveCount(1)
  await report.getByLabel(/查看 LOT50/).click()
  const dialog = page.getByRole("dialog")
  const summary = dialog.getByRole("table", { name: "檢驗單總表" })
  await expect(summary.locator("tbody tr")).toHaveCount(2)
  await expect(summary.getByRole("img")).toHaveCount(2)
  await expect(summary.getByText("T", { exact: true })).toHaveCount(2)
  await expect(summary.locator("thead th").nth(11)).toHaveText("布林測試")
  await expect(summary.locator("tbody tr").first()).toContainText("058")
  await expect(summary.locator("tbody tr").first()).toContainText("119")
  await expect(dialog.getByText("4362")).toBeVisible()
  await expect(dialog.locator("input,textarea,[role=switch]")).toHaveCount(0)
  await dialog.evaluate(async (el) => {
    await Promise.all(el.getAnimations().map((a) => a.finished))
  })
  const scroll = dialog.locator(".qa-inspection-scroll")
  await scroll.evaluate((el) => {
    el.style.maxHeight = "95px"
  })
  const positions = () =>
    summary
      .locator("thead th")
      .evaluateAll((nodes) =>
        nodes.map((n) => [
          n.getBoundingClientRect().x,
          n.getBoundingClientRect().y,
        ]),
      )
  const before = await positions()
  await scroll.evaluate((el) => {
    el.scrollLeft = 700
    el.scrollTop = 30
  })
  const after = await positions()
  expect(after.slice(0, 4)).toEqual(before.slice(0, 4))
  expect(after[6][0]).toBeLessThan(before[6][0])
  expect(after[6][1]).toBe(before[6][1])
  await summary.locator("tbody tr").nth(1).locator("td").first().click()
  await expect(dialog.getByRole("cell", { name: "50-2" })).toBeVisible()
  const groups = dialog.locator("dl[aria-label]")
  await expect(groups.nth(0).locator("dt")).toHaveText([
    "檢驗人員",
    "起單時間",
    "檢驗說明",
    "工單編號",
    "關聯批號",
  ])
  await expect(groups.nth(1).locator("dt")).toHaveText([
    "審核人員",
    "審核時間",
    "審核說明",
  ])
  await expect(groups.nth(2).locator("dt")).toHaveText([
    "判定人員",
    "判定時間",
    "判定說明",
    "判定結果",
  ])
  const [left, middle, right] = await groups.evaluateAll((nodes) =>
    nodes.map((node) => node.getBoundingClientRect().toJSON()),
  )
  expect(left.right).toBeLessThanOrEqual(middle.left)
  expect(middle.right).toBeLessThanOrEqual(right.left)
  expect([middle.top, right.top]).toEqual([left.top, left.top])
  await dialog.getByText("上一張").click()
  await expect(dialog.getByRole("cell", { name: "50-1" })).toBeVisible()
  await expect(dialog.getByRole("img", { name: "T" })).toHaveCount(1)
  await dialog.getByText("下一張").click()
  await expect(dialog.getByRole("cell", { name: "50-2" })).toBeVisible()
  await dialog.getByText("總表模式").click()
  await expect(summary).toBeVisible()
  expect(await scroll.evaluate((el) => el.scrollLeft)).toBe(700)
  expect(await scroll.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
  await dialog.getByText("單筆模式").click()
  await expect(dialog.getByRole("cell", { name: "50-2" })).toBeVisible()
  expect(detailCalls).toBe(1)
  await page.keyboard.press("Escape")
  await expect(dialog).toHaveCount(0)
  await report.getByText("欄位設定", { exact: true }).click()
  await report.getByLabel("顯示判定說明").uncheck()
  await report.getByLabel("上移表單代碼").click()
  const downloaded = page.waitForEvent("download")
  await report.getByText("匯出 Excel").click()
  const book = new ExcelJS.Workbook()
  await book.xlsx.readFile(await (await downloaded).path())
  const sheet = book.worksheets[0]
  expect(sheet.getCell("J2").value).toBe("2026-12-16 09:18:31")
  expect(sheet.rowCount).toBe(52)
  expect(sheet.columnCount).toBe(10)
  expect(sheet.getCell("A1").value).toBe("表單代碼")
  expect(requests.length).toBe(1)
  await page.clock.setFixedTime(new Date("2026-12-17T16:01:00Z"))
  await report.getByText("重設條件").click()
  await expect(order).toHaveValue("")
  await expect(code).toHaveValue("")
  for (const [i, input] of (await dates.all()).entries())
    await expect(input).toHaveValue(i < 2 ? "2026-12-18" : "")
  await expect(report.getByLabel("料號", { exact: true })).toHaveValue("")
})

import { expect, type Locator, type Page, test } from "@playwright/test"
import ExcelJS from "exceljs"

// 用滑鼠拖曳欄位標籤，放在目標元素的右側邊緣。
async function dragTo(page: Page, handle: Locator, target: Locator) {
  const from = await handle.boundingBox()
  const to = await target.boundingBox()
  if (!from || !to) throw new Error("找不到拖曳位置")
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x + 20, from.y + 20, { steps: 5 })
  await page.mouse.move(to.x + to.width - 4, to.y + to.height / 2, {
    steps: 10,
  })
  await page.mouse.up()
}

// 隔離登入與 MES，檢查拖拉樞紐、單號去重、小計、篩選、收合與匯出。
test("品保檢驗單判定樞紐", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-16T16:01:00Z"))
  await page.addInitScript(() => {
    localStorage.setItem("access_token", "fixture")
    localStorage.removeItem("dodo-report:qa.inspection_pivot:layout:v1")
  })
  const requests: URL[] = []
  const row = (
    qc_no: string,
    insp_no: string,
    partno: string,
    inspector: string,
    judge: string,
    verdict: string,
    created: string,
  ) => ({
    qc_no,
    insp_no,
    insp_name: insp_no === "FQC_01" ? "成品微生物" : "首件",
    partno,
    inspector,
    reviewer: "R01 審核員",
    judge,
    verdict,
    created: `${created}T09:00:00+08:00`,
    reviewed: `${created}T10:00:00+08:00`,
    judged: judge ? `${created}T11:00:00+08:00` : null,
    inspection_date: `${created}T09:30:00+08:00`,
  })
  const data = [
    row("Q1", "FQC_01", "INS57", "A01 測試員", "J01 判定員", "T", "2026-12-16"),
    // 同一張單多批不同料號，總計仍只算一張。
    row("Q1", "FQC_01", "INS99", "A01 測試員", "J01 判定員", "T", "2026-12-16"),
    row("Q2", "FQC_01", "INS58", "A01 測試員", "J01 判定員", "F", "2026-12-10"),
    row("Q3", "FQC_01", "INS57", "A01 測試員", "", "pending", "2026-12-10"),
    row("Q4", "IPQC_02", "INS57", "B02 其他", "J02 另判員", "R", "2026-11-30"),
  ]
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
              id: "pivot",
              key: "qa.inspection_pivot",
              label: "檢驗單判定樞紐",
              path: "/qa/inspection_pivot",
              sortOrder: 13,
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
    if (path.endsWith("/inspection_pivot/report/")) {
      requests.push(url)
      json = data
    }
    return route.fulfill({ json })
  })
  await page.goto("/qa/inspection_pivot")
  const report = page.getByTestId("qa-inspection-pivot")
  await expect(report).toBeVisible({ timeout: 15000 })
  await expect(report.getByLabel("日期起")).toHaveValue("2026-12-01")
  await expect(report.getByLabel("日期迄")).toHaveValue("2026-12-17")
  await report.getByRole("button", { name: "查詢", exact: true }).click()
  await expect(report.locator("span[role=status]")).toHaveText("共 4 筆單據")
  expect(requests[0].searchParams.get("basis")).toBe("created")
  expect(requests[0].searchParams.get("date_from")).toBe("2026-12-01")
  expect(requests[0].searchParams.get("date_to")).toBe("2026-12-17")
  expect(requests[0].searchParams.getAll("statuses")).toHaveLength(4)

  const table = report.getByRole("table", { name: "檢驗單判定樞紐表" })
  const body = table.locator("tbody tr")
  const head = table.locator("thead tr")
  const texts = (i: number) => body.nth(i).locator("th,td").allInnerTexts()
  // 預設：列為巡檢人員、欄為判定結果、資料為檢驗張數。
  await expect(head.nth(1).locator("th")).toHaveText([
    "巡檢人員",
    "合格",
    "不合格",
    "待判定",
    "判定退回",
    "總計",
  ])
  expect(await texts(0)).toEqual(["A01 測試員", "1", "1", "1", "0", "3"])
  expect(await texts(1)).toEqual(["B02 其他", "0", "0", "0", "1", "1"])
  expect(await texts(2)).toEqual(["總計", "1", "1", "1", "1", "4"])

  // 拖曳判定人員到列區，形成兩層並帶出小計列。
  const zoneList = report.getByRole("region", { name: "欄位清單" })
  await dragTo(
    page,
    zoneList.getByRole("button", { name: "拖曳判定人員" }),
    table.locator("[data-pivot-chip=inspector]"),
  )
  await expect(table.locator("[data-pivot-chip=judge]")).toBeVisible()
  await expect(zoneList.locator("[data-pivot-chip=judge]")).toHaveCount(0)
  await expect(body).toHaveCount(6)
  expect(await texts(2)).toEqual(["A01 測試員 小計", "1", "1", "1", "0", "3"])
  await expect(body.nth(0).locator("th").first()).toHaveAttribute(
    "rowspan",
    "2",
  )

  // 收合群組只留一列彙總。
  await table.getByRole("button", { name: "收合 A01 測試員" }).click()
  await expect(body).toHaveCount(4)
  expect(await texts(0)).toEqual(["A01 測試員", "1", "1", "1", "0", "3"])

  // 用選單把判定結果移回清單、起單-月移到欄區，並加入第二個資料欄位。
  await report.getByRole("button", { name: "判定結果選單" }).click()
  await page.getByRole("button", { name: "移回欄位清單" }).click()
  await report.getByRole("button", { name: "起單-月選單" }).click()
  await page.getByRole("button", { name: "移到欄區" }).click()
  await report.getByRole("button", { name: "不合格率選單" }).click()
  await page.getByRole("button", { name: "加入資料區" }).click()
  await expect(head.nth(1).locator("th")).toHaveText([
    "",
    "2026-11",
    "2026-12",
    "總計",
  ])
  await expect(head.nth(2).locator("th")).toHaveText([
    "巡檢人員",
    "判定人員",
    "檢驗張數",
    "不合格率",
    "檢驗張數",
    "不合格率",
    "檢驗張數",
    "不合格率",
  ])
  const last = body.last()
  await expect(last.locator("th,td")).toHaveText([
    "總計",
    "1",
    "—",
    "3",
    "50.0%",
    "4",
    "50.0%",
  ])

  // 篩選巡檢人員排除 B02，總計與狀態同步更新。
  await report.getByRole("button", { name: "巡檢人員選單" }).click()
  const menu = page.getByRole("dialog", { name: "巡檢人員設定" })
  await menu.getByLabel("B02 其他").uncheck()
  await page.keyboard.press("Escape")
  await expect(report.locator("span[role=status]")).toHaveText(
    "共 4 筆單據，篩選後 3 筆",
  )
  await expect(head.nth(1).locator("th")).toHaveText(["", "2026-12", "總計"])
  await expect(last.locator("th,td")).toHaveText([
    "總計",
    "3",
    "50.0%",
    "3",
    "50.0%",
  ])

  // 匯出依畫面版面，表頭合併、比率為數值格式。
  const downloaded = page.waitForEvent("download")
  await report.getByText("匯出 Excel").click()
  const book = new ExcelJS.Workbook()
  await book.xlsx.readFile(await (await downloaded).path())
  const sheet = book.worksheets[0]
  expect(sheet.getCell("A2").value).toBe("巡檢人員")
  expect(sheet.getCell("C1").value).toBe("2026-12")
  expect(sheet.getCell("D1").isMerged).toBe(true)
  const lastRow = sheet.getRow(sheet.rowCount)
  expect(lastRow.getCell(1).value).toBe("總計")
  expect(lastRow.getCell(4).value).toBe(0.5)
  expect(lastRow.getCell(4).numFmt).toBe("0.0%")
  expect(requests.length).toBe(1)

  // 版面保存在本機。
  const saved = await page.evaluate(() =>
    localStorage.getItem("dodo-report:qa.inspection_pivot:layout:v1"),
  )
  expect(JSON.parse(saved ?? "{}").rows).toEqual(["inspector", "judge"])

  // 日期基準改判定時間時送 basis=judged，並提示待判定不會列入。
  await report.getByRole("combobox").first().selectOption("judged")
  await expect(report.getByText("待判定的檢驗單沒有判定時間")).toBeVisible()
  await report.getByRole("button", { name: "查詢", exact: true }).click()
  await expect.poll(() => requests.length).toBe(2)
  expect(requests[1].searchParams.get("basis")).toBe("judged")
})

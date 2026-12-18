import { expect, type Page, test } from "@playwright/test"

async function openCalendar(page: Page, rows: object[] = []) {
  await page.clock.setFixedTime(new Date("2027-12-18T04:00:00Z"))
  await page.addInitScript(() =>
    localStorage.setItem("access_token", "fixture"),
  )
  const queries: string[] = []
  await page.route("**/api/**", (route) => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith("/menus/tree")) {
      return route.fulfill({
        json: [
          {
            id: "1",
            key: "purchase.arrival-calendar",
            label: "採購預計到貨月曆",
            path: "/purchase/arrival-calendar",
            icon: "CalendarDays",
            children: [],
            sortOrder: 30,
          },
        ],
      })
    }
    if (url.pathname.endsWith("/purchase_arrival-calendar/report")) {
      queries.push(
        [url.searchParams.get("start"), url.searchParams.get("end")].join("/"),
      )
      return route.fulfill({ json: rows })
    }
    return route.fulfill({
      json: {
        id: "1",
        full_name: "test",
        email: "test@example.org",
        data: [],
        count: 0,
      },
    })
  })
  await page.goto("/")
  await page.getByText("採購預計到貨月曆", { exact: true }).first().click()
  return queries
}

test("採購單別預設只選 3201，複選不重新撈取 ERP", async ({ page }) => {
  const queries = await openCalendar(page, [
    {
      po: "3201-A",
      line_no: 1,
      arrival: "2027-12-01",
      slip_name: "美髮原料採購單",
      item: "A",
    },
    {
      po: "3201-A",
      line_no: 2,
      arrival: "2027-12-02",
      slip_name: "美髮原料採購單",
      item: "B",
    },
    {
      po: "3221-B",
      line_no: 1,
      arrival: "2027-12-03",
      slip_name: "醫藥採購單",
      item: "C",
    },
  ])
  const raw = page.getByRole("checkbox", { name: /3201.*美髮原料採購單.*2 筆/ })
  const med = page.getByRole("checkbox", { name: /3221.*醫藥採購單.*1 筆/ })
  const events = page.locator(".fc-event")
  await expect(raw).toBeChecked()
  await expect(med).not.toBeChecked()
  await expect(events).toHaveCount(2)
  await med.check()
  await expect(events).toHaveCount(3)
  await raw.uncheck()
  await expect(events).toHaveCount(1)
  await expect(events).toContainText("3221-B")
  await page.getByRole("button", { name: "全部取消" }).click()
  await expect(events).toHaveCount(0)
  await raw.check()
  await expect(events).toHaveCount(2)
  await page.getByRole("button", { name: "全選", exact: true }).click()
  await expect(events).toHaveCount(3)
  expect(queries).toHaveLength(1)
})

test("料號與料名分開顯示，支援多個料號前綴", async ({ page }) => {
  const queries = await openCalendar(
    page,
    ["RM-01", "UG-02", "XRM-03"].map((item, index) => ({
      po: "3201-A",
      line_no: index + 1,
      arrival: `2027-12-0${index + 1}`,
      item,
      item_name: `原料${index + 1}`,
    })),
  )
  const events = page.locator(".fc-event")
  const search = page.getByLabel("料號前綴")
  await search.fill(" rm-, UG， ,")
  await expect(events).toHaveCount(2)
  await expect(events.first().getByText("RM-01", { exact: true })).toBeVisible()
  await expect(events.first().getByText("原料1", { exact: true })).toBeVisible()
  await search.fill("UG，XRM")
  await expect(events).toHaveCount(2)
  await expect(events.first()).toContainText("UG-02")
  await search.clear()
  await expect(events).toHaveCount(3)
  expect(queries).toHaveLength(1)
})

test("採購月曆跨月查整月，同月保留手動區間", async ({ page }) => {
  const queries = await openCalendar(page)
  const start = page.getByLabel("預計到貨起日")
  const end = page.getByLabel("預計到貨迄日")
  const check = async (from: string, to: string, count: number) => {
    await expect(start).toHaveValue(from)
    await expect(end).toHaveValue(to)
    await expect(page.getByText(`${from} ～ ${to} 共 0 筆明細`)).toBeVisible()
    expect(queries).toHaveLength(count)
    expect(queries.at(-1)).toBe(`${from}/${to}`)
  }
  const click = (button: string) => page.locator(`.fc-${button}-button`).click()
  await check("2027-12-01", "2027-12-18", 1)
  await click("next")
  await check("2028-01-01", "2028-01-31", 2)
  await click("next")
  await check("2028-02-01", "2028-02-29", 3)
  await click("prev")
  await check("2028-01-01", "2028-01-31", 4)
  await click("today")
  await check("2027-12-01", "2027-12-31", 5)
  await start.fill("2027-12-30")
  await page.getByRole("button", { name: "查詢", exact: true }).click()
  await check("2027-12-30", "2027-12-31", 6)
  await click("timeGridDay")
  await click("next")
  await expect(page.locator(".fc-toolbar-title")).toContainText("31日")
  await check("2027-12-30", "2027-12-31", 6)
  await click("next")
  await check("2028-01-01", "2028-01-31", 7)
  await expect(page.locator(".fc-timeGridDay-view")).toBeVisible()
  await click("timeGridWeek")
  await click("today")
  await check("2027-12-01", "2027-12-31", 8)
  await expect(page.locator(".fc-timeGridWeek-view")).toBeVisible()
})

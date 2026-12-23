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
  const submit = page.getByRole("button", { name: "查詢", exact: true })
  await med.check()
  await expect(events).toHaveCount(2)
  await submit.click()
  await expect(events).toHaveCount(3)
  await raw.uncheck()
  await submit.click()
  await expect(events).toHaveCount(1)
  await expect(events).toContainText("3221-B")
  await med.uncheck()
  await expect(events).toHaveCount(1)
  await submit.click()
  await expect(events).toHaveCount(3)
  await expect(page.getByText("單別 不限")).toBeVisible()
  await page.getByRole("button", { name: "清除條件" }).click()
  await expect(raw).toBeChecked()
  await expect(events).toHaveCount(3)
  await submit.click()
  await expect(events).toHaveCount(2)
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
  const search = page.getByLabel("料號", { exact: true })
  const submit = page.getByRole("button", { name: "查詢", exact: true })
  await search.fill(" rm-, UG， ,")
  await expect(events).toHaveCount(3)
  await submit.click()
  await expect(events).toHaveCount(2)
  await expect(events.first().getByText("RM-01", { exact: true })).toBeVisible()
  await expect(events.first().getByText("原料1", { exact: true })).toBeVisible()
  await search.fill("UG，XRM")
  await submit.click()
  await expect(events).toHaveCount(2)
  await expect(events.first()).toContainText("UG-02")
  await page.getByLabel("精準搜尋").check()
  await search.fill("ug-02，RM")
  await expect(events).toHaveCount(2)
  await submit.click()
  await expect(events).toHaveCount(1)
  await expect(events).toContainText("UG-02")
  await page.getByRole("button", { name: "清空料號" }).click()
  await expect(search).toBeFocused()
  await expect(search).toHaveValue("")
  await expect(events).toHaveCount(1)
  await submit.click()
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
    await expect(
      page.getByText(
        `查詢期間 ${from.replaceAll("-", "/")} ～ ${to.replaceAll("-", "/")}`,
      ),
    ).toBeVisible()
    expect(queries).toHaveLength(count)
    expect(queries.at(-1)).toBe(`${from}/${to}`)
  }
  const click = (button: string) => page.locator(`.fc-${button}-button`).click()
  await check("2027-12-01", "2027-12-31", 1)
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
  await start.fill("2027-12-05")
  await end.fill("2027-12-18")
  await page.getByRole("button", { name: "清除條件" }).click()
  await check("2027-12-01", "2027-12-31", 8)
})

test("變更日期搜尋失敗時，保留原月曆與已套用條件", async ({ page }) => {
  await openCalendar(
    page,
    [
      "美髮原料採購單MWFP-014-04-A",
      "美髮材料採購單",
      "美髮其它採購單",
      "醫藥採購單",
    ].map((slip_name, index) => ({
      po: ["3201-A", "3202-B", "3203-C", "3221-D"][index],
      line_no: 1,
      arrival: "2027-12-01",
      item: "RM-01",
      slip_name,
    })),
  )
  const event = page.locator(".fc-event")
  await expect(event).toContainText("3201-A")
  await expect(
    page.getByRole("button", { name: "全選", exact: true }),
  ).toBeVisible()
  const group = page.getByRole("group", { name: "採購單單別" })
  const submit = page.getByRole("button", { name: "查詢", exact: true })
  const box = await group.boundingBox()
  const action = await submit.boundingBox()
  if (!box || !action) throw new Error("找不到單別區或查詢按鈕")
  expect(action.y).toBeGreaterThanOrEqual(box.y + box.height)
  expect(action.x).toBeCloseTo(box.x, 0)
  await group.getByText("全選", { exact: true }).click()
  await expect(group.getByRole("checkbox", { checked: true })).toHaveCount(4)
  await group.getByText("全部取消").click()
  await expect(group.getByRole("checkbox", { checked: true })).toHaveCount(0)
  await expect(event).toHaveCount(1)
  await page.route("**/purchase_arrival-calendar/report**", (route) =>
    route.fulfill({ status: 500, json: { detail: "測試查詢失敗" } }),
  )
  await page.getByLabel("預計到貨起日").fill("2027-12-02")
  await page.getByLabel("料號", { exact: true }).fill("UG")
  await page.getByRole("button", { name: "查詢", exact: true }).click()
  await expect(page.getByText("測試查詢失敗")).toBeVisible()
  await expect(
    page.getByText("查詢期間 2027/12/01 ～ 2027/12/31"),
  ).toBeVisible()
  await expect(event).toContainText("3201-A")
})

test("登入頁免登入查詢到貨日曆，點擊事件不讀取整單", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2027-12-18T04:00:00Z"))
  const paths: string[] = []
  await page.route("**/api/**", (route) => {
    const url = new URL(route.request().url())
    paths.push(url.pathname)
    if (url.pathname === "/api/v1/public/purchase-arrivals") {
      expect(route.request().headers().authorization).toBeUndefined()
      return route.fulfill({
        json: [
          {
            po: "3201-A",
            line_no: 1,
            arrival: "2027-12-01",
            item: "RM-01",
            item_name: "原料",
            slip_name: "採購單",
          },
        ],
      })
    }
    return route.fulfill({ json: { data: [], count: 0 } })
  })
  await page.goto("/login")
  await page.getByRole("tab", { name: "預計到貨日曆" }).click()
  const event = page.locator(".fc-event")
  await expect(event).toContainText("RM-01")
  await event.click()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await page.getByLabel("料號", { exact: true }).fill("UG")
  await page.getByRole("button", { name: "查詢", exact: true }).click()
  await expect(event).toHaveCount(0)
  expect(
    paths.some((path) => path.includes("/page/purchase_arrival-calendar")),
  ).toBe(false)
})

test("常見過濾用途按查詢套用，清除時恢復預設", async ({ page }) => {
  const requests: string[][] = []
  page.on("request", (request) => {
    const url = new URL(request.url())
    if (url.pathname.endsWith("/purchase_arrival-calendar/report")) {
      requests.push(
        ["received_zero", "delivery_zero"].map(
          (key) => url.searchParams.get(key) ?? "",
        ),
      )
    }
  })
  await openCalendar(page)
  const filters = page.getByRole("group", { name: "常見過濾用途" })
  await expect(filters.locator("label")).toHaveText([
    "交貨量 = 0",
    "入庫量 = 0",
  ])
  const delivery = page.getByRole("checkbox", { name: "交貨量 = 0" })
  const received = page.getByRole("checkbox", { name: "入庫量 = 0" })
  await expect(delivery).not.toBeChecked()
  await expect(received).not.toBeChecked()
  await expect.poll(() => requests.at(-1)).toEqual(["false", "false"])
  await received.check()
  await expect(page.getByText("條件已變更")).toBeVisible()
  expect(requests.at(-1)).toEqual(["false", "false"])
  const submit = page.getByRole("button", { name: "查詢", exact: true })
  await submit.click()
  await expect.poll(() => requests.at(-1)).toEqual(["true", "false"])
  await delivery.check()
  await submit.click()
  await expect.poll(() => requests.at(-1)).toEqual(["true", "true"])
  await received.uncheck()
  await submit.click()
  await expect.poll(() => requests.at(-1)).toEqual(["false", "true"])
  await page.getByRole("button", { name: "清除條件" }).click()
  await expect(delivery).not.toBeChecked()
  await expect(received).not.toBeChecked()
  await submit.click()
  await expect.poll(() => requests.at(-1)).toEqual(["false", "false"])
})

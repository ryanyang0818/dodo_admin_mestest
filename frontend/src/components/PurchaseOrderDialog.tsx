import { useQuery } from "@tanstack/react-query"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { ApiError, OpenAPI } from "@/client"
import { request } from "@/client/core/request"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import styles from "./PurchaseOrderDialog.module.css"

type Value = string | number | null
type Row = Record<string, Value>
type Line = Row & { pmn02: number }
type Detail = { header: Row; lines: Line[] }
type Field = [label: string, key: string, nameKey?: string]
type Groups = Record<string, Field[][]>

// 依 apmt540 的直欄順序排列；第三個鍵是代碼對應的名稱。
const main: Groups = {
  基本資料: [
    [
      ["採購單號", "pmm01"],
      ["更動序號", "pmm03"],
      ["資料來源", "pmm909"],
    ],
    [
      ["採購日期", "pmm04"],
      ["採購單性質", "pmm02"],
    ],
    [
      ["供應廠商", "pmm09", "vendor_name"],
      ["專案號碼", "pmm05"],
    ],
    [
      ["確認碼", "pmm18"],
      ["狀況碼", "pmm25"],
    ],
  ],
  狀態: [
    [
      ["狀況碼", "pmm25"],
      ["異動日期", "pmm27"],
      ["理由碼", "pmm26"],
    ],
    [
      ["確認碼", "pmm18"],
      ["審核人員", "pmmconu"],
      ["審核日期", "pmmcond"],
    ],
    [
      ["建立者", "pmmoriu"],
      ["建立部門", "pmmorig"],
      ["建立日期", "pmmcrat"],
    ],
    [
      ["修改者", "pmmmodu"],
      ["最近修改日", "pmmdate"],
      ["資料有效碼", "pmmacti"],
    ],
  ],
}
const info: Groups = {
  一般資料: [
    [
      ["付款方式", "pmm20", "payment_name"],
      ["價格條件", "pmm41", "price_name"],
      ["送貨地址", "pmm10"],
      ["帳單地址", "pmm11"],
    ],
    [
      ["採購員", "pmm12", "buyer_name"],
      ["採購部門", "pmm13", "dept_name"],
      ["稅別", "pmm21"],
      ["幣別", "pmm22"],
    ],
    [
      ["可用／不可用", "pmm45"],
      ["是否簽核", "pmmmksg"],
      ["稅率", "pmm43"],
      ["匯率", "pmm42"],
    ],
    [
      ["多角貿易拋轉否", "pmm905"],
      ["多角貿易流程序號", "pmm99"],
      ["單價含稅否", "gec07"],
    ],
  ],
  其他資料: [
    [
      ["收貨部門", "pmm14", "receiving_name"],
      ["確認人", "pmm15", "signer_name"],
      ["運送方式", "pmm16", "shipping_name"],
      ["代理商", "pmm17", "agent_name"],
    ],
    [["扣抵區分", "pmm44"]],
  ],
  自訂欄位: [
    [
      ["備註", "pmmud01"],
      ["原廠出貨單來源單號", "pmmud02"],
      ["使用者定義 03", "pmmud03"],
      ["使用者定義 04", "pmmud04"],
      ["使用者定義 05", "pmmud05"],
      ["使用者定義 06", "pmmud06"],
    ],
    [
      ["使用者定義 07", "pmmud07"],
      ["使用者定義 08", "pmmud08"],
      ["使用者定義 09", "pmmud09"],
      ["使用者定義 10", "pmmud10"],
      ["使用者定義 11", "pmmud11"],
      ["使用者定義 12", "pmmud12"],
    ],
    [
      ["使用者定義 13", "pmmud13"],
      ["使用者定義 14", "pmmud14"],
      ["使用者定義 15", "pmmud15"],
    ],
  ],
}

const columns: Field[] = [
  ["項次", "pmn02"],
  ["請購單號", "pmn24"],
  ["請購單項次", "pmn25"],
  ["代買性質", "pmn65"],
  ["工單號碼", "pmn41"],
  ["替代碼", "pmn42"],
  ["狀況碼", "pmn16"],
  ["料件編號", "pmn04"],
  ["品名規格", "pmn041"],
  ["規格", "ima021"],
  ["預計到貨日", "pmn34"],
  ["採購量", "pmn20"],
  ["採購單位", "pmn07"],
  ["單價", "pmn31"],
  ["含稅單價", "pmn31t"],
  ["未稅金額", "pmn88"],
  ["含稅金額", "pmn88t"],
  ["原始交貨日", "pmn33"],
  ["原始到庫日", "pmn35"],
  ["最近確認交貨日", "pmn36"],
  ["最後確認到廠日", "pmn37"],
  ["交貨量", "pmn50"],
  ["在驗量", "pmn51"],
  ["入庫量", "pmn53"],
  ["驗退量", "pmn55"],
  ["備註", "pmnud01"],
]
const labels: Record<string, Record<string, string>> = {
  pmm909: { "2": "請購單轉入" },
  pmm02: {
    REG: "一般",
    EXP: "消耗性",
    CAP: "資材性",
    SUB: "廠外加工",
    TRI: "銷售性多角貿易",
    TAP: "採購性多角貿易",
    ICT: "集團調撥",
  },
  pmm18: { Y: "已確認", N: "未確認" },
  pmm25: {
    X: "計劃訂單轉入",
    "0": "開立",
    "1": "已核准",
    "2": "發出採購單",
    "6": "結案",
    "9": "取消",
    S: "送簽",
    R: "退回",
    W: "抽單",
  },
  pmm44: { "1": "可扣抵進貨及費用", "2": "可扣抵固定資產" },
  pmn65: { "1": "一般採購", "2": "代買採購" },
  pmn42: { "0": "不可取替代", "1": "可替代", "2": "已被替代", S: "替代料件" },
  pmn16: {
    X: "計劃工單轉入",
    "0": "開立",
    "1": "已核准",
    "2": "轉成採購單",
    "6": "結案-正常",
    "7": "結案-結長",
    "8": "結案-結短",
    "9": "取消",
  },
}
const flags = new Set(["pmm45", "pmmmksg", "pmm905", "gec07"])
function display(row: Row, key: string, nameKey?: string) {
  const value = row[key]
  if (value == null || value === "") return "—"
  if (key === "pmm43") return `${Number(value).toFixed(4)} %`
  if (key === "pmm42") return Number(value).toFixed(10)
  const raw = String(value).trim()
  if (/^\d{4}-\d\d-\d\dT/.test(raw))
    return raw.slice(0, 10).replaceAll("-", "/")
  const label = labels[key]?.[raw]
  if (label) return `${raw}:${label}`
  return nameKey && row[nameKey] ? `${raw}　${row[nameKey]}` : raw
}

function HeaderTabs({
  groups,
  header,
  title,
}: {
  groups: Groups
  header: Row
  title: string
}) {
  return (
    <Tabs defaultValue={Object.keys(groups)[0]} className="gap-0">
      <TabsList
        aria-label={title}
        className="h-7 rounded-none bg-transparent p-0"
      >
        {Object.keys(groups).map((name) => (
          <TabsTrigger key={name} value={name} className={styles.tab}>
            {name}
          </TabsTrigger>
        ))}
      </TabsList>
      {Object.entries(groups).map(([name, groups]) => (
        <TabsContent value={name} key={name} className={styles.fields}>
          {groups.map((fields) => (
            <dl key={fields[0][1]}>
              {fields.map(([label, key, nameKey]) => {
                const text = display(header, key, nameKey)
                return (
                  <div key={key}>
                    <dt>{label}</dt>
                    <dd title={text}>
                      {flags.has(key) && (text === "Y" || text === "N") ? (
                        <input
                          type="checkbox"
                          aria-label={label}
                          checked={text === "Y"}
                          disabled
                        />
                      ) : (
                        text
                      )}
                    </dd>
                  </div>
                )
              })}
            </dl>
          ))}
        </TabsContent>
      ))}
    </Tabs>
  )
}

function OrderLines({
  header,
  lines,
  initialLine,
}: {
  header: Row
  lines: Line[]
  initialLine: number
}) {
  const [active, setActive] = useState(initialLine)
  const current = lines.find((line) => line.pmn02 === active)
  const initial = useRef<HTMLTableRowElement>(null)
  useEffect(() => {
    initial.current?.scrollIntoView({ block: "nearest", inline: "nearest" })
  }, [])
  return (
    <>
      <div className={styles.grid}>
        <table aria-label="採購單明細">
          <thead>
            <tr>
              {columns.map(([label, key]) => (
                <th key={key} scope="col">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lines.map((line) => (
              <tr
                key={line.pmn02}
                ref={line.pmn02 === initialLine ? initial : undefined}
                aria-selected={active === line.pmn02}
                onClick={() => setActive(line.pmn02)}
              >
                {columns.map(([, key]) => {
                  const text = display(line, key)
                  return (
                    <td
                      key={key}
                      title={text}
                      className={
                        typeof line[key] === "number" ? "text-right" : ""
                      }
                    >
                      {key === "pmn02" ? (
                        <button
                          type="button"
                          aria-label={`選取項次 ${text}`}
                          onClick={() => setActive(line.pmn02)}
                        >
                          {text}
                        </button>
                      ) : (
                        text
                      )}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {!lines.length && <p className="p-3">此採購單沒有明細。</p>}
      </div>
      <footer className={styles.totals}>
        <span>
          總筆數 <b>{lines.length}</b>
        </span>
        <span>
          項次 <b>{current?.pmn02 ?? "—"}</b>
        </span>
        <span>
          預計到貨日 <b>{current ? display(current, "pmn34") : "—"}</b>
        </span>
        <span>
          採購量 <b>{current ? display(current, "pmn20") : "—"}</b>{" "}
          {current?.pmn07}
        </span>
        <span>
          總金額{" "}
          <b>{header.pmm40 == null ? "—" : Number(header.pmm40).toFixed(6)}</b>
        </span>
        <span>
          含稅總金額{" "}
          <b>
            {header.pmm40t == null ? "—" : Number(header.pmm40t).toFixed(6)}
          </b>{" "}
          {header.pmm22}
        </span>
      </footer>
    </>
  )
}

type Props = {
  po: string
  initialLine: number
  orders: string[]
  onNavigate: (po: string) => void
  onClose: () => void
}

export function PurchaseOrderDialog({
  po,
  initialLine,
  orders,
  onNavigate,
  onClose,
}: Props) {
  const index = orders.indexOf(po)
  const previous = orders[index - 1]
  const next = orders[index + 1]
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ["purchase.arrival-calendar", "detail", po],
    queryFn: async () =>
      request<Detail>(OpenAPI, {
        method: "GET",
        url: "/api/v1/page/purchase_arrival-calendar/detail",
        query: { po },
      }),
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: 0,
    gcTime: 0,
  })
  const header = data?.header
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent
        className={styles.dialog}
        onKeyDown={(e) => {
          if (!e.altKey) return
          const target =
            e.key === "ArrowLeft"
              ? previous
              : e.key === "ArrowRight"
                ? next
                : null
          if (e.key === "ArrowLeft" || e.key === "ArrowRight")
            e.preventDefault()
          if (target) onNavigate(target)
        }}
      >
        <DialogHeader className="flex-row flex-wrap items-center justify-between gap-1 border-b border-[#aaa] bg-[#e5edf5] py-1.5 pr-10 pl-3 text-left">
          <div>
            <DialogTitle className="text-sm">採購單明細（apmt540）</DialogTitle>
            <DialogDescription className="text-xs text-[#46596a]">
              {po}　唯讀
            </DialogDescription>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              title="上一張（Alt+←）"
              disabled={!previous}
              onClick={() => onNavigate(previous)}
            >
              <ChevronLeft />
              上一張
            </Button>
            <span aria-live="polite">
              {index + 1} / {orders.length}
            </span>
            <Button
              variant="outline"
              size="sm"
              title="下一張（Alt+→）"
              disabled={!next}
              onClick={() => onNavigate(next)}
            >
              下一張
              <ChevronRight />
            </Button>
          </div>
        </DialogHeader>
        {error ? (
          <div className="p-4" role="alert">
            {error instanceof ApiError && error.status === 404
              ? "採購單不存在或已作廢，請重新查詢月曆。"
              : "無法取得採購單明細。"}
            <Button
              variant="outline"
              className="ml-3"
              disabled={isFetching}
              onClick={() => void refetch()}
            >
              重試
            </Button>
          </div>
        ) : data && header ? (
          <>
            <div className={styles.panels}>
              <HeaderTabs groups={main} header={header} title="採購單資料" />
              <HeaderTabs groups={info} header={header} title="採購條件" />
            </div>
            <OrderLines
              header={header}
              lines={data.lines}
              initialLine={initialLine}
              key={po}
            />
          </>
        ) : (
          <p role="status" className="p-4">
            讀取採購單明細中…
          </p>
        )}
      </DialogContent>
    </Dialog>
  )
}

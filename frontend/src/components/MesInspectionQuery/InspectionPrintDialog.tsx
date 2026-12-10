import { useQuery } from "@tanstack/react-query"
import { Plus, Printer, RotateCcw, Trash2 } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { ApiError, OpenAPI } from "@/client"
import { request } from "@/client/core/request"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import useCustomToast from "@/hooks/useCustomToast"
import printStyles from "./inspection-print.css?inline"
import "./inspection-print.css"

type PrintItem = { no: string; name: string }
type PrintSheet = {
  qc_no: string; inspector: string; inspection_date: string; values: Record<string, string>
  quantity: string; unit: string; nonconformity: string
}
export type InspectionPrintData = {
  lot: string; insp_no: string; insp_name: string; partno: string; part_name: string; specification: string
  version: string; effective_date: string; packaging_date: string; expiry_label: string; expiry_date: string
  document_no: string; reviewer: string; review_date: string; total: string; unit: string
  items: PrintItem[]; sheets: PrintSheet[]; warnings: string[]
}
type ExtraItem = { id: string; title: string; content: string }

function PrintEditor({ data }: { data: InspectionPrintData }) {
  const [selected, setSelected] = useState(() => data.items.map((item) => item.no))
  const [packaging, setPackaging] = useState(data.packaging_date)
  const [expiry, setExpiry] = useState(data.expiry_date)
  const [expiryLabel, setExpiryLabel] = useState(data.expiry_label)
  const [documentNo, setDocumentNo] = useState(data.document_no)
  const [note, setNote] = useState("")
  const [extras, setExtras] = useState<ExtraItem[]>([])
  const [extraTitle, setExtraTitle] = useState("")
  const [extraContent, setExtraContent] = useState("")
  const [printing, setPrinting] = useState(false)
  const paper = useRef<HTMLDivElement>(null)
  const printFrame = useRef<HTMLIFrameElement | null>(null)
  const { showErrorToast } = useCustomToast()
  useEffect(() => () => { printFrame.current?.remove() }, [])
  const items = data.items.filter((item) => selected.includes(item.no))
  const pages = Array.from({ length: Math.ceil(data.sheets.length / 10) }, (_, index) => data.sheets.slice(index * 10, index * 10 + 10))

  function reset() {
    setSelected(data.items.map((item) => item.no)); setPackaging(data.packaging_date)
    setExpiry(data.expiry_date); setExpiryLabel(data.expiry_label); setDocumentNo(data.document_no)
    setNote(""); setExtras([]); setExtraTitle(""); setExtraContent("")
  }

  async function print() {
    if (!paper.current) return
    setPrinting(true)
    printFrame.current?.remove()
    const frame = document.createElement("iframe")
    frame.title = "成品檢驗紀錄表列印"
    frame.style.cssText = "position:fixed;left:-10000px;top:0;width:1122px;height:794px;border:0"
    document.body.appendChild(frame)
    printFrame.current = frame
    try {
      const doc = frame.contentDocument
      const win = frame.contentWindow
      if (!doc || !win) throw new Error("列印視窗無法開啟")
      doc.open(); doc.write("<!doctype html><html lang='zh-Hant'><head></head><body></body></html>"); doc.close()
      doc.title = `成品檢驗紀錄表-${data.lot}-${data.insp_no}`
      doc.body.className = "inspection-print-document"
      const base = doc.createElement("base"); base.href = document.baseURI; doc.head.appendChild(base)
      const style = doc.createElement("style"); style.textContent = printStyles; doc.head.appendChild(style)
      doc.body.appendChild(paper.current.cloneNode(true))
      await doc.fonts.ready
      await Promise.all(Array.from(doc.images).map((img) => img.decode().catch(() => undefined)))
      win.focus(); win.print()
    } catch { showErrorToast("無法開啟列印視窗，請重試") }
    finally { setPrinting(false) }
  }

  return <>
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-b px-5 py-3">
      <Button onClick={() => void print()} disabled={printing || (!items.length && !extras.length)}><Printer className="size-4" />{printing ? "準備列印…" : "列印"}</Button>
      <Button variant="outline" onClick={reset}><RotateCcw className="size-4" />還原資料</Button>
      <span className="text-xs text-muted-foreground">A4 橫向 · 全部 {data.sheets.length} 張 · 每頁最多 10 欄 · 編輯僅供本次列印</span>
    </div>
    <div className="min-h-0 overflow-auto bg-slate-100/70">
      <div className="mx-auto max-w-6xl space-y-3 p-5">
        <p className="text-sm">檢驗單：{data.insp_no}　{data.insp_name}</p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div><span className="mb-1 block text-sm">檢驗項目</span><details className="rounded-md border bg-background px-3 py-2 text-sm">
            <summary className="cursor-pointer">已選 {selected.length}／{data.items.length} 項</summary>
            <div className="mt-2 space-y-2">{data.items.map((item) => <label key={item.no} className="flex items-start gap-2">
              <input type="checkbox" checked={selected.includes(item.no)} onChange={(event) => setSelected((previous) => event.target.checked ? [...previous, item.no] : previous.filter((no) => no !== item.no))} />{item.name}
            </label>)}</div>
          </details></div>
          <label className="text-sm">包裝日期<Input aria-label="包裝日期" type="date" value={packaging} onChange={(event) => setPackaging(event.target.value)} /></label>
          <label className="text-sm">效期標題<select aria-label="效期標題" className="h-9 w-full rounded-md border bg-background px-2" value={expiryLabel} onChange={(event) => setExpiryLabel(event.target.value)}>
            {["保存期限", "製造日期及有效期間", "限期使用期限"].map((label) => <option key={label}>{label}</option>)}
          </select></label>
          <label className="text-sm">效期日期<Input aria-label="效期日期" type="date" value={expiry} onChange={(event) => setExpiry(event.target.value)} /></label>
          <label className="text-sm">文件編號<Input aria-label="文件編號" value={documentNo} maxLength={100} placeholder="請輸入文件編號" onChange={(event) => setDocumentNo(event.target.value)} /></label>
          <label className="text-sm sm:col-span-2 lg:col-span-3">備註<textarea aria-label="備註" className="block min-h-9 w-full rounded-md border bg-background px-3 py-1.5" value={note} maxLength={1000} onChange={(event) => setNote(event.target.value)} /></label>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm">追加項目</span>
          <Input className="w-52" aria-label="追加項目標題" placeholder="標題" value={extraTitle} maxLength={100} onChange={(event) => setExtraTitle(event.target.value)} />
          <Input className="min-w-48 flex-1" aria-label="追加項目內容" placeholder="內容（跨全部檢驗欄顯示）" value={extraContent} maxLength={500} onChange={(event) => setExtraContent(event.target.value)} />
          <Button variant="outline" disabled={!extraTitle.trim()} onClick={() => { setExtras((previous) => [...previous, { id: crypto.randomUUID(), title: extraTitle.trim(), content: extraContent }]); setExtraTitle(""); setExtraContent("") }}><Plus className="size-4" />加入</Button>
        </div>
        {extras.map((extra) => <div key={extra.id} className="flex items-center gap-2 rounded border bg-background p-2 text-sm"><span className="flex-1 break-all">{extra.title}：{extra.content}</span><Button variant="ghost" size="icon" aria-label={`移除追加項目 ${extra.title}`} onClick={() => setExtras((previous) => previous.filter((item) => item.id !== extra.id))}><Trash2 className="size-4" /></Button></div>)}
        {data.warnings.length > 0 && <details className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950" open>
          <summary className="cursor-pointer">資料提醒（原始資料；填寫後僅更新本次預覽）</summary>
          <ul className="mt-1 list-disc space-y-1 pl-5">{data.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
        </details>}
      </div>
      <div className="inspection-preview-scroll"><div ref={paper} className="inspection-print-pages">
        {pages.map((sheets, pageIndex) => <section className="inspection-paper" key={sheets[0].qc_no} aria-label={`列印第 ${pageIndex + 1} 頁`}>
          <header className="inspection-paper-heading"><div className="inspection-company"><img src="/assets/images/mwf-icon.svg" alt="" />美吾華股份有限公司</div><div>成品檢驗紀錄表({pageIndex + 1})</div><div className="inspection-document">{documentNo}</div></header>
          <table className="inspection-meta"><colgroup>{Array.from({ length: 10 }, (_, i) => <col key={i} />)}</colgroup><tbody>
            <tr><th>品名</th><td colSpan={4}>{data.part_name}</td><th>品號</th><td colSpan={2}>{data.partno}</td><th>包裝規格</th><td>{data.specification}</td></tr>
            <tr><th>版次</th><td colSpan={3}>{data.version}</td><th>生效日期</th><td colSpan={3}>{data.effective_date}</td><th>頁次</th><td>{pageIndex + 1}／{pages.length}</td></tr>
            <tr><th>批號</th><td colSpan={2}>{data.lot}</td><th>包裝日期</th><td>{packaging}</td><th>{expiryLabel}</th><td colSpan={2}>{expiry.replaceAll("-", "")}</td><th>抽樣數量</th><td>1 箱/板</td></tr>
          </tbody></table>
          <table className="inspection-results"><colgroup><col style={{ width: "5%" }} /><col style={{ width: "25%" }} />{sheets.map((sheet) => <col key={sheet.qc_no} style={{ width: `${70 / sheets.length}%` }} />)}</colgroup>
            <thead><tr><th rowSpan={2}>檢測項</th><th rowSpan={2}>檢視內容</th><th colSpan={sheets.length}>檢視結果</th></tr><tr>{sheets.map((sheet, index) => <th key={sheet.qc_no} title={sheet.qc_no}>{pageIndex * 10 + index + 1}</th>)}</tr></thead>
            <tbody>{items.map((item, index) => <tr key={item.no}><td>{index + 1}</td><td className="inspection-item-name">{item.name}</td>{sheets.map((sheet) => <td key={sheet.qc_no} title={`${sheet.qc_no}／${item.no}`}>{sheet.values[item.no] ?? ""}</td>)}</tr>)}
              {extras.map((extra, index) => <tr key={extra.id}><td>{items.length + index + 1}</td><td className="inspection-item-name">{extra.title}</td><td colSpan={sheets.length}>{extra.content}</td></tr>)}
              <tr><th colSpan={2}>檢查者</th>{sheets.map((sheet) => <td key={sheet.qc_no}>{sheet.inspector}<br /><span className="inspection-date">{sheet.inspection_date}</span></td>)}</tr>
              <tr><th colSpan={2}>放行數量{data.unit && `(${data.unit})`}</th>{sheets.map((sheet) => <td key={sheet.qc_no}>{sheet.quantity}{!data.unit && sheet.unit ? ` ${sheet.unit}` : ""}</td>)}</tr>
              <tr><th colSpan={2}>放行總數量{data.unit && `(${data.unit})`}</th><td colSpan={sheets.length}>{data.total}</td></tr>
            </tbody></table>
          <table className="inspection-notes"><tbody><tr><th style={{ width: "9%" }}>備註</th><td style={{ width: "41%" }}>{note}</td><th style={{ width: "14%" }}>不符合結果說明<br />與處置方式</th><td>{sheets.filter((sheet) => sheet.nonconformity).map((sheet) => `${pageIndex * 10 + sheets.indexOf(sheet) + 1}. ${sheet.nonconformity}`).join("\n")}</td></tr></tbody></table>
          <div className="inspection-reviewer">審查者：{data.reviewer}　{data.review_date}</div>
          <footer>填表說明：檢查者依檢視內容進行檢視，若符合者則於檢視結果欄位以「√」表示，不符合者以「×」表示，並填寫於不符合結果說明與處置方式之欄位，並通知主管。</footer>
        </section>)}
      </div></div>
    </div>
  </>
}

export function InspectionPrintDialog({ lot, inspSid, onClose }: { lot: string; inspSid: string; onClose: () => void }) {
  const result = useQuery({ queryKey: ["mes-inspection-print", lot, inspSid], staleTime: 0, retry: false,
    refetchOnWindowFocus: false, refetchOnReconnect: false,
    queryFn: () => request<InspectionPrintData>(OpenAPI, { method: "GET", url: "/api/v1/page/mes_inspection-query/report/print", query: { lot, insp_sid: inspSid } }) })
  const errorBody = result.error instanceof ApiError ? result.error.body : null
  const detail = errorBody && typeof errorBody === "object" && "detail" in errorBody ? errorBody.detail : null
  return <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
    <DialogContent className="inspection-print-dialog flex h-[94dvh] w-[96vw] max-w-none flex-col gap-0 overflow-hidden p-0 sm:max-w-none">
      <DialogHeader className="shrink-0 bg-teal-700 px-5 py-4 text-left text-white"><DialogTitle>檢驗單列印預覽 · {lot}</DialogTitle><DialogDescription className="sr-only">成品檢驗紀錄表，可調整本次列印內容，資料不會寫回 MES。</DialogDescription></DialogHeader>
      {result.isPending || result.isFetching ? <p role="status" className="p-8">正在讀取全部檢驗單與套表資料…</p> : result.isError ? <div role="alert" className="space-y-3 p-8"><p>{typeof detail === "string" ? detail : "套表資料讀取失敗，請重試。"}</p><Button onClick={() => void result.refetch()}>重試</Button></div> : <PrintEditor key={`${lot}:${inspSid}:${result.dataUpdatedAt}`} data={result.data} />}
    </DialogContent>
  </Dialog>
}

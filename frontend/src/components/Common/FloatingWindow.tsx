import { Maximize2, Minimize2, X } from "lucide-react"
import { type KeyboardEvent, type PointerEvent, type ReactNode, useEffect, useId, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { Button } from "@/components/ui/button"

type Rect = { x: number; y: number; width: number; height: number }
type Direction = "move" | "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw"
const handles: { direction: Exclude<Direction, "move">; label: string; style: string }[] = [
  { direction: "n", label: "上", style: "-top-1 left-3 right-3 h-2 cursor-ns-resize" },
  { direction: "s", label: "下", style: "-bottom-1 left-3 right-3 h-2 cursor-ns-resize" },
  { direction: "e", label: "右", style: "-right-1 top-3 bottom-3 w-2 cursor-ew-resize" },
  { direction: "w", label: "左", style: "-left-1 top-3 bottom-3 w-2 cursor-ew-resize" },
  { direction: "ne", label: "右上", style: "-top-1 -right-1 size-3 cursor-nesw-resize" },
  { direction: "nw", label: "左上", style: "-top-1 -left-1 size-3 cursor-nwse-resize" },
  { direction: "se", label: "右下", style: "-bottom-1 -right-1 size-3 cursor-nwse-resize" },
  { direction: "sw", label: "左下", style: "-bottom-1 -left-1 size-3 cursor-nesw-resize" },
]

// 確保整個視窗可見；窄螢幕的最小尺寸以實際視口為上限。
function clampRect(rect: Rect): Rect {
  const width = Math.min(window.innerWidth - 16, Math.max(560, rect.width))
  const height = Math.min(window.innerHeight - 16, Math.max(320, rect.height))
  return { width, height, x: Math.max(8, Math.min(rect.x, window.innerWidth - width - 8)), y: Math.max(8, Math.min(rect.y, window.innerHeight - height - 8)) }
}

// 初次以視口中央開啟，保留周圍可操作的查詢區域。
function initialRect(): Rect {
  const width = Math.min(1100, window.innerWidth * 0.8)
  const height = Math.min(620, window.innerHeight * 0.7)
  return clampRect({ x: (window.innerWidth - width) / 2, y: (window.innerHeight - height) / 2, width, height })
}

// 拖曳或鍵盤操作的共同幾何計算，固定被縮放邊緣的對側位置。
function changeRect(start: Rect, direction: Direction, dx: number, dy: number): Rect {
  if (direction === "move") return clampRect({ ...start, x: start.x + dx, y: start.y + dy })
  const minWidth = Math.min(560, window.innerWidth - 16)
  const minHeight = Math.min(320, window.innerHeight - 16)
  let { x, y, width, height } = start
  if (direction.includes("e")) width = Math.min(window.innerWidth - x - 8, Math.max(minWidth, width + dx))
  if (direction.includes("s")) height = Math.min(window.innerHeight - y - 8, Math.max(minHeight, height + dy))
  if (direction.includes("w")) {
    x = Math.max(8, Math.min(start.x + dx, start.x + start.width - minWidth))
    width = start.x + start.width - x
  }
  if (direction.includes("n")) {
    y = Math.max(8, Math.min(start.y + dy, start.y + start.height - minHeight))
    height = start.y + start.height - y
  }
  return { x, y, width, height }
}

// 無遮罩與焦點鎖定的單一浮動視窗，原生 Pointer Events 支援滑鼠與觸控。
export function FloatingWindow({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  const titleId = useId()
  const hintId = useId()
  const [rect, setRect] = useState(initialRect)
  const [maximized, setMaximized] = useState(false)
  const active = useRef<{ pointerId: number; x: number; y: number; rect: Rect; direction: Direction } | null>(null)
  const windowRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const previous = document.activeElement
    windowRef.current?.focus({ preventScroll: true })
    // 只有焦點仍在此視窗內時才還給原觸發者，避免搶走背景操作焦點。
    return () => {
      if ((windowRef.current?.contains(document.activeElement) || document.activeElement === document.body) && previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true })
    }
  }, [])

  useEffect(() => {
    // 視口縮小或螢幕旋轉時保持視窗與還原位置可見。
    function resize() { setRect((current) => clampRect(current)) }
    window.addEventListener("resize", resize)
    return () => window.removeEventListener("resize", resize)
  }, [])

  // 捕捉指標直到放開，避免拖曳離開標題或邊框時中斷。
  function startPointer(event: PointerEvent<HTMLElement>, direction: Direction) {
    if (maximized || event.button !== 0) return
    event.preventDefault()
    event.currentTarget.focus({ preventScroll: true })
    event.currentTarget.setPointerCapture(event.pointerId)
    active.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, rect, direction }
  }

  // 僅處理目前捕捉的指標，位置以拖曳開始時為基準。
  function movePointer(event: PointerEvent<HTMLElement>) {
    const start = active.current
    if (!start || start.pointerId !== event.pointerId) return
    setRect(changeRect(start.rect, start.direction, event.clientX - start.x, event.clientY - start.y))
  }

  // 放開或取消拖曳後釋放指標，不在背景留下移動監聽器。
  function stopPointer(event: PointerEvent<HTMLElement>) {
    if (active.current?.pointerId !== event.pointerId) return
    active.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
  }

  // 標題或縮放控制項可用方向鍵操作，Shift 加大步距。
  function keyMove(event: KeyboardEvent<HTMLElement>, direction: Direction) {
    if (maximized || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return
    event.preventDefault()
    const step = event.shiftKey ? 40 : 10
    const dx = event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0
    const dy = event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0
    setRect((current) => changeRect(current, direction, dx, dy))
  }

  return createPortal(
    <div ref={windowRef} role="dialog" aria-modal="false" aria-labelledby={titleId}
      aria-describedby={hintId} tabIndex={-1} data-testid="floating-window"
      className="fixed z-40 flex flex-col rounded-md border bg-background shadow-2xl outline-none"
      style={maximized ? { inset: 8 } : { left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
      onKeyDown={(event) => { if (event.key === "Escape" && !event.defaultPrevented) { event.stopPropagation(); onClose() } }}>
      <header className="flex shrink-0 items-center gap-2 rounded-t-md border-b bg-muted px-3 py-2">
        <button type="button" id={titleId} aria-describedby={hintId}
          className={`min-w-0 flex-1 touch-none select-none truncate text-left text-sm font-medium focus-visible:outline-2 ${maximized ? "cursor-default" : "cursor-move"}`}
          onPointerDown={(event) => startPointer(event, "move")} onPointerMove={movePointer}
          onPointerUp={stopPointer} onPointerCancel={stopPointer} onLostPointerCapture={() => { active.current = null }}
          onKeyDown={(event) => keyMove(event, "move")}>{title}</button>
        <Button type="button" variant="ghost" size="icon" className="size-7"
          aria-label={maximized ? "還原視窗" : "最大化視窗"} title={maximized ? "還原" : "最大化"}
          onClick={() => setMaximized((current) => !current)}>
          {maximized ? <Minimize2 /> : <Maximize2 />}
        </Button>
        <Button type="button" variant="ghost" size="icon" className="size-7" aria-label="關閉明細視窗" title="關閉" onClick={onClose}><X /></Button>
      </header>
      <p id={hintId} className="sr-only">可拖曳標題與邊框，或聚焦後以方向鍵移動及調整大小。視窗外仍可操作；Escape 關閉。</p>
      <div className="flex min-h-0 flex-1 flex-col overflow-auto p-3">{children}</div>
      {!maximized && handles.map(({ direction, label, style }) => (
        <button key={direction} type="button" aria-label={`調整視窗大小：${label}`} title={`拖曳${label}邊框調整大小`}
          className={`absolute touch-none rounded-sm focus-visible:bg-primary/30 focus-visible:outline-2 ${style}`}
          onPointerDown={(event) => startPointer(event, direction)} onPointerMove={movePointer}
          onPointerUp={stopPointer} onPointerCancel={stopPointer} onLostPointerCapture={() => { active.current = null }}
          onKeyDown={(event) => keyMove(event, direction)} />
      ))}
    </div>, document.body,
  )
}

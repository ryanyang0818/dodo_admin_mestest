import { ChevronsRight, X } from "lucide-react"
import {
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useRef,
  useState,
} from "react"

import { Button } from "@/components/ui/button"

const DEFAULT_WIDTH = 800
const MIN_WIDTH = 560
// 拖到最寬時左側仍保留的空間
const MIN_GAP = 80

// 右側滑出面板：無遮罩、可拖拉寬度；高度避開上方 Header 與下方 Footer
export function SlidePanel({
  title,
  onClose,
  children,
}: {
  title: string
  onClose: () => void
  children: ReactNode
}) {
  const [width, setWidth] = useState(DEFAULT_WIDTH)
  const [shown, setShown] = useState(false)
  const drag = useRef<{ startX: number; startWidth: number } | null>(null)

  useEffect(() => {
    const id = requestAnimationFrame(() => setShown(true))
    return () => cancelAnimationFrame(id)
  }, [])

  // Esc 關閉；對話框或選單已處理的 Esc 不重複關閉面板
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) onClose()
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [onClose])

  const endDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    event.currentTarget.releasePointerCapture(event.pointerId)
    drag.current = null
  }

  return (
    <aside
      aria-label={title}
      className="fixed right-0 z-30 flex max-w-full border-l bg-background shadow-xl transition-transform duration-200 ease-out"
      style={{
        top: "calc(var(--app-menu-layout-height, 0px) + var(--user-header-layout-height, 0px))",
        bottom: "var(--app-footer-layout-height, 0px)",
        width,
        transform: shown ? "translateX(0)" : "translateX(100%)",
      }}
    >
      <button
        type="button"
        aria-label="拖曳調整面板寬度"
        className="w-2 shrink-0 cursor-col-resize touch-none border-0 bg-transparent p-0 hover:bg-primary/20 active:bg-primary/30"
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId)
          drag.current = { startX: event.clientX, startWidth: width }
        }}
        onPointerMove={(event) => {
          if (!drag.current) return
          const next =
            drag.current.startWidth + drag.current.startX - event.clientX
          setWidth(
            Math.max(MIN_WIDTH, Math.min(window.innerWidth - MIN_GAP, next)),
          )
        }}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-9 shrink-0 items-center gap-2 border-b bg-muted/40 px-2">
          <h2 className="flex-1 px-2 text-sm font-semibold">{title}</h2>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7"
            aria-label="收合面板至最小寬度"
            onClick={() => setWidth(MIN_WIDTH)}
          >
            <ChevronsRight className="size-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7"
            aria-label="關閉"
            onClick={onClose}
          >
            <X className="size-4" />
          </Button>
        </div>
        {children}
      </div>
    </aside>
  )
}

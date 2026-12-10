import { useQueryClient } from "@tanstack/react-query"
import { useId, useRef, useState } from "react"
import { WoTrackingService } from "@/client"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { isLoggedIn } from "@/hooks/useAuth"
import useCustomToast from "@/hooks/useCustomToast"

export function SaveTrackingDialog({
  workOrders,
  onClose,
}: {
  workOrders: string[] | null
  onClose: () => void
}) {
  const nameId = useId()
  const [name, setName] = useState("")
  const [note, setNote] = useState("")
  const [saving, setSaving] = useState(false)
  const busy = useRef(false)
  const toast = useCustomToast()
  const queryClient = useQueryClient()
  return (
    <Dialog
      open={workOrders !== null}
      onOpenChange={(open) => {
        if (!open && !busy.current) onClose()
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>保存為追蹤清單</DialogTitle>
          <DialogDescription>
            保存已選的 {workOrders?.length ?? 0}{" "}
            張工單；不保存查詢條件。每份最多 10000 張。
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={async (event) => {
            event.preventDefault()
            if (busy.current || !workOrders?.length || !name.trim()) return
            if (!isLoggedIn()) {
              toast.showErrorToast("請先登入後再保存清單。")
              return
            }
            busy.current = true
            setSaving(true)
            try {
              const result = await WoTrackingService.saveTrackingList({
                requestBody: {
                  name: name.trim(),
                  note: note.trim() || null,
                  work_orders: workOrders,
                },
              })
              toast.showSuccessToast(
                `已保存「${result.name}」，共 ${result.count} 張工單`,
              )
              void queryClient.invalidateQueries({ queryKey: ["wo-tracking"] })
              onClose()
            } catch {
              toast.showErrorToast("保存失敗，請確認登入狀態或稍後重試。")
            } finally {
              busy.current = false
              setSaving(false)
            }
          }}
        >
          <label htmlFor={nameId} className="grid gap-1 text-sm">
            清單名稱
            <Input
              id={nameId}
              autoFocus
              required
              maxLength={100}
              value={name}
              disabled={saving}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className="grid gap-1 text-sm">
            備註（選填）
            <textarea
              className="min-h-20 rounded-md border p-2"
              maxLength={1000}
              value={note}
              disabled={saving}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          {!isLoggedIn() && (
            <p className="text-sm text-muted-foreground">
              保存清單需要登入，查詢與勾選不受影響。
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={onClose}
            >
              取消
            </Button>
            <Button
              type="submit"
              disabled={
                saving ||
                !isLoggedIn() ||
                !name.trim() ||
                !workOrders?.length ||
                workOrders.length > 10000
              }
            >
              {saving ? "保存中…" : "保存"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

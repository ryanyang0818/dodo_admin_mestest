import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ChevronLeft, ChevronRight, MoreVertical } from "lucide-react"
import { useEffect, useId, useState } from "react"
import { type TrackingSummary, WoTrackingService } from "@/client"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { isLoggedIn } from "@/hooks/useAuth"
import useCustomToast from "@/hooks/useCustomToast"
import { handleError } from "@/utils"
import { woError } from "./format"
import { TrackingOrdersTable } from "./TrackingOrdersTable"

const KEY = "wo-tracking"
// 與後端 ROWS_PER_PAGE 相同
const ROWS_PER_PAGE = 100

const formatTime = (value: string) => new Date(value).toLocaleString("zh-TW")

// 所有寫入成功後重新讀取清單與明細
function useTrackingMutation<T>(
  mutationFn: (variables: T) => PromiseLike<unknown>,
  onDone: () => void,
) {
  const queryClient = useQueryClient()
  const { showErrorToast } = useCustomToast()
  return useMutation({
    mutationFn: async (variables: T) => mutationFn(variables),
    onSuccess: () => {
      onDone()
      return queryClient.invalidateQueries({ queryKey: [KEY] })
    },
    onError: handleError.bind(showErrorToast),
  })
}

export function TrackingPanel({
  selectedOrders,
}: {
  selectedOrders: Set<string>
}) {
  if (!isLoggedIn())
    return (
      <p className="p-4 text-sm text-muted-foreground">
        追蹤清單需要登入後使用，查詢與勾選不受影響。
      </p>
    )
  return <TrackingBoard selectedOrders={selectedOrders} />
}

function TrackingBoard({ selectedOrders }: { selectedOrders: Set<string> }) {
  const [wo, setWo] = useState("")
  const [name, setName] = useState("")
  const [mine, setMine] = useState(false)
  const [search, setSearch] = useState({ wo: "", name: "" })
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [viewing, setViewing] = useState<string | null>(null)
  const [renaming, setRenaming] = useState<TrackingSummary | null>(null)

  // 停止輸入後才查詢
  useEffect(() => {
    const id = window.setTimeout(
      () => setSearch({ wo: wo.trim(), name: name.trim() }),
      300,
    )
    return () => window.clearTimeout(id)
  }, [wo, name])

  const lists = useQuery({
    queryKey: [KEY, "list", search, mine],
    queryFn: () => WoTrackingService.readTrackingLists({ ...search, mine }),
    retry: false,
  })
  const setStatus = useTrackingMutation(
    (body: { ids: string[]; voided: boolean }) =>
      WoTrackingService.setTrackingStatus({ requestBody: body }),
    () => setPicked(new Set()),
  )

  if (viewing)
    return (
      <TrackingDetailView
        listId={viewing}
        selectedOrders={selectedOrders}
        onBack={() => setViewing(null)}
      />
    )

  const active = lists.data?.filter((item) => !item.voided_at) ?? []
  const voided = lists.data?.filter((item) => item.voided_at) ?? []
  const pickedIn = (items: TrackingSummary[]) =>
    items.filter((item) => picked.has(item.id)).map((item) => item.id)
  const toVoid = pickedIn(active)
  const toRestore = pickedIn(voided)

  const column = (title: string, items: TrackingSummary[]) => (
    <div className="flex min-h-0 min-w-0 flex-col gap-2">
      <h3 className="text-sm font-medium">
        {title}（{items.length}）
      </h3>
      <ul className="flex flex-1 flex-col gap-2 overflow-y-auto rounded-md border p-2">
        {items.map((item) => (
          <li
            key={item.id}
            className={`flex items-start rounded-md border ${
              picked.has(item.id) ? "border-primary bg-primary/10" : ""
            }`}
          >
            {/* 不用 disabled：唯讀清單仍要能 HOVER 看備註、雙擊查看工單 */}
            <button
              type="button"
              className={`min-w-0 flex-1 select-none p-2 text-left ${
                item.can_edit ? "" : "cursor-default"
              }`}
              aria-pressed={picked.has(item.id)}
              title={[
                item.note,
                !item.can_edit && "只有建立者或管理員可以移動",
                "雙擊查看工單",
              ]
                .filter(Boolean)
                .join("\n")}
              onClick={() => {
                if (!item.can_edit) return
                setPicked((current) => {
                  const next = new Set(current)
                  if (!next.delete(item.id)) next.add(item.id)
                  return next
                })
              }}
              onDoubleClick={() => setViewing(item.id)}
            >
              <span className="block break-words text-sm font-medium">
                {item.name}
              </span>
              <span className="block text-xs text-muted-foreground">
                {item.owner_name}・{formatTime(item.created_at)}・{item.count}{" "}
                張
              </span>
            </button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="m-1 size-7 shrink-0"
                  aria-label={`${item.name} 的更多操作`}
                >
                  <MoreVertical className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => setViewing(item.id)}>
                  查看工單
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={!item.can_edit || Boolean(item.voided_at)}
                  onSelect={() => setRenaming(item)}
                >
                  修改名稱／備註
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </li>
        ))}
        {lists.isSuccess && !items.length && (
          <li className="text-sm text-muted-foreground">沒有符合的清單</li>
        )}
      </ul>
    </div>
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 p-3">
      <div className="flex flex-wrap items-center gap-3">
        <Input
          aria-label="清單名稱搜尋"
          placeholder="清單名稱搜尋"
          className="h-8 w-48"
          maxLength={100}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <Input
          aria-label="工單搜尋"
          placeholder="工單搜尋"
          className="h-8 w-48"
          maxLength={50}
          value={wo}
          onChange={(event) => setWo(event.target.value)}
        />
        <label className="flex items-center gap-1 text-sm">
          <input
            type="checkbox"
            className="size-4"
            checked={mine}
            onChange={(event) => setMine(event.target.checked)}
          />
          只看自己的
        </label>
      </div>
      {lists.isPending && <p role="status">載入清單中…</p>}
      {lists.isError && (
        <p role="alert" className="text-sm text-destructive">
          清單載入失敗。
          <button
            type="button"
            className="underline"
            onClick={() => void lists.refetch()}
          >
            重新載入
          </button>
        </p>
      )}
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] grid-rows-[minmax(0,1fr)] gap-2">
        {column("生效中", active)}
        <div className="flex flex-col justify-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="size-8"
            aria-label="作廢選取的清單"
            title="作廢選取的清單"
            disabled={!toVoid.length || setStatus.isPending}
            onClick={() => setStatus.mutate({ ids: toVoid, voided: true })}
          >
            <ChevronRight className="size-4" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="size-8"
            aria-label="恢復選取的清單"
            title="恢復選取的清單"
            disabled={!toRestore.length || setStatus.isPending}
            onClick={() => setStatus.mutate({ ids: toRestore, voided: false })}
          >
            <ChevronLeft className="size-4" />
          </Button>
        </div>
        {column("作廢中", voided)}
      </div>
      {renaming && (
        <RenameDialog list={renaming} onClose={() => setRenaming(null)} />
      )}
    </div>
  )
}

function RenameDialog({
  list,
  onClose,
}: {
  list: TrackingSummary
  onClose: () => void
}) {
  const nameId = useId()
  const [name, setName] = useState(list.name)
  const [note, setNote] = useState(list.note ?? "")
  const rename = useTrackingMutation(
    () =>
      WoTrackingService.renameTrackingList({
        listId: list.id,
        requestBody: { name: name.trim(), note: note.trim() || null },
      }),
    onClose,
  )
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>修改名稱／備註</DialogTitle>
          <DialogDescription>只修改清單資料，不影響工單。</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault()
            if (name.trim() && !rename.isPending) rename.mutate(undefined)
          }}
        >
          <label htmlFor={nameId} className="grid gap-1 text-sm">
            清單名稱
            <Input
              id={nameId}
              required
              maxLength={100}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <label className="grid gap-1 text-sm">
            備註（選填）
            <textarea
              className="min-h-20 rounded-md border p-2"
              maxLength={1000}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              取消
            </Button>
            <Button type="submit" disabled={!name.trim() || rename.isPending}>
              儲存
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function TrackingDetailView({
  listId,
  selectedOrders,
  onBack,
}: {
  listId: string
  selectedOrders: Set<string>
  onBack: () => void
}) {
  const toast = useCustomToast()
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const detail = useQuery({
    queryKey: [KEY, "detail", listId],
    queryFn: () => WoTrackingService.readTrackingList({ listId }),
    retry: false,
  })
  const add = useTrackingMutation(
    async (orders: string[]) => {
      const count = await WoTrackingService.addTrackingItems({
        listId,
        requestBody: { work_orders: orders },
      })
      toast.showSuccessToast(`已加入 ${count} 張工單`)
    },
    () => {},
  )
  const remove = useTrackingMutation(
    (orders: string[]) =>
      WoTrackingService.removeTrackingItems({
        listId,
        requestBody: { work_orders: orders },
      }),
    () => setChecked(new Set()),
  )
  const [page, setPage] = useState(1)
  const data = detail.data
  const pages = Math.max(1, Math.ceil((data?.count ?? 0) / ROWS_PER_PAGE))
  const current = Math.min(page, pages)
  const pageOrders =
    data?.work_orders.slice(
      (current - 1) * ROWS_PER_PAGE,
      current * ROWS_PER_PAGE,
    ) ?? []
  const rows = useQuery({
    queryKey: [KEY, "rows", listId, current, pageOrders],
    queryFn: () =>
      WoTrackingService.readTrackingRows({ listId, page: current }),
    enabled: pageOrders.length > 0,
    retry: false,
  })
  // ERP 資料未到或查詢失敗時仍列出工單編號
  const erp = new Map(rows.data?.map((row) => [row.wo, row]))
  const editable = Boolean(data?.can_edit && !data.voided_at)
  const busy = add.isPending || remove.isPending

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 p-3 text-sm">
      <div>
        <Button type="button" variant="ghost" size="sm" onClick={onBack}>
          <ChevronLeft className="size-4" />
          返回清單
        </Button>
      </div>
      {detail.isPending && <p role="status">載入工單中…</p>}
      {detail.isError && (
        <p role="alert" className="text-destructive">
          清單明細載入失敗。
        </p>
      )}
      {data && (
        <>
          <div>
            <h3 className="break-words font-semibold">
              {data.name}
              {data.voided_at && "（已作廢）"}
            </h3>
            <p className="text-xs text-muted-foreground">
              {data.owner_name}・{formatTime(data.created_at)}・{data.count} 張
            </p>
            {data.note && (
              <p className="mt-1 whitespace-pre-wrap break-words">
                {data.note}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              disabled={!editable || !selectedOrders.size || busy}
              onClick={() => add.mutate([...selectedOrders])}
            >
              加入目前勾選的 {selectedOrders.size} 張
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!editable || !checked.size || busy}
              onClick={() => remove.mutate([...checked])}
            >
              移除勾選的 {checked.size} 張
            </Button>
            {!editable && (
              <span className="text-xs text-muted-foreground">
                {data.voided_at
                  ? "清單已作廢，恢復生效後才能修改。"
                  : "只有建立者或管理員可以修改。"}
              </span>
            )}
          </div>
          {rows.isFetching && <p role="status">工單資料查詢中…</p>}
          {rows.isError && (
            <p role="alert" className="text-destructive">
              {woError(rows.error)}
              <button
                type="button"
                className="underline"
                onClick={() => void rows.refetch()}
              >
                重新載入
              </button>
            </p>
          )}
          <TrackingOrdersTable
            rows={pageOrders.map((wo) => erp.get(wo) ?? { wo })}
            checked={checked}
            disabled={!editable || busy}
            onCheck={(orders, value) =>
              setChecked((previous) => {
                const next = new Set(previous)
                for (const order of orders) {
                  if (value) next.add(order)
                  else next.delete(order)
                }
                return next
              })
            }
          />
          {pages > 1 && (
            <div className="flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={current === 1}
                onClick={() => setPage(current - 1)}
              >
                上一頁
              </Button>
              <span>
                {current} / {pages}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={current === pages}
                onClick={() => setPage(current + 1)}
              >
                下一頁
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  )
}

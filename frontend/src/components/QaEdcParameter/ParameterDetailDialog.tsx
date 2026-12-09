import { useQuery } from "@tanstack/react-query"
import {
  PageQaEdcParameterService as Api,
  ApiError,
  type QaEdcParameterListRow,
} from "@/client"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  dodoReportConfig as config,
  type QaEdcParameterFieldKey,
} from "./dodo-report.config"
import { parameterText } from "./format"

// 明細不含清單才有的彙總欄位。
type DetailKey = Exclude<QaEdcParameterFieldKey, "reference_count">

const basicFields: DetailKey[] = [
  "para_no",
  "parameter",
  "datatype",
  "unit",
  "must_input",
]
const limitFields: DetailKey[] = ["usl", "ucl", "tl", "lcl", "lsl"]

// 以緊密的標籤與唯讀內容呈現，可選取複製但不能編輯。
function DetailField({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid grid-cols-[7rem_minmax(0,1fr)] items-start gap-2">
      <dt className="py-1.5 text-right text-muted-foreground">{label}</dt>
      <dd className="min-h-8 whitespace-pre-wrap break-words rounded border bg-muted/40 px-2 py-1.5">
        {value}
      </dd>
    </div>
  )
}

// 僅於使用者開啟視窗時依主鍵讀取明細，排除儲存、刪除與啟用切換。
export function ParameterDetailDialog({
  row,
  onClose,
}: {
  row: QaEdcParameterListRow | null
  onClose: () => void
}) {
  const detail = useQuery({
    queryKey: [config.reportKey, "detail", row?.edc_para_sid],
    queryFn: () =>
      Api.readQaEdcParameterDetail({ parameterId: row!.edc_para_sid }),
    enabled: Boolean(row),
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    gcTime: 0,
  })
  const data = detail.data
  return (
    <Dialog
      open={Boolean(row)}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent className="max-h-[85vh] overflow-y-auto p-4 sm:max-w-5xl">
        <DialogHeader className="gap-1 border-b pb-2">
          <DialogTitle className="text-base">工程參數明細</DialogTitle>
          <DialogDescription className="text-xs">
            {row?.para_no} · 唯讀檢視
          </DialogDescription>
        </DialogHeader>
        {detail.isFetching ? (
          <p role="status" className="py-6 text-center text-sm">
            載入中…
          </p>
        ) : detail.isError ? (
          <div className="space-y-2 text-sm">
            <p role="alert">
              {detail.error instanceof ApiError && detail.error.status === 404
                ? "找不到此工程參數。"
                : "明細載入失敗，請重試。"}
            </p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => detail.refetch()}
            >
              重新載入
            </Button>
          </div>
        ) : (
          data && (
            <div className="grid gap-x-6 gap-y-2 text-xs md:grid-cols-2">
              <dl className="space-y-2">
                {basicFields.map((key) => (
                  <DetailField
                    key={key}
                    label={config.fields[key].label}
                    value={parameterText(key, data[key])}
                  />
                ))}
                <DetailField
                  label="資料庫欄位名稱"
                  value={data.db_column_name ?? ""}
                />
                <DetailField label="資料表名稱" value={data.db_table ?? ""} />
              </dl>
              <dl className="space-y-2" data-testid="parameter-limits">
                {limitFields.map((key) => (
                  <DetailField
                    key={key}
                    label={config.fields[key].label}
                    value={parameterText(key, data[key])}
                  />
                ))}
              </dl>
              <dl className="md:col-span-2">
                <DetailField label="說明" value={data.description ?? ""} />
              </dl>
            </div>
          )
        )}
      </DialogContent>
    </Dialog>
  )
}

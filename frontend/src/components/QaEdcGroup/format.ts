import { ApiError } from "@/client"
import { dodoReportConfig as config, type QaEdcGroupFieldKey } from "./dodo-report.config"

// 版本狀態保留未知代碼，已知值轉為中文。
export function versionState(value: unknown): string {
  const raw = value == null ? "" : String(value)
  return ({ Enable: "啟用", Disable: "停用", Initial: "初始" } as Record<string, string>)[raw] ?? (raw || "—")
}

// 規格數值只移除多餘尾零，不轉浮點數；文字目標值原樣保留。
export function displayValue(value: unknown, numeric = false): string {
  if (value == null || value === "") return "—"
  const raw = String(value)
  return numeric && raw.includes(".") ? raw.replace(/0+$/, "").replace(/\.$/, "") : raw
}

// 主表與摘要匯出使用同一組顯示規則。
export function groupText(key: QaEdcGroupFieldKey, value: unknown): string {
  return key === "version_state" ? versionState(value) : displayValue(value, config.fields[key].format === "number")
}

export const detailFields = [
  { key: "item_seq", label: "順序", numeric: true },
  { key: "para_no", label: "工程參數編號", numeric: false },
  { key: "parameter", label: "工程參數名稱", numeric: false },
  { key: "datatype", label: "資料型態", numeric: false },
  { key: "must_input", label: "必填", numeric: false },
  { key: "tl", label: "目標值", numeric: false },
  { key: "usl", label: "規格上限", numeric: true },
  { key: "ucl", label: "控制上限", numeric: true },
  { key: "lcl", label: "控制下限", numeric: true },
  { key: "lsl", label: "規格下限", numeric: true },
] as const

// 明細與 Excel 共用型態、必填及規格顯示。
export function detailText(field: (typeof detailFields)[number], value: unknown): string {
  const raw = displayValue(value, field.numeric)
  if (field.key === "datatype") return ({ S: "字串", N: "數值", B: "布林" } as Record<string, string>)[raw] ?? raw
  if (field.key === "must_input") return ({ T: "是", F: "否" } as Record<string, string>)[raw] ?? raw
  return raw
}

// 僅顯示 API 已處理的業務訊息，不直接輸出底層錯誤或連線資訊。
export function reportError(error: unknown): string {
  const body = error instanceof ApiError ? (error.body as { detail?: unknown } | undefined) : undefined
  return typeof body?.detail === "string" ? body.detail : "查詢失敗，請稍後重試。"
}

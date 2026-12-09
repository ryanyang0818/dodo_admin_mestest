import type { QaEdcParameterListRow, QaEdcParameterReference } from "@/client"
import {
  dodoReportConfig as config,
  type QaEdcParameterFieldKey,
} from "./dodo-report.config"

// 將代碼轉成畫面與 Excel 共用文字，空值留白且保留目標值原文。
export function parameterText(
  key: QaEdcParameterFieldKey,
  value: unknown,
): string {
  if (value == null || value === "") return config.fields[key].emptyText
  const raw = String(value)
  if (key === "datatype")
    return (
      ({ S: "字串", N: "數值", B: "布林" } as Record<string, string>)[raw] ??
      raw
    )
  if (key === "enable_flag")
    return ({ T: "啟用", F: "停用" } as Record<string, string>)[raw] ?? raw
  if (key === "must_input")
    return ({ T: "是", F: "否" } as Record<string, string>)[raw] ?? raw
  if (config.fields[key].format === "number" && raw.includes("."))
    return raw.replace(/0+$/, "").replace(/\.$/, "")
  return raw
}

// 以固定四位小數整數比較 MES numeric(18,4)，避免浮點誤差改變排序。
export function compareParameterNumbers(a: unknown, b: unknown): number {
  if (a == null) return b == null ? 0 : -1
  if (b == null) return 1
  const scaled = (value: unknown) => {
    const raw = String(value)
    const [whole, fraction = ""] = raw.replace(/^-/, "").split(".")
    return (
      BigInt(`${whole}${fraction.padEnd(4, "0")}`) *
      (raw.startsWith("-") ? -1n : 1n)
    )
  }
  const left = scaled(a)
  const right = scaled(b)
  return left < right ? -1 : left > right ? 1 : 0
}

// 引用清單的欄位定義，畫面表格與 Excel 共用。
export const comparedFields = [
  "datatype",
  "tl",
  "usl",
  "ucl",
  "lcl",
  "lsl",
] as const

export const referenceHeaders = [
  "群組編號",
  "群組名稱",
  "版本",
  "預設版本",
  "版本狀態",
  "順序",
  ...comparedFields.map((key) => config.fields[key].label),
]

// 一列引用的顯示值，以及版本設定是否與主檔顯示文字不同。
export function referenceValues(
  reference: QaEdcParameterReference,
  master: QaEdcParameterListRow,
) {
  return {
    plain: [
      reference.edc_no,
      reference.edc_name,
      reference.version,
      reference.is_default ? "是" : "否",
      reference.version_state,
      reference.item_seq ?? "",
    ],
    compared: comparedFields.map((key) => {
      const value = parameterText(key, reference[key])
      const masterValue = parameterText(key, master[key])
      return { key, value, masterValue, differs: value !== masterValue }
    }),
  }
}

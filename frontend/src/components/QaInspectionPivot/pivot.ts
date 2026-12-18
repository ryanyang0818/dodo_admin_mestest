import type { QaPivotRow } from "@/client"

export const VERDICTS = [
  ["T", "合格"],
  ["F", "不合格"],
  ["pending", "待判定"],
  ["R", "判定退回"],
] as const
export type Verdict = (typeof VERDICTS)[number][0]
const VERDICT_LABEL = Object.fromEntries(VERDICTS) as Record<string, string>
const VERDICT_ORDER = VERDICTS.map(([, label]) => label) as string[]

export type Zone = "list" | "rows" | "columns" | "data"
export type SortDir = "asc" | "desc"
export type DimField = {
  key: string
  label: string
  group: "維度" | "日期"
  value: (row: QaPivotRow) => string
  fixedOrder?: string[]
}
type Agg = Record<"all" | Verdict, Set<string>>
export type MeasureField = {
  key: string
  label: string
  percent: boolean
  get: (agg: Agg) => number | null
}

const text = (value: string | null | undefined, empty: string) =>
  value?.trim() || empty
const DATE_SOURCES = [
  ["created", "起單"],
  ["reviewed", "審核"],
  ["judged", "判定"],
  ["inspection_date", "檢驗"],
] as const
const DATE_PARTS = [
  ["year", "年", 4],
  ["month", "月", 7],
  ["day", "日", 10],
] as const

export const DIMENSIONS: DimField[] = [
  {
    key: "form",
    label: "表單",
    group: "維度",
    value: (r) => text(`${r.insp_no} ${r.insp_name}`, "（空白）"),
  },
  {
    key: "partno",
    label: "料號",
    group: "維度",
    value: (r) => text(r.partno, "（空白）"),
  },
  {
    key: "inspector",
    label: "巡檢人員",
    group: "維度",
    value: (r) => text(r.inspector, "（空白）"),
  },
  {
    key: "reviewer",
    label: "審核人員",
    group: "維度",
    value: (r) => text(r.reviewer, "（空白）"),
  },
  {
    key: "judge",
    label: "判定人員",
    group: "維度",
    value: (r) => text(r.judge, "（未判定）"),
  },
  {
    key: "verdict",
    label: "判定結果",
    group: "維度",
    value: (r) => VERDICT_LABEL[r.verdict] ?? r.verdict,
    fixedOrder: VERDICT_ORDER,
  },
  ...DATE_SOURCES.flatMap(([source, name]) =>
    DATE_PARTS.map(
      ([part, unit, length]): DimField => ({
        key: `${source}_${part}`,
        label: `${name}-${unit}`,
        group: "日期",
        value: (r) => r[source]?.slice(0, length) ?? "（無日期）",
      }),
    ),
  ),
]

const size = (agg: Agg, key: "all" | Verdict) => agg[key].size
export const MEASURES: MeasureField[] = [
  {
    key: "count",
    label: "檢驗張數",
    percent: false,
    get: (a) => size(a, "all"),
  },
  ...VERDICTS.map(([key, label]) => ({
    key: `count_${key}`,
    label: `${label}張數`,
    percent: false,
    get: (a: Agg) => size(a, key),
  })),
  {
    key: "fail_rate",
    label: "不合格率",
    percent: true,
    get: (a) => {
      const judged = size(a, "T") + size(a, "F")
      return judged ? size(a, "F") / judged : null
    },
  },
  {
    key: "done_rate",
    label: "判定完成率",
    percent: true,
    get: (a) =>
      size(a, "all") ? (size(a, "T") + size(a, "F")) / size(a, "all") : null,
  },
]
export const DIM_MAP = new Map(DIMENSIONS.map((f) => [f.key, f]))
export const MEASURE_MAP = new Map(MEASURES.map((f) => [f.key, f]))
export const fieldLabel = (key: string) =>
  DIM_MAP.get(key)?.label ?? MEASURE_MAP.get(key)?.label ?? key

export type Layout = {
  rows: string[]
  columns: string[]
  data: string[]
  sort: Record<string, SortDir>
  // 記錄被排除的值，新出現的值預設納入。
  excluded: Record<string, string[]>
}
export const DEFAULT_LAYOUT: Layout = {
  rows: ["inspector"],
  columns: ["verdict"],
  data: ["count"],
  sort: {},
  excluded: {},
}

export function zoneOf(layout: Layout, key: string): Zone {
  if (layout.rows.includes(key)) return "rows"
  if (layout.columns.includes(key)) return "columns"
  if (layout.data.includes(key)) return "data"
  return "list"
}

// 維度只能放列、欄；資料欄位只能放資料區；拖回欄位清單即移除。
export function moveField(
  layout: Layout,
  key: string,
  zone: Zone,
  index?: number,
): Layout {
  const isMeasure = MEASURE_MAP.has(key)
  if (zone === "data" ? !isMeasure : zone !== "list" && isMeasure) return layout
  const from = zoneOf(layout, key)
  const next: Layout = {
    ...layout,
    rows: layout.rows.filter((k) => k !== key),
    columns: layout.columns.filter((k) => k !== key),
    data: layout.data.filter((k) => k !== key),
  }
  if (zone === "list") return next
  const list = [...next[zone]]
  let at = index ?? list.length
  if (from === zone && index !== undefined && layout[zone].indexOf(key) < index)
    at -= 1
  list.splice(Math.max(0, Math.min(at, list.length)), 0, key)
  return { ...next, [zone]: list }
}

// 只保留已知欄位，損壞或舊版設定回到預設。
export function sanitizeLayout(raw: unknown): Layout {
  if (!raw || typeof raw !== "object") return DEFAULT_LAYOUT
  const value = raw as Partial<Layout>
  const seen = new Set<string>()
  const pick = (list: unknown, ok: (k: string) => boolean) =>
    Array.isArray(list)
      ? list.filter(
          (k): k is string =>
            typeof k === "string" && ok(k) && !seen.has(k) && !!seen.add(k),
        )
      : []
  const isDim = (k: string) => DIM_MAP.has(k)
  const layout: Layout = {
    rows: pick(value.rows, isDim),
    columns: pick(value.columns, isDim),
    data: pick(value.data, (k) => MEASURE_MAP.has(k)),
    sort: {},
    excluded: {},
  }
  for (const [k, dir] of Object.entries(value.sort ?? {}))
    if (isDim(k) && (dir === "asc" || dir === "desc")) layout.sort[k] = dir
  for (const [k, list] of Object.entries(value.excluded ?? {}))
    if (isDim(k) && Array.isArray(list))
      layout.excluded[k] = list.filter((v) => typeof v === "string")
  return layout
}

// 欄位值清單與筆數，供篩選面板使用。
export function fieldValues(records: QaPivotRow[], key: string) {
  const field = DIM_MAP.get(key)
  if (!field) return []
  const counts = new Map<string, Set<string>>()
  for (const r of records) {
    const v = field.value(r)
    const set = counts.get(v) ?? new Set()
    set.add(r.qc_no)
    counts.set(v, set)
  }
  return sortValues([...counts.keys()], field, "asc").map((v) => ({
    value: v,
    count: counts.get(v)?.size ?? 0,
  }))
}

function sortValues(values: string[], field: DimField, dir: SortDir) {
  const order = field.fixedOrder
  const sign = dir === "asc" ? 1 : -1
  return values.sort((a, b) => {
    if (order) {
      const ia = order.indexOf(a)
      const ib = order.indexOf(b)
      if (ia !== ib) return sign * ((ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib))
    }
    return sign * a.localeCompare(b, "zh-TW", { numeric: true })
  })
}

export type TreeNode = {
  label: string
  path: string[]
  key: string
  children: TreeNode[]
}
const SEP = "\u001f"
export const pathKey = (path: string[]) => path.join(SEP)
const cellKey = (row: string[], col: string[]) =>
  `${pathKey(row)}\u001e${pathKey(col)}`

function buildTree(paths: string[][], fields: string[], layout: Layout) {
  const root: TreeNode = { label: "", path: [], key: "", children: [] }
  const index = new Map<string, TreeNode>([["", root]])
  for (const path of paths)
    for (let depth = 0; depth < path.length; depth++) {
      const sub = path.slice(0, depth + 1)
      const key = pathKey(sub)
      if (index.has(key)) continue
      const node = { label: path[depth], path: sub, key, children: [] }
      index.set(key, node)
      index.get(pathKey(path.slice(0, depth)))?.children.push(node)
    }
  const sortNode = (node: TreeNode, depth: number) => {
    const field = DIM_MAP.get(fields[depth])
    if (!field || !node.children.length) return
    const byLabel = new Map(node.children.map((c) => [c.label, c]))
    node.children = sortValues(
      [...byLabel.keys()],
      field,
      layout.sort[field.key] ?? "asc",
    ).map((label) => byLabel.get(label) as TreeNode)
    for (const child of node.children) sortNode(child, depth + 1)
  }
  sortNode(root, 0)
  return root
}

export type PivotData = {
  rowTree: TreeNode
  colTree: TreeNode
  cell: (row: string[], col: string[]) => Agg | undefined
  records: number
}

// 依列欄所有前綴累計，小計與總計以單號去重，不重複計算多批號單據。
export function computePivot(records: QaPivotRow[], layout: Layout): PivotData {
  const filters = Object.entries(layout.excluded)
    .filter(([, list]) => list.length)
    .map(([key, list]) => [DIM_MAP.get(key), new Set(list)] as const)
  const rowFields = layout.rows.map((k) => DIM_MAP.get(k) as DimField)
  const colFields = layout.columns.map((k) => DIM_MAP.get(k) as DimField)
  const cells = new Map<string, Agg>()
  const rowPaths = new Map<string, string[]>()
  const colPaths = new Map<string, string[]>()
  const used = new Set<string>()
  for (const r of records) {
    if (filters.some(([field, set]) => field && set.has(field.value(r))))
      continue
    used.add(r.qc_no)
    const rowPath = rowFields.map((f) => f.value(r))
    const colPath = colFields.map((f) => f.value(r))
    rowPaths.set(pathKey(rowPath), rowPath)
    colPaths.set(pathKey(colPath), colPath)
    const verdict = r.verdict as Verdict
    for (let i = 0; i <= rowPath.length; i++)
      for (let j = 0; j <= colPath.length; j++) {
        const key = cellKey(rowPath.slice(0, i), colPath.slice(0, j))
        let agg = cells.get(key)
        if (!agg) {
          agg = {
            all: new Set(),
            T: new Set(),
            F: new Set(),
            pending: new Set(),
            R: new Set(),
          }
          cells.set(key, agg)
        }
        agg.all.add(r.qc_no)
        agg[verdict]?.add(r.qc_no)
      }
  }
  return {
    rowTree: buildTree([...rowPaths.values()], layout.rows, layout),
    colTree: buildTree([...colPaths.values()], layout.columns, layout),
    cell: (row, col) => cells.get(cellKey(row, col)),
    records: used.size,
  }
}

export type HeadCell = {
  label: string
  rowSpan: number
  colSpan: number
  kind: "node" | "subtotal" | "grand" | "measure"
  toggle?: { key: string; collapsed: boolean }
}
export type ValueCell = {
  value: number | null
  percent: boolean
  bar: number | null
}
export type BodyRow = {
  kind: "node" | "subtotal" | "grand"
  path: string[]
  heads: HeadCell[]
  values: ValueCell[]
}
export type Grid = {
  headerRows: HeadCell[][]
  body: BodyRow[]
  rowFieldCount: number
  valueCount: number
  valueKinds: BodyRow["kind"][]
  measures: MeasureField[]
}

// 展開成 DevExpress 樞紐的版面：父層跨列/跨欄，展開的群組後接小計。
export function buildGrid(
  data: PivotData,
  layout: Layout,
  collapsedRows: Set<string>,
  collapsedCols: Set<string>,
): Grid {
  const measures = layout.data.map((k) => MEASURE_MAP.get(k) as MeasureField)
  const k = measures.length
  const m = layout.columns.length
  const n = layout.rows.length
  const header: HeadCell[][] = Array.from({ length: m }, () => [])
  const leaves: { path: string[]; kind: BodyRow["kind"] }[] = []
  const walkCols = (nodes: TreeNode[], depth: number) => {
    for (const node of nodes) {
      const open = node.children.length > 0 && !collapsedCols.has(node.key)
      if (open) {
        const start = leaves.length
        walkCols(node.children, depth + 1)
        header[depth].push({
          label: node.label,
          rowSpan: 1,
          colSpan: (leaves.length - start) * k,
          kind: "node",
          toggle: { key: node.key, collapsed: false },
        })
        leaves.push({ path: node.path, kind: "subtotal" })
        header[depth].push({
          label: `${node.label} 小計`,
          rowSpan: m - depth,
          colSpan: k,
          kind: "subtotal",
        })
      } else {
        leaves.push({ path: node.path, kind: "node" })
        header[depth].push({
          label: node.label,
          rowSpan: m - depth,
          colSpan: k,
          kind: "node",
          toggle: node.children.length
            ? { key: node.key, collapsed: true }
            : undefined,
        })
      }
    }
  }
  walkCols(data.colTree.children, 0)
  leaves.push({ path: [], kind: "grand" })
  if (m)
    header[0].push({ label: "總計", rowSpan: m, colSpan: k, kind: "grand" })
  if (k > 1 || !m)
    header.push(
      leaves.flatMap(() =>
        measures.map((measure) => ({
          label: m ? measure.label : `${measure.label}`,
          rowSpan: 1,
          colSpan: 1,
          kind: "measure" as const,
        })),
      ),
    )

  const walkRows = (nodes: TreeNode[], depth: number): BodyRow[] => {
    const out: BodyRow[] = []
    for (const node of nodes) {
      const open = node.children.length > 0 && !collapsedRows.has(node.key)
      if (open) {
        const children = walkRows(node.children, depth + 1)
        children[0].heads.unshift({
          label: node.label,
          rowSpan: children.length,
          colSpan: 1,
          kind: "node",
          toggle: { key: node.key, collapsed: false },
        })
        out.push(...children, {
          kind: "subtotal",
          path: node.path,
          heads: [
            {
              label: `${node.label} 小計`,
              rowSpan: 1,
              colSpan: n - depth,
              kind: "subtotal",
            },
          ],
          values: [],
        })
      } else
        out.push({
          kind: "node",
          path: node.path,
          heads: [
            {
              label: node.label,
              rowSpan: 1,
              colSpan: n - depth,
              kind: "node",
              toggle: node.children.length
                ? { key: node.key, collapsed: true }
                : undefined,
            },
          ],
          values: [],
        })
    }
    return out
  }
  const body = [
    ...walkRows(data.rowTree.children, 0),
    {
      kind: "grand" as const,
      path: [],
      heads: [
        {
          label: "總計",
          rowSpan: 1,
          colSpan: Math.max(n, 1),
          kind: "grand" as const,
        },
      ],
      values: [],
    },
  ]
  // 資料條以同一資料欄位在明細格（不含小計、總計）的最大值為 100%。
  const max = measures.map(() => 0)
  for (const row of body)
    row.values = leaves.flatMap((leaf) =>
      measures.map((measure, i) => {
        const agg = data.cell(row.path, leaf.path)
        const value = agg ? measure.get(agg) : measure.percent ? null : 0
        if (row.kind === "node" && leaf.kind === "node" && value !== null)
          max[i] = Math.max(max[i], value)
        return { value, percent: measure.percent, bar: null }
      }),
    )
  for (const row of body)
    if (row.kind === "node")
      row.values.forEach((cell, index) => {
        const leaf = leaves[Math.floor(index / k)]
        const top = max[index % k]
        if (leaf.kind === "node" && cell.value !== null && top > 0)
          cell.bar = cell.value / top
      })
  return {
    headerRows: header,
    body,
    rowFieldCount: n,
    valueCount: leaves.length * k,
    valueKinds: leaves.flatMap((leaf) => measures.map(() => leaf.kind)),
    measures,
  }
}

// 所有可收合節點的 key，供「全部收合」使用。
export function branchKeys(tree: TreeNode) {
  const keys: string[] = []
  const walk = (node: TreeNode) => {
    for (const child of node.children)
      if (child.children.length) {
        keys.push(child.key)
        walk(child)
      }
  }
  walk(tree)
  return keys
}

export function cellText(value: number | null, percent: boolean) {
  if (value === null) return "—"
  return percent ? `${(value * 100).toFixed(1)}%` : value.toLocaleString()
}

export const dodoReportConfig = {
  reportKey: 'qa.edc_group', // 已接線：Menu、Tab、queryKey 與 Backend 共用的權限 key
  reportTitle: '工程參數群組查詢', // 已接線：Menu tree 尚未載入時的 fallback 標題
  reportDescription: '查詢正式機群組、版本與工程參數規格。', // 已接線：PageHeader 可展開的報表用途說明
  enableExport: true, // 已接線：控制匯出目前篩選結果
  enableGlobalSearch: true, // 已接線：控制全域搜尋
  enableFilters: true, // 已接線：控制欄位篩選
  enableSorting: true, // 已接線：控制所有欄位排序
  enablePagination: true, // 已接線：控制分頁 row model 與控制列
  enableColumnVisibility: true, // 已接線：控制欄位顯隱操作
  enableColumnOrder: true, // 已接線：控制欄位順序操作
  enableColumnPinning: false, // 未接線：通用模板尚無固定欄 UI，scaffold 僅允許 false
  enableRowExpansion: false, // 未接線：通用模板不知道子列內容，scaffold 僅允許 false
  enableGrouping: false, // 未接線：通用模板尚無群組 UI，scaffold 僅允許 false
  fields: {
    edc_no: {
      label: '工程參數群組編號',
      visible: true,
      sortable: true,
      filterable: true,
      filterType: 'none',
      exportable: true,
      format: 'text',
      emptyText: '—',
      width: 180,
      pinned: null,
      options: [],
    },
    edc_name: {
      label: '工程參數群組名稱',
      visible: true,
      sortable: true,
      filterable: true,
      filterType: 'none',
      exportable: true,
      format: 'text',
      emptyText: '—',
      width: 260,
      pinned: null,
      options: [],
    },
    default_version: {
      label: '預設版本',
      visible: true,
      sortable: true,
      filterable: true,
      filterType: 'none',
      exportable: true,
      format: 'number',
      emptyText: '—',
      width: 100,
      pinned: null,
      options: [],
    },
    max_version: {
      label: '最大版本',
      visible: true,
      sortable: true,
      filterable: true,
      filterType: 'none',
      exportable: true,
      format: 'number',
      emptyText: '—',
      width: 100,
      pinned: null,
      options: [],
    },
    version_state: {
      label: '預設版本狀態',
      visible: true,
      sortable: true,
      filterable: true,
      filterType: 'none',
      exportable: true,
      format: 'text',
      emptyText: '—',
      width: 130,
      pinned: null,
      options: [],
    },
    parameter_count: {
      label: '參數筆數',
      visible: true,
      sortable: true,
      filterable: true,
      filterType: 'none',
      exportable: true,
      format: 'number',
      emptyText: '—',
      width: 100,
      pinned: null,
      options: [],
    },
    version_description: {
      label: '版本說明',
      visible: true,
      sortable: true,
      filterable: true,
      filterType: 'none',
      exportable: true,
      format: 'text',
      emptyText: '—',
      width: 260,
      pinned: null,
      options: [],
    },
  },
} as const

export type QaEdcGroupFieldKey = keyof typeof dodoReportConfig.fields

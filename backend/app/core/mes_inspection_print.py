"""成品檢驗套表：僅 SELECT，與列表相同的正式區及批號／表單範圍。"""

import re
from collections import defaultdict
from datetime import date
from decimal import Decimal, InvalidOperation

from fastapi import HTTPException
from sqlalchemy import text
from sqlmodel import Field, SQLModel

EXCLUDED = {
    "PQC_qc_002",
    "PQC_qc_006",
    "PQC_qc_011",
    "IPQC_qc_012",
    "IPQC_qc_066",
    "IPQC_qc_063",
    "IPQC_qc_072",
    "IPQC_qc_071",
    "IPQC_qc_054",
}
EXPIRY_LABELS = {
    "IPQC_qc_012": "保存期限",
    "IPQC_qc_066": "保存期限",
    "IPQC_qc_063": "製造日期及有效期間",
    "IPQC_qc_072": "限期使用期限",
}
LOT_SCOPE = """EXISTS (SELECT 1 FROM MWF_GTIMES5.dbo.WP_IPQC_LOT link
    JOIN MWF_GTIMES5.dbo.WP_LOT l ON l.LOT_SID=link.LOT_SID
    WHERE link.QC_NO=q.QC_NO AND l.LOT=:lot)"""
SCOPE = "q.INSP_SID=:insp_sid AND " + LOT_SCOPE


class PrintItem(SQLModel):
    no: str
    name: str


class PrintSheet(SQLModel):
    qc_no: str
    inspector: str
    inspection_date: str
    values: dict[str, str]
    quantity: str
    unit: str
    nonconformity: str


class InspectionPrint(SQLModel):
    lot: str
    insp_no: str
    insp_name: str
    partno: str
    part_name: str
    specification: str
    version: str
    effective_date: str
    packaging_date: str
    expiry_label: str
    expiry_date: str
    document_no: str
    reviewer: str
    review_date: str
    total: str
    unit: str
    items: list[PrintItem]
    sheets: list[PrintSheet]
    warnings: list[str] = Field(default_factory=list)


def string(value):
    return "" if value is None else str(value)


def day(value):
    return string(value)[:10]


def expiryDate(value, lot):
    """只接受已確認格式，不用有效天數推算，也不任意擷取字串中的日期。"""
    value = string(value).strip()
    if value.startswith(lot + "/"):
        value = value[len(lot) + 1 :]
    if re.fullmatch(r"\d{8}", value):
        value = f"{value[:4]}-{value[4:6]}-{value[6:]}"
    if re.fullmatch(r"\d{4}/\d{2}/\d{2}", value):
        value = value.replace("/", "-")
    try:
        return (
            date.fromisoformat(value).isoformat()
            if re.fullmatch(r"\d{4}-\d{2}-\d{2}", value)
            else ""
        )
    except ValueError:
        return ""


def assemblePrint(lot, data):
    """每張單只計算一次數量；多量測、缺值、跨單位與衝突都不可被悄悄合併。"""
    warnings = []

    def unique(values, label):
        values = {string(v).strip() for v in values}
        if len(values) != 1 or not next(iter(values), ""):
            warnings.append(f"{label}缺漏或不一致，未自動帶入。")
            return ""
        return next(iter(values))

    part = data["part"]
    if len(part) != 1 or not part[0]["partno"]:
        raise HTTPException(409, "此批號的料號主檔不唯一或缺漏，無法產生套表")
    form = data["form"][0]
    current = data["current"]
    version = unique([r["version"] for r in current], "版次")
    effective = unique([day(r["effective_date"]) for r in current], "生效日期")
    packaging = unique(
        [day(r["create_date"]) for r in data["packaging"]], "開線檢包裝日期"
    )
    document = unique([r["document_no"] for r in data["documents"]], "文件編號")
    expiry_codes = {r["no"] for r in current if r["no"] in EXPIRY_LABELS}
    expiry_label = (
        EXPIRY_LABELS[next(iter(expiry_codes))]
        if len(expiry_codes) == 1
        else "保存期限"
    )
    if len(expiry_codes) > 1:
        warnings.append("效期標題參數互斥衝突，請確認列印標題。")
    expiry = unique([expiryDate(r["value"], lot) for r in data["expiry"]], "保存期限")

    # 同版參數排序；歷史版本聯集保留過去存在的項目，不以現行設定改寫量測。
    item_map = {}
    for p in sorted(
        data["parameters"], key=lambda p: (Decimal(p["seq"] or "0"), p["no"])
    ):
        if p["no"] not in EXCLUDED:
            if p["no"] in item_map and item_map[p["no"]].name != p["name"]:
                warnings.append(f"項目 {p['no']} 跨版本名稱不同，請核對。")
            item_map.setdefault(p["no"], PrintItem(no=p["no"], name=p["name"]))
    raw_by_sheet = defaultdict(lambda: defaultdict(list))
    for r in data["raw"]:
        raw_by_sheet[r["qc_no"]][r["no"]].append(r)
        if r["no"] not in EXCLUDED and r["no"] not in item_map:
            item_map[r["no"]] = PrintItem(no=r["no"], name=r["name"])
            warnings.append(f"項目 {r['no']} 缺群組參數設定，已保留原始量測項目。")

    sheets, totals, units = [], [], set()
    for q in data["sheets"]:
        qc_no = q["qc_no"]
        measurements = raw_by_sheet[qc_no]
        values = {}
        for no, rows in measurements.items():
            if len(rows) > 1:
                warnings.append(f"{qc_no}／{no} 有多筆量測，已逐筆顯示。")
            values[no] = "\n".join(
                "√"
                if r["datatype"] == "B" and r["value"] == "T"
                else "×"
                if r["datatype"] == "B" and r["value"] == "F"
                else string(r["value"])
                for r in rows
            )
        quantity_rows = measurements.get("PQC_qc_006", []) + measurements.get(
            "PQC_qc_011", []
        )
        qty, unit = "", ""
        if len(quantity_rows) == 1:
            r = quantity_rows[0]
            unit = "pcs" if r["no"] == "PQC_qc_006" else "組"
            try:
                number = Decimal(string(r["value"]))
                if not number.is_finite() or number < 0:
                    raise InvalidOperation
                totals.append(number)
                qty = format(number, "f")
                units.add(unit)
            except InvalidOperation:
                pass
        if not qty:
            warnings.append(f"{qc_no} 放行數量缺漏、非數字或有多筆，總數暫不計算。")
        if q["lot_count"] > 1:
            warnings.append(f"{qc_no} 關聯多個批號，量測與放行數量為整張單資料。")
        if q["status"] != "Finished" or q["result"] != "Accept":
            warnings.append(
                f"{qc_no} 狀態 {q['status']}／{q['result']}，依設定仍納入套表。"
            )
        sheets.append(
            PrintSheet(
                qc_no=qc_no,
                inspector=q["inspector"],
                inspection_date=day(q["create_date"]),
                values=values,
                quantity=qty,
                unit=unit,
                nonconformity=values.get("IPQC_qc_054", ""),
            )
        )
    total = (
        format(sum(totals), "f")
        if len(totals) == len(sheets) and len(units) == 1
        else ""
    )
    unit = next(iter(units)) if len(units) == 1 else ""
    if len(units) > 1:
        warnings.append("放行數量包含不同單位，未合計總數。")
    if not any(s.nonconformity for s in sheets):
        warnings.append("查無不符合結果說明，保留空白。")
    verdicts = [v for v in data["verdicts"] if v["inv_date"]]
    latest = max((v["inv_date"] for v in verdicts), default=None)
    latest_verdicts = [v for v in verdicts if v["inv_date"] == latest]
    reviewer = unique([v["account"] for v in latest_verdicts], "審查者")
    if reviewer:
        reviewer = unique([v["name"] for v in latest_verdicts], "審查者姓名")
    return InspectionPrint(
        lot=lot,
        insp_no=form["insp_no"],
        insp_name=form["insp_name"],
        **part[0],
        version=version,
        effective_date=effective,
        packaging_date=packaging,
        expiry_label=expiry_label,
        expiry_date=expiry,
        document_no=document,
        reviewer=reviewer,
        review_date=day(latest),
        total=total,
        unit=unit,
        items=list(item_map.values()),
        sheets=sheets,
        warnings=list(dict.fromkeys(warnings)),
    )


def readPrint(connection, lot, insp_sid):
    params = {"lot": lot, "insp_sid": insp_sid}

    def query(sql, maximum=20000):
        rows = [
            dict(r)
            for r in connection.execute(text(sql), params)
            .mappings()
            .fetchmany(maximum + 1)
        ]
        if len(rows) > maximum:
            raise HTTPException(
                413, "此批號套表資料超過列印上限，請縮小範圍；未截斷資料"
            )
        return rows

    data = {}
    data["sheets"] = query(
        f"""SELECT TOP (501) q.QC_NO AS qc_no,q.CREATE_DATE AS create_date,
        q.INSP_STATUS AS status,q.QC_RESULT AS result,
        COALESCE((SELECT MAX(CONVERT(nvarchar(255),u.USER_NAME)) FROM MWF_GTIMES5.dbo.AD_USER u
            WHERE u.ACCOUNT_NO=q.CREATE_USER),CONVERT(nvarchar(255),q.CREATE_USER),'') AS inspector,
        (SELECT COUNT(DISTINCT link.LOT_SID) FROM MWF_GTIMES5.dbo.WP_IPQC_LOT link WHERE link.QC_NO=q.QC_NO) AS lot_count
        FROM MWF_GTIMES5.dbo.WP_IPQC q WHERE {SCOPE} ORDER BY q.CREATE_DATE,q.QC_NO""",
        500,
    )
    if not data["sheets"]:
        raise HTTPException(404, "此批號與檢驗表單沒有檢驗單")
    data["form"] = (
        query("""SELECT INSP_NO AS insp_no,CONVERT(nvarchar(255),INSP_NAME) AS insp_name
        FROM MWF_GTIMES5.dbo.QC_INSP WHERE INSP_SID=:insp_sid""")
    )
    data["part"] = query("""SELECT DISTINCT l.PARTNO AS partno,
        COALESCE(CONVERT(nvarchar(255),p.PART_NAME),'') AS part_name,
        COALESCE(CONVERT(nvarchar(255),p.VERSION_SPEC),'') AS specification
        FROM MWF_GTIMES5.dbo.WP_LOT l LEFT JOIN MWF_GTIMES5.dbo.PF_PARTNO p ON p.PARTNO=l.PARTNO WHERE l.LOT=:lot""")
    data["current"] = (
        query("""SELECT DISTINCT v.VERSION AS version,d.VERSION_DATE AS effective_date,p.PARA_NO AS no
        FROM MWF_GTIMES5.dbo.QC_INSP_EDC e
        JOIN MWF_GTIMES5.dbo.FC_EDC_VER v ON v.EDC_VER_SID=e.EDC_VER_SID
        JOIN MWF_GTIMES5.dbo.FC_EDC_VER_PARAMETER p ON p.EDC_VER_SID=v.EDC_VER_SID
        LEFT JOIN MWF_GTIMES5.dbo.ZZ_EDC_VER_DATE d ON d.EDC_SID=v.EDC_SID AND d.EDC_NO=v.EDC_NO AND d.VERSION=v.VERSION
        WHERE e.INSP_SID=:insp_sid""")
    )
    data["parameters"] = (
        query(f"""SELECT p.PARA_NO AS no,CONVERT(nvarchar(255),p.PARAMETER) AS name,p.ITEM_SEQ AS seq
        FROM MWF_GTIMES5.dbo.FC_EDC_VER_PARAMETER p WHERE EXISTS (
            SELECT 1 FROM MWF_GTIMES5.dbo.WP_IPQC_CHECKITEM c
            JOIN MWF_GTIMES5.dbo.WP_IPQC q ON q.QC_NO=c.ACTION_LINK_SID
            WHERE {SCOPE} AND c.EDC_VER_SID=p.EDC_VER_SID)
        OR EXISTS (SELECT 1 FROM MWF_GTIMES5.dbo.QC_INSP_EDC e WHERE e.INSP_SID=:insp_sid AND e.EDC_VER_SID=p.EDC_VER_SID)""")
    )
    data["raw"] = query(f"""SELECT TOP (20001) q.QC_NO AS qc_no,c.ITEM_NO AS no,
        CONVERT(nvarchar(255),c.ITEM) AS name,c.DATATYPE AS datatype,CONVERT(nvarchar(max),r.QC_DATA) AS value
        FROM MWF_GTIMES5.dbo.WP_IPQC q JOIN MWF_GTIMES5.dbo.WP_IPQC_CHECKITEM c ON c.ACTION_LINK_SID=q.QC_NO
        LEFT JOIN MWF_GTIMES5.dbo.WP_IPQC_CHECKITEM_RAW r ON r.ACTION_LINK_SID=c.WP_IPQC_CHECKITEM_SID
        WHERE {SCOPE} ORDER BY q.CREATE_DATE,q.QC_NO,c.ITEM_NO,r.QC_SEQ,r.CREATE_DATE,r.QC_ITEM_SID""")
    data["packaging"] = (
        query("""SELECT z.CREATE_DATE AS create_date FROM MWF_GTIMES5.dbo.ZZ_MWF_IPQC_LOT z
        WHERE z.LOT=:lot AND EXISTS (SELECT 1 FROM MWF_GTIMES5.dbo.WP_LOT l
        WHERE l.LOT=z.LOT AND l.PARTNO=z.PARTNO AND CONVERT(nvarchar(255),z.INSP_NAME)=CONVERT(nvarchar(255),l.PARTNO)+N'_開線檢')""")
    )
    data["documents"] = (
        query("""SELECT DISTINCT CONVERT(nvarchar(255),QC_DOC_VERSION) AS document_no
        FROM MWF_GTIMES5.dbo.ZZ_MWF_IPQC_LOT WHERE LOT=:lot AND INSP_SID=:insp_sid""")
    )
    data["expiry"] = (
        query(f"""SELECT TOP (20001) CONVERT(nvarchar(max),r.QC_DATA) AS value
        FROM MWF_GTIMES5.dbo.WP_IPQC q JOIN MWF_GTIMES5.dbo.WP_IPQC_CHECKITEM c ON c.ACTION_LINK_SID=q.QC_NO
        JOIN MWF_GTIMES5.dbo.WP_IPQC_CHECKITEM_RAW r ON r.ACTION_LINK_SID=c.WP_IPQC_CHECKITEM_SID
        WHERE {LOT_SCOPE} AND c.ITEM_NO IN ('IPQC_qc_012','IPQC_qc_066','IPQC_qc_063','IPQC_qc_072')""")
    )
    data["verdicts"] = query(f"""SELECT r.INV_DATE AS inv_date,r.INV_USER AS account,
        COALESCE(CONVERT(nvarchar(255),u.USER_NAME),CONVERT(nvarchar(255),r.INV_USER),'') AS name
        FROM MWF_GTIMES5.dbo.WP_IPQC q JOIN MWF_GTIMES5.dbo.WP_IPQC_LOT x ON x.QC_NO=q.QC_NO
        JOIN MWF_GTIMES5.dbo.WP_LOT l ON l.LOT_SID=x.LOT_SID
        JOIN MWF_GTIMES5.dbo.ZZ_IPQC_LOT_RECORD r ON r.IPQC_LOT_SID=x.SID
        LEFT JOIN MWF_GTIMES5.dbo.AD_USER u ON u.ACCOUNT_NO=r.INV_USER
        WHERE {SCOPE} AND l.LOT=:lot""")
    return assemblePrint(lot, data)

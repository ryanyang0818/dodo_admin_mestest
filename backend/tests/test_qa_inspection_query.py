"""隔離資料庫的檢驗單 API 契約測試，不建立或異動正式資料。"""
from datetime import datetime
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import Mock
from uuid import uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.deps import get_current_user, get_db
from app.api.routes import qa_inspection_query as report
from app.core.mes_db import getMesConnection


class InspectionReportTests(TestCase):
  # 使用獨立 app 與連線替身，避免呼叫資料初始化。
  def setUp(self):
    self.app = FastAPI()
    self.app.include_router(report.router)
    self.connection = Mock()
    self.session = Mock()
    self.session.execute.return_value.first.return_value = (1,)
    self.app.dependency_overrides[get_db] = lambda: self.session
    self.app.dependency_overrides[getMesConnection] = lambda: self.connection
    self.client = TestClient(self.app)
    self.path = "/page/qa/inspection_query/report/"

  # 模擬登入身分，但保留真實 require_menu 執行。
  def login(self):
    self.app.dependency_overrides[get_current_user] = lambda: SimpleNamespace(id=uuid4())

  # 未登入不可讀取報表或呼叫 MES。
  def test_unauthenticated(self):
    self.assertEqual(self.client.get(self.path).status_code, 401)
    self.connection.execute.assert_not_called()

  # 已登入但選單被拒絕時回 403。
  def test_denied_menu(self):
    self.login()
    self.session.execute.return_value.first.return_value = None
    self.assertEqual(self.client.get(self.path).status_code, 403)
    self.connection.execute.assert_not_called()


  # 預設全選，空集合仍為成功回應。
  def test_empty(self):
    self.login()
    self.connection.execute.return_value.mappings.return_value = []
    result = self.client.get(self.path)
    self.assertEqual(result.json(), {"data": []})
    self.assertEqual(set(self.connection.execute.call_args.args[1]["statuses"]), set(report.VERDICTS))

  # 三組同日起迄涵蓋全天，多值去重且模糊查詢保留萬用字元原意。
  def test_filters(self):
    self.login()
    self.connection.execute.return_value.mappings.return_value = []
    params = {"lot": " A，B,A ", "lot_exact": True, "partno": "%_", "statuses": ["R","F"]}
    for prefix in ["created", "reviewed", "judged"]:
      params[prefix + "_from"] = params[prefix + "_to"] = "2026-12-16"
    self.assertEqual(self.client.get(self.path, params=params).status_code, 200)
    sql, bound = self.connection.execute.call_args.args
    self.assertIn("l.LOT=:lot0 OR l.LOT=:lot1", str(sql))
    self.assertNotIn("lot2", bound)
    self.assertIn("CHARINDEX(:part0, l.PARTNO)", str(sql))
    self.assertEqual(bound["part0"], "%_")
    for prefix in ["created", "reviewed", "judged"]:
      self.assertEqual(bound[prefix + "_from"], datetime(2026,12,16))
      self.assertEqual(bound[prefix + "_until"], datetime(2026,12,17))

  # 工單與檢驗單代號分別模糊比對，兩者同時填寫時取交集。
  def test_order_and_inspection_code(self):
    self.login()
    self.connection.execute.return_value.mappings.return_value = []
    for code in ["26121201", "HBS52_", "%_["]:
      params = {"wo": " 5101-M261201 ", "inspection_code": f" {code} "}
      self.assertEqual(self.client.get(self.path, params=params).status_code, 200)
      sql, bound = self.connection.execute.call_args.args
      self.assertIn(" AND CHARINDEX(:wo, l.WO)>0", str(sql))
      self.assertIn(" AND (CHARINDEX(:inspection_code, q.QC_NO)>0 OR CHARINDEX(:inspection_code, i.INSP_NO)>0)", str(sql))
      self.assertEqual(bound["wo"], "5101-M261201")
      self.assertEqual(bound["inspection_code"], code)

  # 多張工單輸入不得送出 SQL。
  def test_multiple_orders(self):
    self.login()
    for wo in ["A,B", "A，B"]:
      self.assertEqual(self.client.get(self.path, params={"wo": wo}).status_code, 422)
    self.connection.execute.assert_not_called()

  # 單端條件不限制另一端，跨年時迄日仍涵蓋整天。
  def test_date_bounds(self):
    self.login()
    self.connection.execute.return_value.mappings.return_value = []
    params = {"created_from": "2026-12-16", "reviewed_to": "2026-12-31",
              "judged_from": "2026-12-01", "judged_to": "2026-12-16"}
    self.assertEqual(self.client.get(self.path, params=params).status_code, 200)
    sql, bound = self.connection.execute.call_args.args
    self.assertIn("q.CREATE_DATE>=:created_from", str(sql))
    self.assertNotIn("created_until", bound)
    self.assertIn("r.REVIEW_DATE<:reviewed_until", str(sql))
    self.assertNotIn("reviewed_from", bound)
    self.assertEqual(bound["reviewed_until"], datetime(2027, 1, 1))
    self.assertEqual(bound["judged_from"], datetime(2026, 12, 1))
    self.assertEqual(bound["judged_until"], datetime(2026, 12, 17))

  # 未知結果與反向日期不送資料庫。
  def test_invalid(self):
    self.login()
    for params in [{"statuses":"X"}, {"created_from":"2026-12-17","created_to":"2026-12-16"}]:
      self.assertEqual(self.client.get(self.path, params=params).status_code, 422)
    self.connection.execute.assert_not_called()

  # 同組五張，多批共單按批號分列，回傳欄位不可夾帶其他資料。
  def test_groups(self):
    self.login()
    class Row(dict):
      __getattr__ = dict.__getitem__
    rows = [Row(insp_sid="I",insp_no="F",insp_name="表單",lot="L",partno="P",wo="W",
                qc_no=str(n),link_id=str(n),inspection_date=datetime(2026,12,16),
                inspector="A",inv_desc=None,verdict=status,extra="hidden")
            for n,status in enumerate(["T","F","pending","R","T"])]
    self.connection.execute.return_value.mappings.return_value = [
      *rows,rows[0],Row(rows[0],lot="L2",link_id="B")]
    data = self.client.get(self.path).json()["data"]
    self.assertEqual([row["sheet_count"] for row in data],[5,1])
    self.assertEqual(data[0]["verdict"], "合格(2)、不合格(1)、待判定(1)、判定退回(1)")
    self.assertNotIn("extra", data[0])
    self.assertEqual(len(data[0]["sheets"]),5)

  # 批次明細使用相同權限，缺少已審核關聯時不回傳部分資料。
  def test_detail_permissions(self):
    path = self.path + "details"
    query = {"link_ids": ["a", "b"]}
    self.assertEqual(self.client.get(path, params=query).status_code, 401)
    self.login()
    self.session.execute.return_value.first.return_value = None
    self.assertEqual(self.client.get(path, params=query).status_code, 403)
    self.connection.execute.assert_not_called()
    self.session.execute.return_value.first.return_value = (1,)
    self.connection.execute.return_value.mappings.return_value = []
    self.assertEqual(self.client.get(path, params=query).status_code, 404)
    self.assertEqual(self.connection.execute.call_count, 1)

  # 核對輸入順序、多批號、同項多值、布林型別及無量測單據。
  def test_details(self):
    self.login()
    class Row(dict):
      __getattr__ = dict.__getitem__
    common = {"created": None, "reviewed": None, "judged": None, "inspection_date": None,
                  "inspector": "A", "wo": "W", "verdict": "T", "inv_desc": None, "route": "R",
                  "route_version": "1", "quantity": "4362", "reviewer": "B", "judge": "C",
                  "review_desc": None, "description": None}
    heads, values = Mock(), Mock()
    heads.mappings.return_value = [Row(**common, link_id=i, qc_no=i.upper()) for i in ["a","b"]]
    values.mappings.return_value = [
      Row(qc_no="B", item_no="01", item_name="箱號", item_seq=1, datatype="S", qc_seq=1, qc_data="058"),
      Row(qc_no="B", item_no="01", item_name="箱號", item_seq=1, datatype="S", qc_seq=2, qc_data="119"),
      Row(qc_no="B", item_no="02", item_name="包裝", item_seq=2, datatype="B", qc_seq=1, qc_data="F"),
    ]
    self.connection.execute.side_effect = [heads, [("B","L1"),("B","L2")], values]
    response = self.client.get(self.path+"details",params={"link_ids":["b","a"]})
    self.assertEqual(response.status_code, 200)
    b, a = response.json()
    self.assertEqual(b["lots"], ["L1","L2"])
    self.assertEqual([m["qc_data"] for m in b["measurements"]], ["058","119","F"])
    self.assertEqual(b["measurements"][2]["datatype"], "B")
    self.assertEqual(a["measurements"], [])
    self.assertEqual(self.connection.execute.call_count, 3)

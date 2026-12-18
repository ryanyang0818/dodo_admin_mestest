"""隔離資料庫的檢驗單樞紐 API 契約測試，不建立或異動正式資料。"""
from datetime import datetime
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import Mock
from uuid import uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.deps import get_current_user, get_db
from app.api.routes import qa_inspection_pivot as report
from app.core.mes_db import getMesConnection


class Row(dict):
  __getattr__ = dict.__getitem__


class InspectionPivotTests(TestCase):
  def setUp(self):
    self.app = FastAPI()
    self.app.include_router(report.router)
    self.connection = Mock()
    self.session = Mock()
    self.session.execute.return_value.first.return_value = (1,)
    self.app.dependency_overrides[get_db] = lambda: self.session
    self.app.dependency_overrides[getMesConnection] = lambda: self.connection
    self.client = TestClient(self.app)
    self.path = "/page/qa/inspection_pivot/report/"

  def login(self):
    self.app.dependency_overrides[get_current_user] = lambda: SimpleNamespace(id=uuid4())

  # 未登入或選單被拒絕時不呼叫 MES。
  def test_permissions(self):
    self.assertEqual(self.client.get(self.path).status_code, 401)
    self.login()
    self.session.execute.return_value.first.return_value = None
    self.assertEqual(self.client.get(self.path).status_code, 403)
    self.connection.execute.assert_not_called()

  # 日期基準只換固定欄名，迄日涵蓋整天，預設判定全選。
  def test_basis(self):
    self.login()
    self.connection.execute.return_value.mappings.return_value = []
    for basis, column in report.BASIS_COLUMNS.items():
      params = {"basis": basis, "date_from": "2026-12-01", "date_to": "2026-12-31"}
      self.assertEqual(self.client.get(self.path, params=params).json(), [])
      sql, bound = self.connection.execute.call_args.args
      self.assertIn(f"{column}>=:date_from", str(sql))
      self.assertIn(f"{column}<:date_until", str(sql))
      self.assertEqual(bound["date_until"], datetime(2027, 1, 1))
      self.assertEqual(set(bound["statuses"]), set(report.VERDICTS))

  # 未知基準、未知判定、反向日期不送資料庫。
  def test_invalid(self):
    self.login()
    for params in [{"basis": "x"}, {"statuses": "X"},
                   {"date_from": "2026-12-17", "date_to": "2026-12-16"}]:
      self.assertEqual(self.client.get(self.path, params=params).status_code, 422)
    self.connection.execute.assert_not_called()

  # 回傳欄位固定並帶台灣時區，不夾帶多餘欄位。
  def test_rows(self):
    self.login()
    self.connection.execute.return_value.mappings.return_value = [Row(
      qc_no="Q1", insp_no="F", insp_name=None, partno="P", inspector="A 甲",
      reviewer="B", judge="", verdict="pending", created=datetime(2026, 12, 16, 9),
      reviewed=None, judged=None, inspection_date=datetime(2026, 12, 16, 10), extra=1)]
    [row] = self.client.get(self.path).json()
    self.assertEqual(row["insp_name"], "")
    self.assertEqual(row["created"], "2026-12-16T09:00:00+08:00")
    self.assertNotIn("extra", row)

  # 超過上限回 422，避免一次送出過量資料。
  def test_limit(self):
    self.login()
    report.LIMIT, old = 1, report.LIMIT
    try:
      base = dict(qc_no="Q", insp_no="", insp_name="", partno="", inspector="", reviewer="",
                  judge="", verdict="T", created=None, reviewed=None, judged=None,
                  inspection_date=None)
      self.connection.execute.return_value.mappings.return_value = [Row(base), Row(base)]
      self.assertEqual(self.client.get(self.path).status_code, 422)
    finally:
      report.LIMIT = old

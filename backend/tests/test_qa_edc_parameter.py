"""隔離資料庫的工程參數 API 契約測試，不建立或異動正式資料。"""
from decimal import Decimal
from types import SimpleNamespace
from unittest import TestCase, main
from unittest.mock import Mock
from uuid import uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.exc import SQLAlchemyError

from app.api.deps import get_current_user, get_db
from app.api.routes import qa_edc_parameter as report
from app.core.mes_db import getMesConnection


class ParameterReportTests(TestCase):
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
    self.path = "/page/qa/edc_parameter/report/"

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

  # 空資料型態集合不回退全部，也不執行 MES SELECT。
  def test_no_datatypes(self):
    self.login()
    response = self.client.get(self.path, params={"no_datatypes": "true"})
    self.assertEqual(response.json(), {"data": [], "count": 0})
    self.connection.execute.assert_not_called()

  # 驗證保留零值、空值、文字目標值與數值精度，排除額外欄位。
  def test_whitelist_and_precision(self):
    self.login()
    self.connection.execute.return_value.mappings.return_value.all.return_value = [{
      "edc_para_sid": "test", "para_no": "IPQC_qc_003", "parameter": "檢驗", "datatype": "N",
      "usl": Decimal("99999999999999.0001"), "ucl": Decimal("0.0000"), "tl": "0", "enable_flag": "T",
      "reference_count": 0, "CREATE_USER": "not-returned",
    }]
    response = self.client.get(self.path)
    self.assertEqual(response.status_code, 200)
    row = response.json()["data"][0]
    self.assertEqual(row["usl"], "99999999999999.0001")
    self.assertEqual(row["ucl"], "0.0000")
    self.assertEqual(row["tl"], "0")
    self.assertIsNone(row["unit"])
    self.assertNotIn("CREATE_USER", row)
    self.assertEqual(self.session.execute.call_args.args[1]["menu_key"], "qa.edc_parameter")

  # 拒絕未知資料型態，避免傳入任意 SQL 或不支援值。
  def test_invalid_type(self):
    self.login()
    self.assertEqual(self.client.get(self.path, params={"datatypes": "X"}).status_code, 422)
    self.connection.execute.assert_not_called()

  # 模糊搜尋保留字面底線，條件值一律綁定而不串入 SQL。
  def test_literal_search(self):
    filters = report.QaEdcParameterFilters(para_no="FQC_qc_%[~'", datatypes=["S", "B"], enable_flag="F")
    statement, params = report.buildQuery(filters)
    self.assertNotIn(filters.para_no, str(statement))
    self.assertEqual(params["PARA_NO"], "%FQC~_qc~_~%~[~~'%")
    self.assertEqual(params["datatypes"], ["S", "B"])
    self.assertEqual(params["enable_flag"], "F")

  # 超限拒絕而非默默截斷，防止匯出資料不完整。
  def test_limit(self):
    self.login()
    self.connection.execute.return_value.mappings.return_value.all.return_value = [{}] * (report.ROW_LIMIT + 1)
    self.assertEqual(self.client.get(self.path).status_code, 422)

  # 資料庫錯誤不將 SQL 或連線資訊暴露給使用者。
  def test_database_error(self):
    self.login()
    self.connection.execute.side_effect = SQLAlchemyError("private database detail")
    response = self.client.get(self.path)
    self.assertEqual(response.status_code, 503)
    self.assertNotIn("private", response.text)

  # 明細沿用相同權限，未登入與無選單存取都不可讀取。
  def test_detail_permissions(self):
    self.assertEqual(self.client.get(self.path + "sample").status_code, 401)
    self.login()
    self.session.execute.return_value.first.return_value = None
    self.assertEqual(self.client.get(self.path + "sample").status_code, 403)
    self.connection.execute.assert_not_called()

  # 不存在的主鍵明確回 404，不意外顯示其他資料。
  def test_detail_not_found(self):
    self.login()
    self.connection.execute.return_value.mappings.return_value.first.return_value = None
    self.assertEqual(self.client.get(self.path + "missing").status_code, 404)

  # 詳細內容只回傳指定欄位，使用主鍵綁定而非編號猜測。
  def test_detail_fields(self):
    self.login()
    self.connection.execute.return_value.mappings.return_value.first.return_value = {
      "edc_para_sid": "sample", "para_no": "FQC_qc_001", "parameter": "檢驗", "datatype": "S",
      "enable_flag": "T", "db_table": "FC_SAMPLE", "db_column_name": "VALUE", "description": "說明文字",
      "CREATE_USER": "not-returned",
    }
    response = self.client.get(self.path + "sample")
    self.assertEqual(response.status_code, 200)
    self.assertEqual(response.json()["description"], "說明文字")
    self.assertEqual(response.json()["db_table"], "FC_SAMPLE")
    self.assertNotIn("CREATE_USER", response.json())
    self.assertEqual(self.connection.execute.call_args.args[1], {"parameter_id": "sample"})

  # 引用查詢沿用相同權限，未通過時不呼叫 MES。
  def test_reference_permissions(self):
    path = self.path + "sample/references"
    self.assertEqual(self.client.get(path).status_code, 401)
    self.login()
    self.session.execute.return_value.first.return_value = None
    self.assertEqual(self.client.get(path).status_code, 403)
    self.connection.execute.assert_not_called()

  # 預設只查預設版本，含歷史版本時移除版本條件；主鍵一律綁定。
  def test_reference_version_filter(self):
    self.login()
    self.connection.execute.return_value.mappings.return_value.all.return_value = []
    path = self.path + "sample/references"
    condition = "AND V.VERSION = G.DEFAULT_VERSION"
    self.assertEqual(self.client.get(path).json(), {"data": [], "count": 0})
    statement, params = self.connection.execute.call_args.args
    self.assertIn(condition, str(statement))
    self.assertNotIn("sample", str(statement))
    self.assertEqual(params["parameter_id"], "sample")
    self.client.get(path, params={"include_history": "true"})
    self.assertNotIn(condition, str(self.connection.execute.call_args.args[0]))

  # 引用結果只回白名單欄位，保留精度、零值與空值。
  def test_reference_fields(self):
    self.login()
    self.connection.execute.return_value.mappings.return_value.all.return_value = [{
      "edc_ver_para_sid": "d1", "edc_no": "QIPQC_01", "edc_name": "現場巡檢",
      "version": Decimal("2"), "is_default": 1, "version_state": "Enable", "item_seq": None,
      "datatype": "S", "tl": "0", "usl": Decimal("0.0000"), "CREATE_USER": "not-returned",
    }]
    row = self.client.get(self.path + "sample/references").json()["data"][0]
    self.assertEqual((row["version"], row["is_default"], row["tl"], row["usl"]), (2, True, "0", "0.0000"))
    self.assertIsNone(row["lsl"])
    self.assertNotIn("CREATE_USER", row)

  # 超限與資料庫錯誤皆不回傳部分資料或內部訊息。
  def test_reference_failures(self):
    self.login()
    path = self.path + "sample/references"
    self.connection.execute.return_value.mappings.return_value.all.return_value = [{}] * (report.ROW_LIMIT + 1)
    self.assertEqual(self.client.get(path).status_code, 422)
    self.connection.execute.side_effect = SQLAlchemyError("private database detail")
    response = self.client.get(path)
    self.assertEqual(response.status_code, 503)
    self.assertNotIn("private", response.text)

  # 清單的參照群組數只計預設版本的相異群組，未被引用者為零。
  def test_reference_count(self):
    statement, _ = report.buildQuery(report.QaEdcParameterFilters())
    sql = str(statement)
    for part in ("COUNT(DISTINCT G.EDC_SID)", "V.VERSION = G.DEFAULT_VERSION", "COALESCE(R.group_count, 0)"):
      self.assertIn(part, sql)
    self.login()
    self.connection.execute.return_value.mappings.return_value.all.return_value = [{
      "edc_para_sid": "test", "para_no": "IPQC_qc_002", "parameter": "巡線線別", "datatype": "S",
      "enable_flag": "T", "reference_count": 546,
    }]
    self.assertEqual(self.client.get(self.path).json()["data"][0]["reference_count"], 546)


if __name__ == "__main__":
  main()

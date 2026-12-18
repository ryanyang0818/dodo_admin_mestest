"""採購月曆與整單查詢，隔離 ERP 與應用程式資料庫。"""

from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import Mock
from uuid import uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.deps import get_current_user, get_db
from app.api.routes.purchase_arrivals import router
from app.core.tt_db import getTtConnection


class PurchaseArrivalTests(TestCase):
    def setUp(self):
        app = FastAPI()
        app.include_router(router)
        self.session = Mock()
        self.erp = Mock()
        self.rows = self.erp.exec_driver_sql.return_value.mappings.return_value.all
        app.dependency_overrides[get_current_user] = lambda: SimpleNamespace(id=uuid4())
        app.dependency_overrides[get_db] = lambda: self.session
        app.dependency_overrides[getTtConnection] = lambda: self.erp
        self.client = TestClient(app)
        self.path = "/page/purchase_arrival-calendar"

    def test_requires_visible_menu(self):
        self.session.execute.return_value.first.return_value = None
        response = self.client.get(self.path + "/detail", params={"po": "3201-M1"})
        self.assertEqual(response.status_code, 403)
        self.erp.exec_driver_sql.assert_not_called()

    def test_invalid_inputs_do_not_query_erp(self):
        for url in ("/detail?po=bad%27number", "/report?start=2026-12-18&end=2026-12-01"):
            self.assertEqual(self.client.get(self.path + url).status_code, 422)
        self.erp.exec_driver_sql.assert_not_called()

    def test_calendar_and_detail_exclude_void_orders(self):
        self.rows.return_value = []
        report = self.client.get(self.path + "/report?start=2026-12-01&end=2026-12-18")
        self.assertEqual(report.json(), [])
        detail = self.client.get(self.path + "/detail?po=3201-M1")
        self.assertEqual(detail.status_code, 404)
        self.assertEqual(self.erp.exec_driver_sql.call_count, 2)
        for call in self.erp.exec_driver_sql.call_args_list:
            self.assertIn("h.pmm18 <> ''X''", call.args[0])

    def test_all_lines_including_next_month(self):
        self.rows.side_effect = [
            [{"PMM01": "3201-M1", "PMM40": 123}],
            [{"PMN02": 1, "PMN34": "2026-12-18"}, {"PMN02": 2, "PMN34": "2027-01-05"}],
        ]
        data = self.client.get(self.path + "/detail?po=3201-M1").json()
        self.assertEqual(data["header"]["pmm40"], 123)
        self.assertEqual([line["pmn02"] for line in data["lines"]], [1, 2])
        line_sql = self.erp.exec_driver_sql.call_args.args[0].split("WHERE")[1]
        self.assertIn("d.pmn01 = ''3201-M1''", line_sql)
        self.assertNotIn("pmn34", line_sql)
        self.assertIn("ORDER BY d.pmn02", line_sql)


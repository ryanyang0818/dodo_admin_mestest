"""追蹤清單測試：使用記憶體 SQLite，不連線也不異動任何實際資料庫。"""

import uuid
from unittest import TestCase
from unittest.mock import Mock

from fastapi import HTTPException
from sqlmodel import Session, SQLModel, create_engine

from app.api.routes import wo_tracking as api
from app.models import User, WoTrackingItem, WoTrackingList


class WoTrackingTests(TestCase):
    def setUp(self):
        engine = create_engine("sqlite://")
        # user 表的預設值是 SQL Server 語法（SYSUTCDATETIME），因此在 SQLite 手動建表。
        tables = [WoTrackingList.__table__, WoTrackingItem.__table__]
        SQLModel.metadata.create_all(engine, tables=tables)
        with engine.begin() as connection:
            connection.exec_driver_sql(
                "CREATE TABLE user (id CHAR(32) PRIMARY KEY, email TEXT, is_active BOOLEAN, "
                "is_superuser BOOLEAN, full_name TEXT, account_no TEXT, password TEXT, "
                "hashed_password TEXT, created_at DATETIME, updated_at DATETIME, last_login_at DATETIME)"
            )
        self.session = Session(engine)
        self.addCleanup(self.session.close)
        self.owner = self.user("owner")
        self.other = self.user("other")
        self.list_id = api.save_tracking_list(
            api.TrackingCreate(name="清單一", work_orders=["5101-A1", "5101-A2"]),
            self.session,
            self.owner,
        ).id

    def user(self, name):
        user = User(id=uuid.uuid4(), email=f"{name}@example.com", full_name=name, hashed_password="x")
        self.session.add(user)
        self.session.commit()
        return user

    def lists(self, user, **query):
        query = {"wo": "", "name": "", "mine": False, **query}
        return api.read_tracking_lists(self.session, user, **query)

    def orders(self, values):
        return api.TrackingOrders(work_orders=values)

    def test_search_and_permission_flag(self):
        [row] = self.lists(self.other, wo="A2", name="清單")
        self.assertEqual((row["count"], row["owner_name"], row["can_edit"]), (2, "owner", False))
        self.assertEqual(self.lists(self.other, mine=True), [])
        self.assertEqual(self.lists(self.owner, wo="ZZZ"), [])

    def test_remove_marks_row_and_add_restores_it(self):
        removed = api.remove_tracking_items(self.list_id, self.orders(["5101-A1"]), self.session, self.owner)
        self.assertEqual(removed, 1)
        self.assertEqual(self.lists(self.owner, wo="A1"), [])
        self.assertIsNotNone(self.session.get(WoTrackingItem, (self.list_id, "5101-A1")).removed_at)
        added = api.add_tracking_items(self.list_id, self.orders(["5101-A1", "5101-A2"]), self.session, self.owner)
        self.assertEqual(added, 1)
        detail = api.read_tracking_list(self.list_id, self.session, self.owner)
        self.assertEqual(detail["work_orders"], ["5101-A1", "5101-A2"])

    def test_void_blocks_editing_until_restored(self):
        status = api.TrackingStatus(ids=[self.list_id], voided=True)
        api.set_tracking_status(status, self.session, self.owner)
        self.assertIsNotNone(self.lists(self.owner)[0]["voided_at"])
        with self.assertRaises(HTTPException) as caught:
            api.add_tracking_items(self.list_id, self.orders(["5101-A3"]), self.session, self.owner)
        self.assertEqual(caught.exception.status_code, 409)
        status.voided = False
        api.set_tracking_status(status, self.session, self.owner)
        self.assertIsNone(self.lists(self.owner)[0]["voided_at"])

    def test_only_owner_or_superuser_can_edit(self):
        rename = api.TrackingRename(name="改名")
        with self.assertRaises(HTTPException) as caught:
            api.rename_tracking_list(self.list_id, rename, self.session, self.other)
        self.assertEqual(caught.exception.status_code, 403)
        self.other.is_superuser = True
        api.rename_tracking_list(self.list_id, rename, self.session, self.other)
        self.assertEqual(self.lists(self.owner)[0]["name"], "改名")

    def test_rows_keep_orders_missing_from_erp(self):
        connection = Mock()
        connection.execute.return_value.mappings.return_value.all.return_value = [
            {"WO": "5101-A1", "PART_NO": "P1"}
        ]
        rows = api.read_tracking_rows(self.list_id, self.session, self.other, connection, page=1)
        self.assertEqual([(r.wo, r.part_no) for r in rows], [("5101-A1", "P1"), ("5101-A2", None)])
        self.assertEqual(api.read_tracking_rows(self.list_id, self.session, self.other, connection, page=2), [])

    def test_erp_query_fits_openquery_limit(self):
        longest = ["A" * 50] * api.ROWS_PER_PAGE
        self.assertLess(len(api._erp_query(longest)), 8000)

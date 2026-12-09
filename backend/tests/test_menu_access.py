"""選單清單的角色與使用者彙整測試：替代資料庫 Session，不連任何資料庫。"""

import uuid
from unittest import TestCase
from unittest.mock import Mock

from app.api.routes.system_menus import read_menus
from app.models import Menu


class MenuAccessTests(TestCase):
    def test_roles_and_users_are_grouped_by_menu(self):
        granted = Menu(key="a", label="A", created_at="2026-01-01T00:00:00Z")
        empty = Menu(key="b", label="B", created_at="2026-01-01T00:00:00Z")
        count, menus, roles, users = Mock(), Mock(), Mock(), Mock()
        count.one.return_value = 2
        menus.all.return_value = [granted, empty]
        # SQL Server 回傳的 GUID 字串可能是大寫
        menu_id = str(granted.id).upper()
        roles.mappings.return_value = [
            {"menu_id": menu_id, "code": "viewer", "name": "檢視者", "is_active": False}
        ]
        users.mappings.return_value = [
            {
                "menu_id": menu_id,
                "account_no": "A001",
                "full_name": "王小明",
                "is_active": True,
                "override_allow": 1,
            }
        ]
        session = Mock()
        session.exec.side_effect = [count, menus]
        session.execute.side_effect = [roles, users]

        result = read_menus(session)

        self.assertEqual(result.data[0].roles, ["檢視者 (viewer)（停用）"])
        self.assertEqual(result.data[0].users, ["王小明 (A001) · 個別允許"])
        self.assertEqual((result.data[1].roles, result.data[1].users), ([], []))
        session.commit.assert_not_called()

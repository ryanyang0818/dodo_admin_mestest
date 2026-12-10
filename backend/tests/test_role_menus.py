"""角色選單指派測試：替代資料庫 Session，不異動任何資料庫。"""

import uuid
from unittest import TestCase
from unittest.mock import Mock

from fastapi import HTTPException

from app.api.routes.role_report import RoleMenusUpdate, updateRoleMenus
from app.models import RoleMenu


class RoleMenusTests(TestCase):
    def setUp(self):
        self.role_id = uuid.uuid4()
        self.granted = uuid.uuid4()
        self.other = uuid.uuid4()
        self.link = RoleMenu(role_id=self.role_id, menu_id=self.granted)
        self.session = Mock()

    def update(self, found=(), **body):
        links, menus = Mock(), Mock()
        links.all.return_value = [self.link]
        menus.all.return_value = list(found)
        self.session.exec.side_effect = [links, menus]
        updateRoleMenus(self.session, self.role_id, RoleMenusUpdate(**body))

    def test_apply_difference(self):
        self.update(
            found=[self.other],
            add_menu_ids=[self.other],
            remove_menu_ids=[self.granted],
        )
        added = self.session.add.call_args.args[0]
        self.assertEqual((added.role_id, added.menu_id), (self.role_id, self.other))
        self.session.delete.assert_called_once_with(self.link)
        self.session.commit.assert_called_once()

    def test_existing_and_absent_are_ignored(self):
        self.update(add_menu_ids=[self.granted], remove_menu_ids=[self.other])
        self.session.add.assert_not_called()
        self.session.delete.assert_not_called()

    def test_invalid_requests_do_not_write(self):
        cases = [
            (422, {"add_menu_ids": [self.granted], "remove_menu_ids": [self.granted]}),
            (404, {"add_menu_ids": [self.other]}),
        ]
        for status, body in cases:
            with self.assertRaises(HTTPException) as caught:
                self.update(**body)
            self.assertEqual(caught.exception.status_code, status)
        self.session.get.return_value = None
        with self.assertRaises(HTTPException) as caught:
            self.update(add_menu_ids=[self.other])
        self.assertEqual(caught.exception.status_code, 404)
        self.session.commit.assert_not_called()

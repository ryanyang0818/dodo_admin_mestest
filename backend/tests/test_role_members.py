"""角色成員指派測試：替代資料庫 Session，不異動任何資料庫。"""

import uuid
from unittest import TestCase
from unittest.mock import Mock

from fastapi import HTTPException

from app.api.routes.role_report import RoleMembersUpdate, updateRoleMembers
from app.models import UserRole


class RoleMembersTests(TestCase):
    def setUp(self):
        self.role_id = uuid.uuid4()
        self.member = uuid.uuid4()
        self.newcomer = uuid.uuid4()
        self.link = UserRole(user_id=self.member, role_id=self.role_id)
        self.session = Mock()

    def update(self, found=(), **body):
        links, users = Mock(), Mock()
        links.all.return_value = [self.link]
        users.all.return_value = list(found)
        self.session.exec.side_effect = [links, users]
        updateRoleMembers(self.session, self.role_id, RoleMembersUpdate(**body))

    def test_apply_difference(self):
        self.update(
            found=[self.newcomer],
            add_user_ids=[self.newcomer],
            remove_user_ids=[self.member],
        )
        added = self.session.add.call_args.args[0]
        self.assertEqual((added.user_id, added.role_id), (self.newcomer, self.role_id))
        self.session.delete.assert_called_once_with(self.link)
        self.session.commit.assert_called_once()

    def test_existing_and_absent_are_ignored(self):
        self.update(add_user_ids=[self.member], remove_user_ids=[self.newcomer])
        self.session.add.assert_not_called()
        self.session.delete.assert_not_called()

    def test_invalid_requests_do_not_write(self):
        cases = [
            (422, {"add_user_ids": [self.member], "remove_user_ids": [self.member]}),
            (404, {"add_user_ids": [self.newcomer]}),
        ]
        for status, body in cases:
            with self.assertRaises(HTTPException) as caught:
                self.update(**body)
            self.assertEqual(caught.exception.status_code, status)
        self.session.get.return_value = None
        with self.assertRaises(HTTPException) as caught:
            self.update(add_user_ids=[self.newcomer])
        self.assertEqual(caught.exception.status_code, 404)
        self.session.commit.assert_not_called()

"""登入契約測試：替代資料庫 Session，不異動任何資料庫。"""

from unittest import TestCase
from unittest.mock import Mock

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.deps import get_db
from app.api.routes import login
from app.models import User, UserPublic


class AccountLoginTests(TestCase):
    def setUp(self):
        self.user = User(
            email="1150007",
            account_no="1150007",
            password="1150007",
            hashed_password="unused",
        )
        self.session = Mock()
        self.session.exec.return_value.all.return_value = [self.user]
        app = FastAPI()
        app.include_router(login.router)
        app.dependency_overrides[get_db] = lambda: self.session
        self.client = TestClient(app)

    def request(self, password="1150007"):
        return self.client.post(
            "/login/access-token", data={"username": "1150007", "password": password}
        )

    def test_short_password_and_account_lookup(self):
        response = self.request()
        self.assertEqual(response.status_code, 200)
        self.assertIn("access_token", response.json())
        statement = self.session.exec.call_args.args[0]
        self.assertIn("account_no", str(statement.whereclause))
        self.assertNotIn("email", str(statement.whereclause))
        self.session.commit.assert_called_once()

    def test_wrong_password_no_write(self):
        self.assertEqual(self.request("wrong").status_code, 400)
        self.session.commit.assert_not_called()

    def test_null_password_no_fallback(self):
        self.user.password = None
        self.assertEqual(self.request().status_code, 400)
        self.session.commit.assert_not_called()

    def test_missing_or_duplicate_account(self):
        for rows in ([], [self.user, self.user]):
            self.session.exec.return_value.all.return_value = rows
            self.assertEqual(self.request().status_code, 400)
        self.session.commit.assert_not_called()

    def test_disabled_no_login_timestamp(self):
        self.user.is_active = False
        self.assertEqual(self.request().status_code, 400)
        self.assertIsNone(self.user.last_login_at)
        self.session.commit.assert_not_called()

    def test_public_user_accepts_imported_email_without_secrets(self):
        result = UserPublic.model_validate(self.user).model_dump()
        self.assertEqual(result["email"], "1150007")
        self.assertNotIn("password", result)
        self.assertNotIn("hashed_password", result)
        self.assertNotIn("password", self.user.model_dump())

"""Rotate the local classroom verifier. Inputs are never CLI arguments."""
from base64 import b64encode
from getpass import getpass, GetPassWarning
from hashlib import pbkdf2_hmac
import json
from pathlib import Path
import re
import secrets
import warnings

TARGET = Path(__file__).resolve().parents[1] / "learning" / "teacher-access.mjs"


def with_verifier(source, value):
    salt = secrets.token_bytes(16)
    iterations = 600_000
    digest = pbkdf2_hmac("sha256", value.encode("utf-8"), salt, iterations, dklen=32)
    params = dict(iterations=iterations, salt=b64encode(salt).decode(),
                  digest=b64encode(digest).decode())
    result, count = re.subn(r"^const verifier = \{.*\};$",
                            "const verifier = " + json.dumps(params) + ";",
                            source, flags=re.M)
    if count != 1:
        raise ValueError("照合データの位置を確認してください。")
    return result


if __name__ == "__main__":
    warnings.simplefilter("error", GetPassWarning)
    value = getpass("新しい教員用パスワード: ")
    if not value or value != getpass("確認のため再入力: "):
        raise SystemExit("入力が空か一致しません。変更しませんでした。")
    TARGET.write_text(with_verifier(TARGET.read_text(encoding="utf-8"), value),
                      encoding="utf-8")
    print("照合データを更新しました。検証・再生成後、新しいビルドを公開してください。")

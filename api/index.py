"""Vercel 進入點（ADR 0010）：把後端的 FastAPI app 當成 Python 函式。

vercel.json 把 /api/* 全部轉到這裡；app 本身用的路徑還是 /api/v1/...，不用另外改。
後端程式放在 backend/，所以先把它加進 import 路徑。
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))

from app.main import app  # noqa: E402,F401  Vercel 會找這個名字叫 app 的 ASGI 應用程式

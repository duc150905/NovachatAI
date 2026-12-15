"""
Chạy lệnh `modal` nhưng kiểm tra chứng chỉ HTTPS bằng kho của HỆ ĐIỀU HÀNH.

    python deploy/modal/modal_cli.py deploy deploy/modal/ollama_app.py
    (thay cho: modal deploy deploy/modal/ollama_app.py)

Vì sao có file này: thư viện Modal kiểm tra chứng chỉ bằng bộ `certifi` đi
kèm. Trên máy có phần mềm diệt virus giải mã HTTPS (Avast "Web/Mail Shield"),
kết nối tới Modal mang chứng chỉ của phần mềm đó, `certifi` không biết nên từ
chối, và lệnh nào cũng báo "Could not connect to the Modal server".

`truststore` (cũng là thứ `pip` dùng) bắt Python hỏi kho chứng chỉ của Windows,
nơi phần mềm diệt virus đã tự thêm mình vào. Vẫn kiểm tra đầy đủ, chỉ đổi NGUỒN
tin cậy. Tuyệt đối không "sửa" bằng cách tắt kiểm tra chứng chỉ.

Máy không bị chặn thì gọi thẳng `modal` như bình thường, file này vô hại.
"""

import sys

import truststore

truststore.inject_into_ssl()

from modal.__main__ import main  # noqa: E402  (phải nạp SAU khi đã thay ssl)

if __name__ == "__main__":
    sys.argv[0] = "modal"
    sys.exit(main())

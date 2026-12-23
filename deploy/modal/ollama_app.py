"""
Ollama trên GPU của Modal: model tự host mà không cần laptop bật.

    NovaChat ──(proxy token)──► Modal ──► Ollama ──► model trong Volume

Ba lệnh, chạy từ thư mục gốc của dự án:

    modal run --detach deploy/modal/ollama_app.py::pull  # tải model vào Volume (một lần, chạy CPU)
    modal deploy deploy/modal/ollama_app.py              # đưa server lên, in ra địa chỉ
    modal app stop novachat-ollama                       # gỡ hẳn server khi không dùng nữa

Máy có phần mềm diệt virus chặn HTTPS thì thay `modal` bằng
`python deploy/modal/modal_cli.py`.

Vì sao chọn cách này (đọc trong tài liệu Modal, 14/12/2026):

* `@app.server` MẶC ĐỊNH bắt xác thực. Request không kèm proxy token bị
  proxy của Modal trả 401 và KHÔNG được tính vào việc bật container, nên
  người lạ biết địa chỉ cũng không đánh thức được GPU, không đốt được credit.
  NovaChat gửi token sẵn qua `OLLAMA_API_KEY` dạng `Bearer wk-….ws-…`.
* `scaledown_window`: hết người dùng bao lâu thì tắt GPU. Ngắn thì đỡ tốn,
  dài thì người sau đỡ phải chờ khởi động nguội.
* `max_containers=1`: không bao giờ chạy song song hai GPU. Đây là phanh chi
  phí thứ hai, ngoài giới hạn chi tiêu đặt trên trang Modal.
"""

import json
import os
import subprocess
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import modal

MINUTES = 60
OLLAMA_PORT = 11434
MODELS_DIR = "/models"

# Đổi danh sách này rồi chạy lại `pull` là đủ; model đã có sẽ không tải lại.
MODELS = [
    "qwen3:14b",
    "qwen3-vl:8b-instruct",
    "qwen2.5-coder:14b",
    # Đổi chữ thành vector để tìm đoạn trong tài liệu dài (src/lib/rag/). Chiếm
    # 0,7 GB VRAM, nằm chung được với từng model ở trên (đo 23/12/2026).
    "bge-m3",
]

# Model nạp sẵn vào VRAM khi container bật — model trả lời câu hỏi chữ.
PRELOAD_MODEL = "qwen3:14b"
READ_THREADS = 32

# Cùng phiên bản Ollama với máy phát triển, để hành vi khi đo trên GPU và khi
# thử trên laptop không lệch nhau vì khác phiên bản.
image = (
    modal.Image.from_registry("ollama/ollama:0.40.22", add_python="3.12")
    .entrypoint([])  # image gốc tự chạy `ollama`; để Modal tự quyết lệnh khởi động
    .env(
        {
            "OLLAMA_HOST": f"0.0.0.0:{OLLAMA_PORT}",
            "OLLAMA_MODELS": MODELS_DIR,
            # Ngữ cảnh mặc định của Ollama chỉ 4096 token, và tràn thì nó lặng
            # lẽ cắt phần đầu cuộc trò chuyện. Số này phải khớp với
            # LOCAL_CONTEXT_TOKENS trong src/lib/local-context.ts.
            "OLLAMA_CONTEXT_LENGTH": "16384",
            # Giữ model trong VRAM suốt đời container. Container tắt thì tự mất,
            # nên không cần Ollama tự nhả model sau 5 phút như mặc định.
            "OLLAMA_KEEP_ALIVE": "-1",
            # ĐỪNG BỎ. Ollama tự chọn bản cuda_v13, mà bản đó không có sẵn mã máy
            # cho đời GPU T4, nên driver phải BIÊN DỊCH LẠI ở mỗi container mới.
            # Đo 15/12/2026 với qwen3:14b: nạp 90s + câu đầu 104s, so với 7s + 4s
            # khi ép dùng cuda_v12. Trông y như ổ đĩa chậm, nhưng không phải: chép
            # model ra đĩa nội bộ vẫn chậm đúng bằng thế. Đổi sang GPU khác thì đo
            # lại xem còn cần dòng này không.
            "OLLAMA_LLM_LIBRARY": "cuda_v12",
            # Trả lời 2 người cùng lúc. Mặc định của Ollama là 1: mọi câu hỏi xếp
            # hàng sau câu đang trả lời. Mỗi chỗ có đủ 16384 token riêng.
            # Đo 15/12/2026, 5 người hỏi cùng lúc: người cuối chờ 25s → 15s. Để 4
            # thì model tràn khỏi GPU và mỗi người chỉ còn 8 token/giây.
            "OLLAMA_NUM_PARALLEL": "2",
            # Nén phần nhớ ngữ cảnh (KV cache) từ 16 xuống 8 bit; cần flash
            # attention mới có tác dụng. ĐỪNG BỎ khi còn để 2 chỗ: thiếu nó thì
            # qwen2.5-coder:14b tràn 3 lớp sang CPU. Đã so với bản không nén trên
            # tài liệu 12.000 token và 4 ảnh một lượt: câu trả lời giống nhau.
            "OLLAMA_FLASH_ATTENTION": "1",
            "OLLAMA_KV_CACHE_TYPE": "q8_0",
        }
    )
)

models_volume = modal.Volume.from_name("novachat-ollama-models", create_if_missing=True)

app = modal.App("novachat-ollama")


def start_ollama() -> subprocess.Popen:
    """Chạy `ollama serve` rồi chờ tới khi nó trả lời được."""
    proc = subprocess.Popen(["ollama", "serve"])
    deadline = time.time() + 60
    while time.time() < deadline:
        if proc.poll() is not None:
            raise RuntimeError(f"ollama serve thoát sớm với mã {proc.returncode}")
        try:
            urllib.request.urlopen(f"http://127.0.0.1:{OLLAMA_PORT}/api/version", timeout=2)
            return proc
        except OSError:
            time.sleep(0.5)
    proc.kill()
    raise RuntimeError("ollama serve không lên trong 60 giây")


def read_ahead(name: str) -> None:
    """
    Đọc trước file model bằng nhiều luồng để nó nằm sẵn trong RAM (page cache).

    Volume là ổ đĩa MẠNG: đọc nhiều đoạn cùng lúc thì nhanh hơn đọc tuần tự.
    Đo 15/12/2026: 9,3 GB của qwen3:14b mất 4–15 giây với 32 luồng.
    """
    repo, tag = name.split(":")
    with open(f"{MODELS_DIR}/manifests/registry.ollama.ai/library/{repo}/{tag}") as f:
        layers = json.load(f)["layers"]
    chunk = 64 * 1024 * 1024
    jobs = [
        (f"{MODELS_DIR}/blobs/{layer['digest'].replace(':', '-')}", offset)
        for layer in layers
        for offset in range(0, layer["size"], chunk)
    ]

    def read(job: tuple[str, int]) -> int:
        path, offset = job
        fd = os.open(path, os.O_RDONLY)
        try:
            done = 0
            while done < chunk:
                data = os.pread(fd, min(8 * 1024 * 1024, chunk - done), offset + done)
                if not data:
                    break
                done += len(data)
            return done
        finally:
            os.close(fd)

    started = time.time()
    with ThreadPoolExecutor(READ_THREADS) as pool:
        total = sum(pool.map(read, jobs))
    print(f"[novachat] đọc trước {name}: {total / 1e9:.1f} GB / {time.time() - started:.1f}s", flush=True)


def load_into_vram(name: str) -> None:
    """Gọi Ollama với prompt rỗng: nó chỉ nạp model vào VRAM, không sinh chữ."""
    started = time.time()
    request = urllib.request.Request(
        f"http://127.0.0.1:{OLLAMA_PORT}/api/generate",
        data=json.dumps({"model": name}).encode(),
        headers={"content-type": "application/json"},
    )
    urllib.request.urlopen(request, timeout=4 * MINUTES).read()
    print(f"[novachat] nạp {name} vào VRAM: {time.time() - started:.1f}s", flush=True)


@app.function(image=image, volumes={MODELS_DIR: models_volume}, timeout=60 * MINUTES)
def pull():
    """Tải model vào Volume. Chạy trên CPU: tải file thì không cần GPU."""
    proc = start_ollama()
    try:
        for name in MODELS:
            print(f"== {name}", flush=True)
            subprocess.run(["ollama", "pull", name], check=True)
        subprocess.run(["ollama", "list"], check=True)
    finally:
        proc.terminate()
        proc.wait(timeout=30)
    # Ghi xuống Volume để container GPU sau này đọc thấy.
    models_volume.commit()


@app.server(
    image=image,
    gpu="T4",
    volumes={MODELS_DIR: models_volume},
    port=OLLAMA_PORT,
    min_containers=0,  # không ai dùng thì không có GPU nào chạy
    max_containers=1,
    scaledown_window=5 * MINUTES,
    startup_timeout=5 * MINUTES,
    # Nhiều hơn OLLAMA_NUM_PARALLEL là cố ý: 2 request chạy, số còn lại xếp hàng
    # trong Ollama.
    target_concurrency=4,
)
class OllamaServer:
    @modal.enter()
    def start(self):
        # Chỉ báo "sẵn sàng" khi model chính đã nằm trong VRAM. Trước lúc đó
        # Modal trả 503 ngay lập tức, và NovaChat hiểu 503 là "đang khởi động"
        # rồi tự chờ (src/lib/model-wakeup.ts) — một trạng thái duy nhất, thay vì
        # "server lên rồi nhưng câu đầu treo thêm hai phút".
        read_ahead(PRELOAD_MODEL)
        self.proc = start_ollama()
        load_into_vram(PRELOAD_MODEL)

    @modal.exit()
    def stop(self):
        self.proc.terminate()
        try:
            self.proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            self.proc.kill()

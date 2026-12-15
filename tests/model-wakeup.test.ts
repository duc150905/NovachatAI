import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forgetAwake, wakeModelServer } from "@/lib/model-wakeup";

const MODEL = "qwen3:14b";
const ready = () => Response.json({ data: [{ id: MODEL }, { id: "khac" }] });
// Đúng thân và mã mà proxy của Modal trả khi không container nào đang chạy.
const asleep = () => Response.json({ error: "no upstreams available" }, { status: 503 });

const fetchMock = vi.fn<typeof fetch>();
const wake = (extra: Partial<Parameters<typeof wakeModelServer>[0]> = {}) =>
  wakeModelServer({ baseURL: "https://gpu.test/v1", apiKey: "khoa", modelId: MODEL, pollMs: 1, ...extra });

beforeEach(() => {
  forgetAwake();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe("wakeModelServer", () => {
  it("503 là đang khởi động: hỏi lại tới khi server dậy, có kèm token", async () => {
    fetchMock.mockResolvedValueOnce(asleep()).mockResolvedValueOnce(asleep()).mockResolvedValueOnce(ready());
    expect(await wake()).toEqual({ state: "ready" });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[0][0]).toBe("https://gpu.test/v1/models");
    expect(fetchMock.mock.calls[0][1]?.headers).toEqual({ Authorization: "Bearer khoa" });
  });

  it("503 mãi thì bỏ cuộc khi hết giờ", async () => {
    fetchMock.mockImplementation(async () => asleep());
    expect(await wake({ timeoutMs: 20 })).toMatchObject({ state: "unavailable" });
  });

  it.each([401, 404, 500])("HTTP %i thì bỏ cuộc ngay, không hỏi lại", async (status) => {
    fetchMock.mockImplementation(async () => new Response("", { status }));
    expect(await wake()).toEqual({ state: "unavailable", reason: `server trả HTTP ${status}` });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("không kết nối được thì bỏ cuộc ngay", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    expect(await wake()).toMatchObject({ state: "unavailable", reason: expect.stringContaining("fetch failed") });
  });

  it("server sống nhưng chưa tải model thì coi như không dùng được", async () => {
    fetchMock.mockImplementation(async () => Response.json({ data: [{ id: "khac" }] }));
    expect(await wake()).toMatchObject({ state: "unavailable", reason: expect.stringContaining(MODEL) });
  });

  it("vừa thấy thức thì không hỏi lại, cho tới khi forgetAwake", async () => {
    fetchMock.mockImplementation(async () => ready());
    await wake();
    await wake();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    forgetAwake();
    await wake();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("bấm Dừng lúc đang chờ thì thôi chờ", async () => {
    const controller = new AbortController();
    fetchMock.mockImplementation(async () => asleep());
    const pending = wake({ signal: controller.signal, pollMs: 60_000 });
    setTimeout(() => controller.abort(), 10);
    expect(await pending).toEqual({ state: "aborted" });
  });
});

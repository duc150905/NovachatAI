/**
 * Chuyển một công thức LaTeX thành chữ đọc được, cho hai đầu ra KHÔNG vẽ được
 * toán: PDF và Word.
 *
 * Màn hình dùng KaTeX nên hiện công thức thật. PDF thì chạy `@react-pdf` và
 * Word chạy thư viện `docx` — không bên nào có bộ dựng toán, và nhét cả một bộ
 * vào để in đẹp vài ký hiệu là cái giá quá đắt.
 *
 * Nếu không có tệp này thì bật LaTeX lên sẽ làm bản xuất TỆ HƠN hiện tại: chỗ
 * nào đang in "O(n log n)" sẽ thành "$O(n \log n)$", tức là thêm cả dấu đô la
 * lẫn gạch chéo vào giữa câu. Đó chính là lý do system prompt từng cấm LaTeX.
 *
 * KHÔNG cố gắng thành một bộ chuyển đổi LaTeX đầy đủ. Nó xử lý những gì thật sự
 * xuất hiện trong câu trả lời của một trợ lý chat — ký hiệu độ phức tạp, phân
 * số, căn, mũ, chỉ số dưới, chữ Hy Lạp, toán tử so sánh — và để nguyên phần còn
 * lại thay vì đoán bừa. Chữ nguyên gốc vẫn đọc được; đoán sai thì không.
 */

/** Lệnh một-đối-một sang ký tự Unicode. */
const SYMBOLS: Record<string, string> = {
  times: "×", cdot: "·", div: "÷", pm: "±", mp: "∓",
  le: "≤", leq: "≤", ge: "≥", geq: "≥", ne: "≠", neq: "≠",
  approx: "≈", equiv: "≡", sim: "~", propto: "∝",
  infty: "∞", partial: "∂", nabla: "∇",
  sum: "∑", prod: "∏", int: "∫",
  in: "∈", notin: "∉", subset: "⊂", subseteq: "⊆", cup: "∪", cap: "∩",
  forall: "∀", exists: "∃", emptyset: "∅",
  rightarrow: "→", to: "→", leftarrow: "←", leftrightarrow: "↔",
  Rightarrow: "⇒", Leftrightarrow: "⇔",
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ε",
  zeta: "ζ", eta: "η", theta: "θ", lambda: "λ", mu: "μ", pi: "π", rho: "ρ",
  sigma: "σ", tau: "τ", phi: "φ", chi: "χ", psi: "ψ", omega: "ω",
  Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Sigma: "Σ", Phi: "Φ",
  Omega: "Ω",
  ldots: "…", dots: "…", cdots: "…",
};

/**
 * Lệnh chỉ cần bỏ dấu gạch chéo: `\log` → `log`.
 *
 * Đây là nhóm quan trọng nhất trong thực tế — `O(n \log n)` là công thức xuất
 * hiện nhiều nhất trong câu trả lời về thuật toán.
 */
const BARE_WORDS = new Set([
  "log", "ln", "lg", "exp", "min", "max", "sin", "cos", "tan", "arcsin",
  "arccos", "arctan", "lim", "sup", "inf", "det", "dim", "deg", "gcd", "mod",
  "text", "mathrm", "mathbf", "mathit", "operatorname",
]);

const SUPERSCRIPT: Record<string, string> = {
  "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴",
  "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹",
  "+": "⁺", "-": "⁻", n: "ⁿ", i: "ⁱ",
};

const SUBSCRIPT: Record<string, string> = {
  "0": "₀", "1": "₁", "2": "₂", "3": "₃", "4": "₄",
  "5": "₅", "6": "₆", "7": "₇", "8": "₈", "9": "₉",
  "+": "₊", "-": "₋", i: "ᵢ", j: "ⱼ", n: "ₙ", k: "ₖ",
};

/** `{...}` hoặc một ký tự đơn — đối số của mũ, chỉ số dưới, phân số, căn. */
function readGroup(text: string, at: number): { body: string; next: number } | null {
  if (at >= text.length) return null;
  if (text[at] !== "{") return { body: text[at], next: at + 1 };

  let depth = 0;
  for (let i = at; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}") {
      depth--;
      if (depth === 0) return { body: text.slice(at + 1, i), next: i + 1 };
    }
  }
  // Ngoặc không đóng: trả về phần còn lại thay vì bỏ cuộc, để không nuốt chữ.
  return { body: text.slice(at + 1), next: text.length };
}

/** Đổi sang ký tự mũ/chỉ số Unicode, hoặc trả null nếu có ký tự không đổi được. */
function toScript(body: string, table: Record<string, string>): string | null {
  let out = "";
  for (const char of body) {
    const mapped = table[char];
    if (!mapped) return null;
    out += mapped;
  }
  return out;
}

export function texToText(tex: string): string {
  let out = "";
  let i = 0;

  while (i < tex.length) {
    const char = tex[i];

    if (char === "\\") {
      const match = /^[a-zA-Z]+/.exec(tex.slice(i + 1));
      if (!match) {
        // `\{`, `\%`, `\,`… — dấu gạch chéo thoát một ký tự. Bỏ gạch chéo, giữ
        // ký tự; riêng `\,` `\;` `\!` là khoảng trắng của TeX nên bỏ hẳn.
        const escaped = tex[i + 1] ?? "";
        out += ",;!: ".includes(escaped) ? " " : escaped;
        i += 2;
        continue;
      }

      const name = match[0];
      i += 1 + name.length;

      if (name === "frac" || name === "dfrac" || name === "tfrac") {
        const num = readGroup(tex, i);
        const den = num ? readGroup(tex, num.next) : null;
        if (num && den) {
          // Bọc ngoặc quanh vế nhiều hơn một ký tự: "a+b/c" đọc ra nghĩa khác
          // hẳn "(a+b)/c".
          const wrap = (body: string) => {
            const inner = texToText(body);
            return inner.length > 1 ? `(${inner})` : inner;
          };
          out += `${wrap(num.body)}/${wrap(den.body)}`;
          i = den.next;
          continue;
        }
      }

      if (name === "sqrt") {
        const arg = readGroup(tex, i);
        if (arg) {
          const inner = texToText(arg.body);
          out += inner.length > 1 ? `√(${inner})` : `√${inner}`;
          i = arg.next;
          continue;
        }
      }

      if (SYMBOLS[name]) {
        out += SYMBOLS[name];
        continue;
      }

      if (BARE_WORDS.has(name)) {
        // `\text{...}` và họ hàng: giữ nội dung, bỏ tên lệnh.
        const arg = tex[i] === "{" ? readGroup(tex, i) : null;
        if (arg) {
          out += texToText(arg.body);
          i = arg.next;
        } else {
          out += name;
        }
        continue;
      }

      // Lệnh không biết: giữ nguyên tên, bỏ gạch chéo. Đọc được, và không giả
      // vờ hiểu thứ mình không hiểu.
      out += name;
      continue;
    }

    if (char === "^" || char === "_") {
      const arg = readGroup(tex, i + 1);
      if (arg) {
        const table = char === "^" ? SUPERSCRIPT : SUBSCRIPT;
        const scripted = toScript(texToText(arg.body), table);
        // Không đổi được sang ký tự Unicode thì giữ nguyên cú pháp TeX: "x^{2n}"
        // vẫn đọc ra được, còn bịa một cách hiển thị khác thì không.
        out += scripted ?? `${char}${arg.body.length > 1 ? `(${texToText(arg.body)})` : texToText(arg.body)}`;
        i = arg.next;
        continue;
      }
    }

    if (char === "{" || char === "}") {
      // Ngoặc gom nhóm của TeX không mang nghĩa gì khi đã thành chữ thường.
      i += 1;
      continue;
    }

    out += char;
    i += 1;
  }

  // Gộp khoảng trắng thừa, nhưng KHÔNG nuốt dấu cách đứng ngay sau tên lệnh như
  // TeX thật làm. Với TeX, dấu cách đó chỉ là dấu báo hết tên lệnh, nên
  // "\pi r^2" hiện ra "πr²"; bản này cho ra "π r²".
  //
  // Cố ý chọn vậy: nuốt dấu cách sẽ biến "\log n" thành "logn" — mà đó lại là
  // công thức xuất hiện nhiều nhất trong câu trả lời của app này. Một dấu cách
  // thừa vô hại đổi lấy việc ký hiệu độ phức tạp luôn đọc đúng là đáng.
  return out.replace(/\s+/g, " ").trim();
}

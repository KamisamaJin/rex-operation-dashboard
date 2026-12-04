export function csv(text) {
  const s = text.replace(/^\uFEFF/, "");
  let rows = [],
    row = [],
    cell = "",
    quoted = false,
    closed = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch !== '"') {
        cell += ch;
        continue;
      }
      if (s[i + 1] === '"') {
        cell += '"';
        i++;
      } else {
        quoted = false;
        closed = true;
      }
      continue;
    }
    if (ch === "," || ch === "\n" || ch === "\r") {
      row.push(cell);
      cell = "";
      closed = false;
      if (ch !== ",") {
        if (ch === "\r" && s[i + 1] === "\n") i++;
        rows.push(row);
        row = [];
      }
      continue;
    }
    if (closed) throw Error("CSV 引号后的内容无效");
    if (ch === '"') {
      if (cell) throw Error("CSV 引号位置无效");
      quoted = true;
    } else cell += ch;
  }
  if (quoted) throw Error("CSV 引号未闭合");
  row.push(cell);
  rows.push(row);
  return rows;
}
async function unzip(buffer) {
  const b = new Uint8Array(buffer),
    v = new DataView(buffer),
    u16 = (n) => v.getUint16(n, true),
    u32 = (n) => v.getUint32(n, true);
  let end = b.length - 22;
  while (end >= Math.max(0, b.length - 65557) && u32(end) !== 0x06054b50) end--;
  if (end < 0 || u32(end) !== 0x06054b50) throw Error("无效的 XLSX 压缩包");
  const entries = new Map();
  let pos = u32(end + 16);
  const len = u16(end + 10);
  if (len > 2500) throw Error("工作簿文件过多");
  for (let i = 0; i < len; i++) {
    if (u32(pos) !== 0x02014b50) throw Error("XLSX 目录损坏");
    const nameLen = u16(pos + 28);
    const name = new TextDecoder().decode(
      b.subarray(pos + 46, pos + 46 + nameLen),
    );
    entries.set(name, {
      method: u16(pos + 10),
      size: u32(pos + 20),
      out: u32(pos + 24),
      off: u32(pos + 42),
    });
    pos += 46 + nameLen + u16(pos + 30) + u16(pos + 32);
  }
  return async (path) => {
    const x = entries.get(path);
    if (!x) return null;
    if (x.out > 24e6) throw Error("工作表过大");
    const start = x.off + 30 + u16(x.off + 26) + u16(x.off + 28);
    const bytes = b.slice(start, start + x.size);
    let text;
    if (x.method === 0) text = new TextDecoder().decode(bytes);
    else if (x.method === 8) {
      const stream = new Blob([bytes])
        .stream()
        .pipeThrough(new DecompressionStream("deflate-raw"));
      const reader = stream.getReader(),
        chunks = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > 24e6) {
          await reader.cancel();
          throw Error("工作表过大");
        }
        chunks.push(value);
      }
      text = await new Blob(chunks).text();
    } else throw Error("不支持此 XLSX 压缩格式");
    const xml = new DOMParser().parseFromString(text, "application/xml");
    if (xml.querySelector("parsererror")) throw Error("工作簿 XML 无效");
    return xml;
  };
}
export async function readBook(file) {
  if (file.size > 12e6) throw Error("单个合作表请小于 12 MB");
  let sheets;
  if (file.name.toLowerCase().endsWith(".xlsx")) {
    const read = await unzip(await file.arrayBuffer());
    const workbook = await read("xl/workbook.xml"),
      rels = await read("xl/_rels/workbook.xml.rels");
    if (!workbook || !rels) throw Error("找不到工作簿");
    const strings = await read("xl/sharedStrings.xml");
    const dict = Array.from(
      strings?.getElementsByTagNameNS("*", "si") || [],
      (s) => s.textContent,
    );
    sheets = [];
    for (const sheet of workbook.getElementsByTagNameNS("*", "sheet")) {
      const rel = Array.from(
        rels.getElementsByTagNameNS("*", "Relationship"),
      ).find((r) => r.getAttribute("Id") === sheet.getAttribute("r:id"));
      if (
        !rel ||
        rel.getAttribute("TargetMode") === "External" ||
        !rel.getAttribute("Type")?.endsWith("/worksheet")
      )
        continue;
      const path = new URL(
        rel.getAttribute("Target"),
        "https://workbook.invalid/xl/",
      ).pathname.slice(1);
      const xml = await read(path);
      if (!xml) continue;
      const rows = [];
      for (const row of xml.getElementsByTagNameNS("*", "row")) {
        const values = [];
        for (const c of row.getElementsByTagNameNS("*", "c")) {
          const ci = c.getAttribute("r")?.match(/^[A-Z]+/)?.[0];
          if (!ci) continue;
          const index =
            [...ci].reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0) - 1;
          if (index > 1023) throw Error("工作表列数过多");
          const type = c.getAttribute("t"),
            raw = c.getElementsByTagNameNS("*", "v")[0]?.textContent || "";
          values[index] =
            type === "s"
              ? (dict[Number(raw)] ?? "")
              : type === "inlineStr"
                ? c.getElementsByTagNameNS("*", "is")[0]?.textContent || ""
                : raw;
        }
        const rn = Number(row.getAttribute("r") || rows.length + 1);
        if (!Number.isInteger(rn) || rn < 1 || rn > 100000)
          throw Error("超出支持的行数");
        rows[rn - 1] = Array.from(values, (x) => x || "");
      }
      if (rows.length)
        sheets.push({
          name: sheet.getAttribute("name"),
          rows: Array.from(rows, (r) => r || []),
        });
    }
  } else if (file.name.toLowerCase().endsWith(".csv"))
    sheets = [{ name: file.name, rows: csv(await file.text()) }];
  else throw Error("请选择 CSV 或 XLSX 文件");
  sheets = sheets.filter(
    (s) =>
      s.rows.length &&
      s.rows[0].some((h) => h.trim()) &&
      s.rows.slice(1).some((r) => r.some((v) => String(v).trim())),
  );
  if (!sheets.length) throw Error("首行需要列标题，其后至少一条数据");
  return sheets;
}

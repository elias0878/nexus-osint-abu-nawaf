// عارض Markdown صغير بلا تبعيات (عناوين · قوائم · جداول · مربعات تحقق · كود) — للدليل المضمّن
import type { ReactNode } from "react";

function inline(s: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push(s.slice(last, m.index));
    const t = m[0];
    out.push(
      t.startsWith("**") ? (
        <b key={k++} className="text-slate-100">
          {t.slice(2, -2)}
        </b>
      ) : (
        <code key={k++} className="mono rounded bg-slate-800 px-1 text-[0.9em] text-cyan-200" dir="ltr">
          {t.slice(1, -1)}
        </code>
      ),
    );
    last = m.index + t.length;
  }
  if (last < s.length) out.push(s.slice(last));
  return out;
}

export default function MiniMarkdown({ src }: { src: string }) {
  const lines = src.replace(/\r/g, "").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let key = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (l.startsWith("```")) {
      const buf: string[] = [];
      i++;
      while (i < lines.length && !lines[i].startsWith("```")) buf.push(lines[i++]);
      i++;
      blocks.push(
        <pre key={key++} dir="ltr" className="mono overflow-auto rounded-lg border border-slate-800 bg-slate-950 p-2 text-[11px] text-slate-300">
          {buf.join("\n")}
        </pre>,
      );
      continue;
    }
    if (/^#{1,4} /.test(l)) {
      const lvl = l.match(/^#+/)![0].length;
      const txt = l.replace(/^#+ /, "");
      const cls = lvl === 1 ? "text-lg font-black text-cyan-300 mt-2" : lvl === 2 ? "text-sm font-bold text-slate-100 mt-3" : "text-xs font-bold text-slate-200 mt-2";
      blocks.push(
        <div key={key++} className={cls}>
          {inline(txt)}
        </div>,
      );
      i++;
      continue;
    }
    if (l.startsWith("|")) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i].startsWith("|")) {
        const cells = lines[i].split("|").slice(1, -1).map((c) => c.trim());
        if (!cells.every((c) => /^:?-+:?$/.test(c))) rows.push(cells);
        i++;
      }
      blocks.push(
        <table key={key++} className="my-1 w-full text-right text-[11px]">
          <tbody>
            {rows.map((r, ri) => (
              <tr key={ri} className={`border-b border-slate-800 ${ri === 0 ? "text-slate-400" : ""}`}>
                {r.map((c, ci) => (
                  <td key={ci} className={`p-1 ${ri === 0 ? "font-bold" : ""}`}>
                    {inline(c)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>,
      );
      continue;
    }
    if (/^\s*([-*]|\d+\.) /.test(l)) {
      const items: string[] = [];
      const ordered = /^\s*\d+\. /.test(l);
      while (i < lines.length && /^\s*([-*]|\d+\.) /.test(lines[i])) items.push(lines[i++].replace(/^\s*([-*]|\d+\.) /, ""));
      const Tag = ordered ? "ol" : "ul";
      blocks.push(
        <Tag key={key++} className={`my-1 space-y-0.5 pr-5 text-xs text-slate-300 ${ordered ? "list-decimal" : "list-disc"}`}>
          {items.map((it, ii) => {
            const cb = it.match(/^\[( |x)\] (.*)$/);
            return <li key={ii}>{cb ? <span>{cb[1] === "x" ? "☑" : "☐"} {inline(cb[2])}</span> : inline(it)}</li>;
          })}
        </Tag>,
      );
      continue;
    }
    if (l.trim()) {
      blocks.push(
        <p key={key++} className="my-1 text-xs leading-relaxed text-slate-300">
          {inline(l)}
        </p>,
      );
    }
    i++;
  }
  return <div>{blocks}</div>;
}

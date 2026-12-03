"use client";

import React from "react";
import ReactMarkdown from "react-markdown";

interface RichMarkdownContentProps {
  content: string;
  className?: string;
}

interface ParsedSegment {
  type: "markdown" | "table";
  raw: string;
  headers?: string[];
  alignments?: Array<"left" | "center" | "right">;
  rows?: string[][];
}

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes("|") || !trimmed.includes("-")) return false;
  const cells = trimmed
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());
  if (cells.length === 0) return false;
  return cells.every((c) => /^:?-{2,}:?$/.test(c));
}

function parseTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

function parseAlignments(
  sepLine: string
): Array<"left" | "center" | "right"> {
  return parseTableRow(sepLine).map((c) => {
    if (c.startsWith(":") && c.endsWith(":")) return "center";
    if (c.endsWith(":")) return "right";
    return "left";
  });
}

/**
 * Splits markdown content into standard Markdown blocks and GFM Pipe Tables
 * while respecting fenced code blocks (```).
 */
function splitMarkdownAndTables(markdown: string): ParsedSegment[] {
  const lines = (markdown || "").split(/\r?\n/);
  const segments: ParsedSegment[] = [];
  let mdBuffer: string[] = [];
  let inCodeFence = false;
  let i = 0;

  const flushMarkdown = () => {
    if (mdBuffer.length > 0) {
      segments.push({
        type: "markdown",
        raw: mdBuffer.join("\n"),
      });
      mdBuffer = [];
    }
  };

  while (i < lines.length) {
    const line = lines[i];

    if (line.trim().startsWith("```")) {
      inCodeFence = !inCodeFence;
      mdBuffer.push(line);
      i++;
      continue;
    }

    if (
      !inCodeFence &&
      line.trim().includes("|") &&
      i + 1 < lines.length &&
      isTableSeparatorLine(lines[i + 1])
    ) {
      flushMarkdown();
      const headers = parseTableRow(line);
      const alignments = parseAlignments(lines[i + 1]);
      i += 2;
      const rows: string[][] = [];
      while (
        i < lines.length &&
        lines[i].trim().includes("|") &&
        !lines[i].trim().startsWith("```")
      ) {
        rows.push(parseTableRow(lines[i]));
        i++;
      }
      segments.push({
        type: "table",
        raw: "",
        headers,
        alignments,
        rows,
      });
      continue;
    }

    mdBuffer.push(line);
    i++;
  }

  flushMarkdown();
  return segments;
}

const markdownComponents: any = {
  h1: ({ children }: any) => (
    <h1 className="text-base font-bold text-slate-900 mt-3 mb-1.5 pb-1 border-b border-slate-200 first:mt-0">
      {children}
    </h1>
  ),
  h2: ({ children }: any) => (
    <h2 className="text-sm font-bold text-slate-900 mt-3 mb-1.5 first:mt-0">
      {children}
    </h2>
  ),
  h3: ({ children }: any) => (
    <h3 className="text-xs font-bold text-slate-800 mt-2.5 mb-1 first:mt-0">
      {children}
    </h3>
  ),
  p: ({ children }: any) => (
    <p className="text-xs text-slate-700 leading-relaxed mb-2 last:mb-0">
      {children}
    </p>
  ),
  ul: ({ children }: any) => (
    <ul className="list-disc list-inside space-y-1 text-xs text-slate-700 mb-2 pl-1">
      {children}
    </ul>
  ),
  ol: ({ children }: any) => (
    <ol className="list-decimal list-inside space-y-1 text-xs text-slate-700 mb-2 pl-1">
      {children}
    </ol>
  ),
  blockquote: ({ children }: any) => (
    <blockquote className="border-l-4 border-brand-teal bg-brand-teal/5 px-3.5 py-2 rounded-r-lg my-2 text-xs text-slate-700">
      {children}
    </blockquote>
  ),
  code: ({ inline, className, children, ...props }: any) => {
    const isBlock = Boolean(className && className.includes("language-"));
    if (inline || !isBlock) {
      return (
        <code
          className="px-1.5 py-0.5 rounded bg-slate-100 text-brand-teal font-mono text-[11px] border border-slate-200/80"
          {...props}
        >
          {children}
        </code>
      );
    }
    return (
      <code className="font-mono text-xs text-emerald-300" {...props}>
        {children}
      </code>
    );
  },
  pre: ({ children }: any) => (
    <pre className="p-3 rounded-lg bg-slate-900 text-slate-100 font-mono text-xs overflow-x-auto my-2 border border-slate-800">
      {children}
    </pre>
  ),
  a: ({ href, children }: any) => (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="text-brand-teal hover:underline font-medium"
    >
      {children}
    </a>
  ),
  hr: () => <hr className="my-3 border-slate-200" />,
};

export default function RichMarkdownContent({
  content,
  className = "",
}: RichMarkdownContentProps) {
  const segments = splitMarkdownAndTables(content);

  return (
    <div className={`space-y-2.5 ${className}`}>
      {segments.map((seg, idx) => {
        if (seg.type === "table" && seg.headers) {
          return (
            <div
              key={idx}
              className="my-2.5 overflow-x-auto rounded-xl border border-slate-200 shadow-2xs bg-white"
            >
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200">
                    {seg.headers.map((header, hIdx) => {
                      const align = seg.alignments?.[hIdx] || "left";
                      return (
                        <th
                          key={hIdx}
                          style={{ textAlign: align }}
                          className="py-2.5 px-3.5 font-bold text-slate-800 border-r last:border-r-0 border-slate-200/70"
                        >
                          <ReactMarkdown
                            components={{
                              p: ({ children }) => <span>{children}</span>,
                              code: markdownComponents.code,
                            }}
                          >
                            {header}
                          </ReactMarkdown>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(seg.rows || []).map((row, rIdx) => (
                    <tr
                      key={rIdx}
                      className="hover:bg-slate-50/70 transition-colors"
                    >
                      {seg.headers!.map((_, cIdx) => {
                        const align = seg.alignments?.[cIdx] || "left";
                        const cellVal = row[cIdx] ?? "";
                        return (
                          <td
                            key={cIdx}
                            style={{ textAlign: align }}
                            className="py-2 px-3.5 text-slate-700 border-r last:border-r-0 border-slate-100"
                          >
                            <ReactMarkdown
                              components={{
                                p: ({ children }) => <span>{children}</span>,
                                code: markdownComponents.code,
                                a: markdownComponents.a,
                              }}
                            >
                              {cellVal}
                            </ReactMarkdown>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }

        return (
          <ReactMarkdown key={idx} components={markdownComponents}>
            {seg.raw}
          </ReactMarkdown>
        );
      })}
    </div>
  );
}

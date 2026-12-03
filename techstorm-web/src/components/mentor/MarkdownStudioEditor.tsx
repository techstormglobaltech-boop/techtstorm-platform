"use client";

import React, { useState, useRef } from "react";
import RichMarkdownContent from "@/components/ui/RichMarkdownContent";

interface MarkdownStudioEditorProps {
  value: string;
  onChange: (newValue: string) => void;
  placeholder?: string;
  minRows?: number;
  label?: string;
  compact?: boolean;
}

export default function MarkdownStudioEditor({
  value,
  onChange,
  placeholder = "### Section Heading\nWrite formatted markdown instructions, formulas, or explanations...",
  minRows = 5,
  label,
  compact = false,
}: MarkdownStudioEditorProps) {
  const [mode, setMode] = useState<"write" | "split" | "preview">("write");
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const insertFormatting = (
    prefix: string,
    suffix = "",
    defaultText = "text"
  ) => {
    const el = textareaRef.current;
    const current = value || "";
    if (!el) {
      onChange(`${current}${prefix}${defaultText}${suffix}`);
      return;
    }

    const start = el.selectionStart ?? current.length;
    const end = el.selectionEnd ?? current.length;
    const selected = current.slice(start, end) || defaultText;
    const nextValue =
      current.slice(0, start) + prefix + selected + suffix + current.slice(end);

    onChange(nextValue);

    setTimeout(() => {
      el.focus();
      const newCursorStart = start + prefix.length;
      const newCursorEnd = newCursorStart + selected.length;
      el.setSelectionRange(newCursorStart, newCursorEnd);
    }, 10);
  };

  const insertBlock = (snippet: string) => {
    const el = textareaRef.current;
    const current = value || "";
    if (!el) {
      onChange(current ? `${current}\n${snippet}` : snippet);
      return;
    }
    const start = el.selectionStart ?? current.length;
    const prefixNewline = start > 0 && current[start - 1] !== "\n" ? "\n" : "";
    const nextValue =
      current.slice(0, start) +
      prefixNewline +
      snippet +
      "\n" +
      current.slice(start);
    onChange(nextValue);
    setTimeout(() => {
      el.focus();
    }, 10);
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-2xs">
      {/* Markdown Formatting Toolbar */}
      <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1">
          {label && (
            <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-slate-500 mr-2">
              {label}
            </span>
          )}

          <button
            type="button"
            onClick={() => insertFormatting("# ", "", "Heading 1")}
            className="px-2 py-1 rounded text-[11px] font-mono font-bold text-slate-600 hover:text-brand-teal hover:bg-white border border-transparent hover:border-slate-200 transition-colors"
            title="Heading 1"
          >
            H1
          </button>
          <button
            type="button"
            onClick={() => insertFormatting("## ", "", "Heading 2")}
            className="px-2 py-1 rounded text-[11px] font-mono font-bold text-slate-600 hover:text-brand-teal hover:bg-white border border-transparent hover:border-slate-200 transition-colors"
            title="Heading 2"
          >
            H2
          </button>
          <button
            type="button"
            onClick={() => insertFormatting("### ", "", "Heading 3")}
            className="px-2 py-1 rounded text-[11px] font-mono font-bold text-slate-600 hover:text-brand-teal hover:bg-white border border-transparent hover:border-slate-200 transition-colors"
            title="Heading 3"
          >
            H3
          </button>

          <div className="h-3.5 w-[1px] bg-slate-200 mx-0.5"></div>

          <button
            type="button"
            onClick={() => insertFormatting("**", "**", "bold text")}
            className="w-7 h-7 rounded text-xs text-slate-600 hover:text-brand-teal hover:bg-white border border-transparent hover:border-slate-200 flex items-center justify-center transition-colors"
            title="Bold"
          >
            <i className="fas fa-bold text-[11px]"></i>
          </button>
          <button
            type="button"
            onClick={() => insertFormatting("*", "*", "italic text")}
            className="w-7 h-7 rounded text-xs text-slate-600 hover:text-brand-teal hover:bg-white border border-transparent hover:border-slate-200 flex items-center justify-center transition-colors"
            title="Italic"
          >
            <i className="fas fa-italic text-[11px]"></i>
          </button>
          <button
            type="button"
            onClick={() => insertFormatting("`", "`", "variable_name")}
            className="w-7 h-7 rounded text-xs text-slate-600 hover:text-brand-teal hover:bg-white border border-transparent hover:border-slate-200 flex items-center justify-center transition-colors"
            title="Inline Code"
          >
            <i className="fas fa-code text-[11px]"></i>
          </button>
          <button
            type="button"
            onClick={() =>
              insertBlock("```python\n# Example Python snippet\nprint('Hello')\n```")
            }
            className="px-2 h-7 rounded text-[10px] font-mono font-semibold text-slate-600 hover:text-brand-teal hover:bg-white border border-transparent hover:border-slate-200 flex items-center gap-1 transition-colors"
            title="Insert Python Code Block"
          >
            <i className="fas fa-terminal text-[10px]"></i>
            <span>Code Block</span>
          </button>

          <div className="h-3.5 w-[1px] bg-slate-200 mx-0.5"></div>

          <button
            type="button"
            onClick={() => insertBlock("- Item 1\n- Item 2")}
            className="w-7 h-7 rounded text-xs text-slate-600 hover:text-brand-teal hover:bg-white border border-transparent hover:border-slate-200 flex items-center justify-center transition-colors"
            title="Bullet List"
          >
            <i className="fas fa-list-ul text-[11px]"></i>
          </button>
          <button
            type="button"
            onClick={() => insertBlock("1. Step one\n2. Step two")}
            className="w-7 h-7 rounded text-xs text-slate-600 hover:text-brand-teal hover:bg-white border border-transparent hover:border-slate-200 flex items-center justify-center transition-colors"
            title="Numbered List"
          >
            <i className="fas fa-list-ol text-[11px]"></i>
          </button>
          <button
            type="button"
            onClick={() =>
              insertBlock("> **Note:** Key pedagogical concept or hint for learners.")
            }
            className="w-7 h-7 rounded text-xs text-slate-600 hover:text-brand-teal hover:bg-white border border-transparent hover:border-slate-200 flex items-center justify-center transition-colors"
            title="Callout / Quote"
          >
            <i className="fas fa-quote-left text-[11px]"></i>
          </button>
          <button
            type="button"
            onClick={() =>
              insertBlock(
                "| Column | Type | Description |\n| :--- | :--- | :--- |\n| `id` | `int64` | Primary identifier |"
              )
            }
            className="w-7 h-7 rounded text-xs text-slate-600 hover:text-brand-teal hover:bg-white border border-transparent hover:border-slate-200 flex items-center justify-center transition-colors"
            title="Insert Markdown Table"
          >
            <i className="fas fa-table text-[11px]"></i>
          </button>
          <button
            type="button"
            onClick={() =>
              insertFormatting("[", "](https://docs.python.org/3/)", "Documentation")
            }
            className="w-7 h-7 rounded text-xs text-slate-600 hover:text-brand-teal hover:bg-white border border-transparent hover:border-slate-200 flex items-center justify-center transition-colors"
            title="Insert Link"
          >
            <i className="fas fa-link text-[11px]"></i>
          </button>
        </div>

        {/* Mode Switcher: Write | Split | Preview */}
        <div className="flex items-center bg-slate-200/70 p-0.5 rounded-lg text-[11px] font-semibold">
          <button
            type="button"
            onClick={() => setMode("write")}
            className={`px-2.5 py-1 rounded-md transition-all flex items-center gap-1 ${
              mode === "write"
                ? "bg-white text-brand-teal shadow-2xs"
                : "text-slate-600 hover:text-brand-dark"
            }`}
          >
            <i className="fas fa-pen text-[9px]"></i>
            <span>Write</span>
          </button>
          <button
            type="button"
            onClick={() => setMode("split")}
            className={`px-2.5 py-1 rounded-md transition-all flex items-center gap-1 ${
              mode === "split"
                ? "bg-white text-brand-teal shadow-2xs"
                : "text-slate-600 hover:text-brand-dark"
            }`}
          >
            <i className="fas fa-columns text-[9px]"></i>
            <span>Split</span>
          </button>
          <button
            type="button"
            onClick={() => setMode("preview")}
            className={`px-2.5 py-1 rounded-md transition-all flex items-center gap-1 ${
              mode === "preview"
                ? "bg-white text-brand-teal shadow-2xs"
                : "text-slate-600 hover:text-brand-dark"
            }`}
          >
            <i className="fas fa-eye text-[9px]"></i>
            <span>Preview</span>
          </button>
        </div>
      </div>

      {/* Editor / Preview Body */}
      <div
        className={
          mode === "split"
            ? "grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-200"
            : "block"
        }
      >
        {(mode === "write" || mode === "split") && (
          <textarea
            ref={textareaRef}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            rows={compact ? 4 : minRows}
            placeholder={placeholder}
            className="w-full p-3.5 font-mono text-xs bg-white text-brand-dark focus:outline-none leading-relaxed resize-y"
          />
        )}

        {(mode === "preview" || mode === "split") && (
          <div className="p-4 bg-slate-50/50 max-w-none text-xs text-slate-700 leading-relaxed min-h-[110px] overflow-x-auto">
            {value?.trim() ? (
              <RichMarkdownContent content={value} />
            ) : (
              <p className="text-slate-400 italic text-xs">
                Nothing to preview yet. Use the toolbar above to format Markdown...
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

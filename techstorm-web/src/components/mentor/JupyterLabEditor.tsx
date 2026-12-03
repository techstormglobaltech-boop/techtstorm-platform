"use client";

import React, { useState, useRef } from "react";
import Editor from "@monaco-editor/react";
import toast from "react-hot-toast";
import {
  JupyterLabConfig,
  parseJupyterLabConfig,
  parseIpynbJson,
  exportCellsToIpynb,
  JupyterCell,
  JupyterAutograderTest,
  JupyterDeliverable,
  JupyterVideoTimestamp,
  JupyterRubricItem,
  JupyterMountedFile,
  getMountedFilesList,
  getFileVirtualPath,
  getPythonLoadSnippet,
} from "@/lib/jupyter-types";
import { generateAiJupyterLab } from "@/app/actions/ai";
import MarkdownStudioEditor from "./MarkdownStudioEditor";

interface JupyterLabEditorProps {
  lesson: any;
  textContent: string;
  onChangeTextContent: (newJson: string) => void;
}

const VIRTUAL_FOLDER_PRESETS = [
  { value: "data", label: "data/ (Recommended Dataset Folder)" },
  { value: "datasets", label: "datasets/ (Secondary Datasets)" },
  { value: "data/raw", label: "data/raw/ (Raw Input Files)" },
  { value: "data/processed", label: "data/processed/ (Cleaned Outputs)" },
  { value: "helpers", label: "helpers/ (Python .py Helper Modules)" },
  { value: "config", label: "config/ (JSON / Config Files)" },
  { value: "", label: "./ (Workspace Root)" },
];

export default function JupyterLabEditor({
  lesson,
  textContent,
  onChangeTextContent,
}: JupyterLabEditorProps) {
  const initialConfig = parseJupyterLabConfig({
    ...lesson,
    textContent,
  });

  const [config, setConfig] = useState<JupyterLabConfig>(initialConfig);
  const [activeSubTab, setActiveSubTab] = useState<
    "notebook" | "deliverables" | "autograder" | "dataset" | "timestamps"
  >("notebook");
  const [selectedFileIndex, setSelectedFileIndex] = useState<number>(0);
  const [isGeneratingAiLab, setIsGeneratingAiLab] = useState(false);

  const ipynbInputRef = useRef<HTMLInputElement | null>(null);
  const filesInputRef = useRef<HTMLInputElement | null>(null);

  const mountedFiles = getMountedFilesList(config);
  const activeFile: JupyterMountedFile | undefined =
    mountedFiles[selectedFileIndex] || mountedFiles[0];

  const syncConfig = (updated: JupyterLabConfig) => {
    const normalizedFiles = getMountedFilesList(updated);
    const synced: JupyterLabConfig = {
      ...updated,
      datasets: normalizedFiles,
      dataset: normalizedFiles[0] || undefined,
    };
    setConfig(synced);
    onChangeTextContent(JSON.stringify(synced));
  };

  const handleAiPopulateLab = async () => {
    setIsGeneratingAiLab(true);
    const toastId = toast.loading(
      "AI is designing starter cells, dataset & autograder checks..."
    );
    try {
      const res = await generateAiJupyterLab(
        lesson?.title || "Python Data Lab",
        lesson?.description || config.overview,
        config.difficulty
      );
      if (res.success && res.config) {
        const merged = parseJupyterLabConfig({
          ...lesson,
          textContent: JSON.stringify({
            ...config,
            ...res.config,
            mode: "JUPYTER_LAB",
          }),
        });
        syncConfig(merged);
        toast.success("AI Lab structure generated!", { id: toastId });
      } else {
        toast.error(res.error || "Could not generate lab with AI", {
          id: toastId,
        });
      }
    } catch {
      toast.error("Failed to generate AI lab", { id: toastId });
    } finally {
      setIsGeneratingAiLab(false);
    }
  };

  const handleUploadIpynb = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const raw = String(ev.target?.result || "");
        const parsedCells = parseIpynbJson(raw);
        if (parsedCells.length > 0) {
          syncConfig({
            ...config,
            notebookFilename: file.name.endsWith(".ipynb")
              ? file.name
              : config.notebookFilename,
            cells: parsedCells,
          });
          toast.success(
            `Imported ${parsedCells.length} cells from ${file.name}`
          );
        }
      } catch (err: any) {
        toast.error(err?.message || "Invalid .ipynb file");
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  const handleExportIpynb = () => {
    const json = exportCellsToIpynb(config.cells);
    const blob = new Blob([json], { type: "application/x-ipynb+json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = config.notebookFilename || "starter_lab.ipynb";
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Downloaded ${config.notebookFilename}`);
  };

  // Multi-file upload handler into the virtual workspace folder structure
  const handleUploadMultipleFiles = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    const uploadedItems: JupyterMountedFile[] = [];

    for (let i = 0; i < fileList.length; i++) {
      const file = fileList[i];
      const content = await file.text();
      const lines = content.trim().split("\n");
      const isCsv =
        file.name.endsWith(".csv") || file.name.endsWith(".tsv");
      const cols = isCsv ? lines[0]?.split(",").length || 1 : 1;
      const sizeKb = Math.max(0.1, new Blob([content]).size / 1024).toFixed(1);

      const defaultFolder = file.name.endsWith(".py")
        ? "helpers"
        : file.name.endsWith(".json")
        ? "data"
        : "data";

      uploadedItems.push({
        id: `file-${Date.now()}-${i}`,
        folderPath: defaultFolder,
        filename: file.name,
        sizeLabel: `${sizeKb} KB`,
        rowCountLabel: isCsv
          ? `${Math.max(0, lines.length - 1)} rows • ${cols} columns`
          : `${lines.length} lines`,
        csvContent: content,
      });
    }

    const combined = [...mountedFiles, ...uploadedItems];
    syncConfig({
      ...config,
      datasets: combined,
      dataset: combined[0],
    });
    setSelectedFileIndex(combined.length - 1);
    toast.success(
      `Mounted ${uploadedItems.length} file${
        uploadedItems.length > 1 ? "s" : ""
      } into workspace`
    );
    e.target.value = "";
  };

  const handleAddWorkspaceFile = (
    folderPath = "data",
    filename = `dataset_${mountedFiles.length + 1}.csv`,
    initialContent = "id,name,value\n1,sample,100\n"
  ) => {
    const lines = initialContent.trim().split("\n");
    const newFile: JupyterMountedFile = {
      id: `file-${Date.now()}`,
      folderPath,
      filename,
      sizeLabel: "0.1 KB",
      rowCountLabel: filename.endsWith(".csv")
        ? `${Math.max(0, lines.length - 1)} rows • 3 columns`
        : `${lines.length} lines`,
      csvContent: initialContent,
    };
    const nextFiles = [...mountedFiles, newFile];
    syncConfig({
      ...config,
      datasets: nextFiles,
      dataset: nextFiles[0],
    });
    setSelectedFileIndex(nextFiles.length - 1);
  };

  const handleUpdateMountedFile = (
    idx: number,
    patch: Partial<JupyterMountedFile>
  ) => {
    const nextFiles = mountedFiles.map((f, i) =>
      i === idx ? { ...f, ...patch } : f
    );
    syncConfig({
      ...config,
      datasets: nextFiles,
      dataset: nextFiles[0],
    });
  };

  const handleDeleteMountedFile = (idx: number) => {
    const nextFiles = mountedFiles.filter((_, i) => i !== idx);
    syncConfig({
      ...config,
      datasets: nextFiles,
      dataset: nextFiles[0] || undefined,
    });
    setSelectedFileIndex(Math.max(0, idx - 1));
    toast.success("Removed file from workspace");
  };

  // Cell management handlers
  const handleUpdateCell = (idx: number, patch: Partial<JupyterCell>) => {
    const updatedCells = config.cells.map((c, i) =>
      i === idx
        ? {
            ...c,
            ...patch,
            defaultSource:
              patch.source !== undefined ? patch.source : c.defaultSource,
          }
        : c
    );
    syncConfig({ ...config, cells: updatedCells });
  };

  const handleAddCell = (
    type: "code" | "markdown",
    insertAfterIndex?: number
  ) => {
    const newCell: JupyterCell = {
      id: `cell-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type,
      source:
        type === "code"
          ? "# Write Python code here\n"
          : "### Section Heading\nWrite formatted markdown instructions here...",
      defaultSource:
        type === "code"
          ? "# Write Python code here\n"
          : "### Section Heading\nWrite formatted markdown instructions here...",
    };

    if (
      typeof insertAfterIndex === "number" &&
      insertAfterIndex >= 0 &&
      insertAfterIndex < config.cells.length
    ) {
      const nextCells = [
        ...config.cells.slice(0, insertAfterIndex + 1),
        newCell,
        ...config.cells.slice(insertAfterIndex + 1),
      ];
      syncConfig({ ...config, cells: nextCells });
    } else {
      syncConfig({ ...config, cells: [...config.cells, newCell] });
    }
  };

  const handleMoveCell = (idx: number, direction: "up" | "down") => {
    const targetIdx = direction === "up" ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= config.cells.length) return;
    const copy = [...config.cells];
    const [moved] = copy.splice(idx, 1);
    copy.splice(targetIdx, 0, moved);
    syncConfig({ ...config, cells: copy });
  };

  const handleDuplicateCell = (idx: number) => {
    const original = config.cells[idx];
    if (!original) return;
    const dup: JupyterCell = {
      ...original,
      id: `cell-${Date.now()}`,
    };
    const nextCells = [
      ...config.cells.slice(0, idx + 1),
      dup,
      ...config.cells.slice(idx + 1),
    ];
    syncConfig({ ...config, cells: nextCells });
    toast.success(`Duplicated Cell [${idx + 1}]`);
  };

  const handleDeleteCell = (idx: number) => {
    if (config.cells.length <= 1) {
      toast.error("Lab must have at least one cell");
      return;
    }
    syncConfig({
      ...config,
      cells: config.cells.filter((_, i) => i !== idx),
    });
  };

  const handleUpdateTest = (
    idx: number,
    patch: Partial<JupyterAutograderTest>
  ) => {
    const updated = config.autograderTests.map((t, i) =>
      i === idx ? { ...t, ...patch } : t
    );
    syncConfig({ ...config, autograderTests: updated });
  };

  const handleAddTest = () => {
    const nextNum = config.autograderTests.length + 1;
    const newTest: JupyterAutograderTest = {
      id: `test-${Date.now()}`,
      label: `Test ${nextNum}: Verify Output`,
      points: 25,
      assertionCode: `assert True`,
      hint: "",
    };
    syncConfig({
      ...config,
      autograderTests: [...config.autograderTests, newTest],
    });
  };

  const handleDeleteTest = (idx: number) => {
    syncConfig({
      ...config,
      autograderTests: config.autograderTests.filter((_, i) => i !== idx),
    });
  };

  const handleUpdateDeliverable = (
    idx: number,
    patch: Partial<JupyterDeliverable>
  ) => {
    const updated = config.deliverables.map((d, i) =>
      i === idx ? { ...d, ...patch } : d
    );
    syncConfig({ ...config, deliverables: updated });
  };

  const handleAddDeliverable = () => {
    const nextStep = config.deliverables.length + 1;
    const newDeliv: JupyterDeliverable = {
      id: `step-${Date.now()}`,
      stepNumber: nextStep,
      title: `Step ${nextStep}`,
      description: "",
      targetBadge: `Target: Cell [${Math.min(nextStep, config.cells.length)}]`,
    };
    syncConfig({
      ...config,
      deliverables: [...config.deliverables, newDeliv],
    });
  };

  const handleDeleteDeliverable = (idx: number) => {
    syncConfig({
      ...config,
      deliverables: config.deliverables
        .filter((_, i) => i !== idx)
        .map((d, i) => ({ ...d, stepNumber: i + 1 })),
    });
  };

  const handleAddTimestamp = () => {
    const currentList = config.videoRecap?.timestamps || [];
    const nextTs: JupyterVideoTimestamp = {
      id: `ts-${Date.now()}`,
      time: "00:00",
      seconds: 0,
      title: "",
      description: "",
      targetCellIndex: 1,
      cellLabel: "Jump to Cell [1]",
    };
    syncConfig({
      ...config,
      videoRecap: {
        durationLabel: config.videoRecap?.durationLabel || "",
        transcript: config.videoRecap?.transcript || [],
        timestamps: [...currentList, nextTs],
      },
    });
  };

  const handleAddRubricItem = () => {
    const nextItem: JupyterRubricItem = {
      id: `rub-${Date.now()}`,
      criterion: "",
      description: "",
      points: 25,
    };
    syncConfig({
      ...config,
      rubric: [...(config.rubric || []), nextItem],
    });
  };

  // Group mounted files by folder for the virtual directory tree
  const folderGroups = mountedFiles.reduce<
    Record<string, Array<{ file: JupyterMountedFile; index: number }>>
  >((acc, file, index) => {
    const folder = (file.folderPath ?? "data")
      .replace(/\\/g, "/")
      .replace(/^\/+|\/+$/g, "");
    const key = folder || ".";
    if (!acc[key]) acc[key] = [];
    acc[key].push({ file, index });
    return acc;
  }, {});

  return (
    <div className="bg-slate-50 rounded-xl border border-slate-200 overflow-hidden shadow-xs space-y-5 p-5">
      {/* Top Studio Lab Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-brand-teal text-white flex items-center justify-center shadow-xs">
            <i className="fas fa-terminal text-sm"></i>
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h5 className="text-sm font-bold text-brand-dark">
                Interactive JupyterLab Studio
              </h5>
              <span className="px-2 py-0.5 rounded bg-brand-teal/10 text-brand-teal font-mono text-[10px] font-bold">
                Python 3.11 Pyodide
              </span>
            </div>
            <p className="text-xs text-slate-500">
              Author starter Python &amp; Markdown cells, mount multi-file workspace folders, and configure automated tests.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isGeneratingAiLab}
            onClick={handleAiPopulateLab}
            className="px-3 py-1.5 rounded-lg bg-brand-teal/10 hover:bg-brand-teal text-brand-teal hover:text-white border border-brand-teal/20 text-xs font-semibold flex items-center gap-1.5 transition-all shadow-2xs disabled:opacity-50"
            title="Auto-generate starter cells, sample data & autograder checks with AI"
          >
            <i
              className={`fas ${
                isGeneratingAiLab
                  ? "fa-spinner fa-spin"
                  : "fa-wand-magic-sparkles"
              } text-[11px]`}
            ></i>
            <span>
              {isGeneratingAiLab ? "Generating..." : "AI Generate Lab"}
            </span>
          </button>

          <input
            ref={ipynbInputRef}
            type="file"
            accept=".ipynb,application/json"
            onChange={handleUploadIpynb}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => ipynbInputRef.current?.click()}
            className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 text-brand-teal border border-slate-200 text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-2xs"
          >
            <i className="fas fa-file-import text-[11px]"></i>
            <span>Import .ipynb</span>
          </button>
          <button
            type="button"
            onClick={handleExportIpynb}
            className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-2xs"
          >
            <i className="fas fa-download text-[11px]"></i>
            <span>Export .ipynb</span>
          </button>
        </div>
      </div>

      {/* Metadata Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 bg-white p-3.5 rounded-xl border border-slate-200">
        <div>
          <label className="block text-[10px] font-mono font-bold uppercase tracking-wider text-slate-500 mb-1">
            Starter Notebook Filename
          </label>
          <input
            type="text"
            value={config.notebookFilename ?? ""}
            onChange={(e) =>
              syncConfig({ ...config, notebookFilename: e.target.value })
            }
            className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-brand-teal text-brand-dark"
            placeholder="notebook.ipynb"
          />
        </div>
        <div>
          <label className="block text-[10px] font-mono font-bold uppercase tracking-wider text-slate-500 mb-1">
            Estimated Duration (Mins)
          </label>
          <input
            type="number"
            value={config.estimatedMinutes ?? 15}
            onChange={(e) =>
              syncConfig({
                ...config,
                estimatedMinutes: parseInt(e.target.value) || 15,
              })
            }
            className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-brand-teal text-brand-dark"
          />
        </div>
        <div>
          <label className="block text-[10px] font-mono font-bold uppercase tracking-wider text-slate-500 mb-1">
            Difficulty Tier
          </label>
          <select
            value={config.difficulty ?? "Intermediate"}
            onChange={(e) =>
              syncConfig({
                ...config,
                difficulty: e.target.value as any,
              })
            }
            className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-brand-teal bg-white text-brand-dark font-medium"
          >
            <option value="Beginner">Beginner</option>
            <option value="Intermediate">Intermediate</option>
            <option value="Advanced">Advanced</option>
          </select>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex items-center gap-1 border-b border-slate-200 overflow-x-auto">
        {[
          {
            id: "notebook",
            label: `Starter Cells (${config.cells.length})`,
            icon: "fa-code",
          },
          {
            id: "dataset",
            label: `Workspace Files & Folders (${mountedFiles.length})`,
            icon: "fa-folder-tree",
          },
          {
            id: "autograder",
            label: `Autograder Checks (${config.autograderTests.length})`,
            icon: "fa-vial",
          },
          {
            id: "deliverables",
            label: `Instructions & Theory (${config.deliverables.length} Steps)`,
            icon: "fa-book-open",
          },
          {
            id: "timestamps",
            label: `Video Sync & Rubric`,
            icon: "fa-clock",
          },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveSubTab(tab.id as any)}
            className={`px-3.5 py-2.5 text-xs font-semibold border-b-2 flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              activeSubTab === tab.id
                ? "border-brand-teal text-brand-teal bg-white rounded-t-lg"
                : "border-transparent text-slate-500 hover:text-brand-dark"
            }`}
          >
            <i className={`fas ${tab.icon} text-[11px]`}></i>
            <span>{tab.label}</span>
          </button>
        ))}
      </div>

      {/* =====================================================================
          TAB 1: STARTER NOTEBOOK CELLS (REAL MONACO PYTHON + MARKDOWN STUDIO)
         ===================================================================== */}
      {activeSubTab === "notebook" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-white border border-slate-200">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-amber-500/10 text-amber-600 flex items-center justify-center font-mono font-bold text-xs">
                .ipynb
              </div>
              <div>
                <p className="font-mono text-xs font-semibold text-brand-dark">
                  {config.notebookFilename}
                </p>
                <p className="text-[11px] text-slate-500">
                  {config.cells.filter((c) => c.type === "code").length} Python
                  Code Cells •{" "}
                  {config.cells.filter((c) => c.type === "markdown").length}{" "}
                  Markdown Cells
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleAddCell("code")}
                className="px-3 py-1.5 rounded-lg bg-brand-teal hover:bg-[#006066] text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
              >
                <i className="fas fa-plus text-[10px]"></i>
                <span>Add Python Cell</span>
              </button>
              <button
                type="button"
                onClick={() => handleAddCell("markdown")}
                className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold flex items-center gap-1.5 transition-colors"
              >
                <i className="fas fa-paragraph text-[10px]"></i>
                <span>Add Markdown Cell</span>
              </button>
            </div>
          </div>

          {config.cells.map((cell, idx) => {
            const lineCount = Math.max(4, cell.source.split("\n").length + 1);
            const editorHeight = Math.min(340, Math.max(125, lineCount * 20));

            return (
              <div
                key={cell.id}
                className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-2xs transition-all hover:border-slate-300"
              >
                {/* Cell Header Toolbar */}
                <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`px-2 py-0.5 rounded font-mono text-[11px] font-bold ${
                        cell.type === "code"
                          ? "bg-brand-teal/10 text-brand-teal"
                          : "bg-amber-500/10 text-amber-700"
                      }`}
                    >
                      {cell.type === "code"
                        ? `In [${idx + 1}]:`
                        : `MD [${idx + 1}]:`}
                    </span>

                    {(() => {
                      const linked = config.autograderTests.filter(
                        (t) => t.targetCellId === cell.id || t.targetCellIndex === idx + 1
                      );
                      if (linked.length === 0) return null;
                      return (
                        <span
                          className="px-2 py-0.5 rounded bg-sky-50 text-sky-700 border border-sky-200 font-mono text-[10px] font-bold flex items-center gap-1"
                          title={linked.map((t) => t.label).join(", ")}
                        >
                          <i className="fas fa-clipboard-check text-[9px] text-sky-600"></i>
                          <span>
                            {linked.length} Check{linked.length > 1 ? "s" : ""} Linked
                          </span>
                        </span>
                      );
                    })()}

                    {/* Cell Mode Switcher */}
                    <div className="inline-flex items-center bg-white border border-slate-200 rounded-lg p-0.5">
                      <button
                        type="button"
                        onClick={() => handleUpdateCell(idx, { type: "code" })}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1.5 transition-all ${
                          cell.type === "code"
                            ? "bg-brand-teal text-white shadow-2xs"
                            : "text-slate-600 hover:text-brand-dark"
                        }`}
                      >
                        <i className="fab fa-python text-[11px]"></i>
                        <span>Python Code</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleUpdateCell(idx, { type: "markdown" })
                        }
                        className={`px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1.5 transition-all ${
                          cell.type === "markdown"
                            ? "bg-brand-teal text-white shadow-2xs"
                            : "text-slate-600 hover:text-brand-dark"
                        }`}
                      >
                        <i className="fab fa-markdown text-[11px]"></i>
                        <span>Markdown</span>
                      </button>
                    </div>

                    {/* Quick Python Snippet Starters when in Code Mode */}
                    {cell.type === "code" && (
                      <div className="hidden sm:flex items-center gap-1 pl-2 border-l border-slate-200">
                        <button
                          type="button"
                          onClick={() => {
                            const firstCsv = mountedFiles.find((f) =>
                              f.filename.endsWith(".csv")
                            );
                            const path = firstCsv
                              ? getFileVirtualPath(firstCsv)
                              : "data/dataset.csv";
                            handleUpdateCell(idx, {
                              source: `${cell.source.trimEnd()}\nimport pandas as pd\ndf = pd.read_csv("${path}")\ndf.head()\n`,
                            });
                          }}
                          className="px-2 py-0.5 rounded bg-white hover:bg-brand-teal/10 text-[10px] font-mono text-slate-600 hover:text-brand-teal border border-slate-200 transition-colors"
                          title="Insert Pandas CSV loader snippet"
                        >
                          + pd.read_csv()
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleUpdateCell(idx, {
                              source: `${cell.source.trimEnd()}\nimport matplotlib.pyplot as plt\nplt.figure(figsize=(6, 4))\nplt.plot([1, 2, 3], [4, 5, 6])\nplt.show()\n`,
                            })
                          }
                          className="px-2 py-0.5 rounded bg-white hover:bg-brand-teal/10 text-[10px] font-mono text-slate-600 hover:text-brand-teal border border-slate-200 transition-colors"
                          title="Insert Matplotlib plot snippet"
                        >
                          + plt.show()
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Right Cell Controls: Lock for Learners, Move Up/Down, Duplicate, Insert Below, Delete */}
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        const nextLocked = !cell.readOnly;
                        handleUpdateCell(idx, { readOnly: nextLocked });
                        toast.success(
                          nextLocked
                            ? `Cell [${idx + 1}] locked (Read-Only for learners)`
                            : `Cell [${idx + 1}] unlocked (Editable by learners)`
                        );
                      }}
                      className={`px-2.5 h-7 rounded-md text-[11px] font-semibold flex items-center gap-1.5 border transition-all mr-1 ${
                        cell.readOnly
                          ? "bg-amber-50 text-amber-800 border-amber-300 shadow-2xs"
                          : "bg-white text-slate-500 border-slate-200 hover:border-brand-teal hover:text-brand-teal"
                      }`}
                      title={
                        cell.readOnly
                          ? "Locked: Learners cannot edit or delete this cell (Click to unlock)"
                          : "Unlocked: Learners can edit this cell (Click to lock for learners)"
                      }
                    >
                      <i
                        className={`fas ${
                          cell.readOnly ? "fa-lock text-amber-600" : "fa-lock-open"
                        } text-[10px]`}
                      ></i>
                      <span>{cell.readOnly ? "Locked" : "Lock Cell"}</span>
                    </button>

                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => handleMoveCell(idx, "up")}
                      className="w-7 h-7 rounded text-slate-400 hover:text-brand-dark hover:bg-white disabled:opacity-30 flex items-center justify-center transition-colors"
                      title="Move cell up"
                    >
                      <i className="fas fa-arrow-up text-[11px]"></i>
                    </button>
                    <button
                      type="button"
                      disabled={idx === config.cells.length - 1}
                      onClick={() => handleMoveCell(idx, "down")}
                      className="w-7 h-7 rounded text-slate-400 hover:text-brand-dark hover:bg-white disabled:opacity-30 flex items-center justify-center transition-colors"
                      title="Move cell down"
                    >
                      <i className="fas fa-arrow-down text-[11px]"></i>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDuplicateCell(idx)}
                      className="w-7 h-7 rounded text-slate-400 hover:text-brand-teal hover:bg-white flex items-center justify-center transition-colors"
                      title="Duplicate cell"
                    >
                      <i className="fas fa-copy text-[11px]"></i>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAddCell("code", idx)}
                      className="px-2 h-7 rounded text-[10px] font-semibold text-slate-500 hover:text-brand-teal hover:bg-white border border-transparent hover:border-slate-200 flex items-center gap-1 transition-colors"
                      title="Insert new cell below"
                    >
                      <i className="fas fa-plus text-[9px]"></i>
                      <span>Below</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteCell(idx)}
                      className="w-7 h-7 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 flex items-center justify-center transition-colors"
                      title="Delete cell"
                    >
                      <i className="fas fa-trash-alt text-[11px]"></i>
                    </button>
                  </div>
                </div>

                {/* Cell Body: Monaco Python Editor OR Rich Markdown Studio Editor */}
                {cell.type === "code" ? (
                  <div className="bg-[#1e1e1e]">
                    <Editor
                      height={`${editorHeight}px`}
                      language="python"
                      theme="vs-dark"
                      value={cell.source}
                      onChange={(val) =>
                        handleUpdateCell(idx, { source: val ?? "" })
                      }
                      options={{
                        minimap: { enabled: false },
                        fontSize: 13,
                        fontFamily:
                          "var(--font-jetbrains-mono), 'Fira Code', monospace",
                        lineNumbers: "on",
                        scrollBeyondLastLine: false,
                        automaticLayout: true,
                        tabSize: 4,
                        padding: { top: 12, bottom: 12 },
                        wordWrap: "on",
                      }}
                    />
                  </div>
                ) : (
                  <div className="p-3 bg-slate-50/40">
                    <MarkdownStudioEditor
                      value={cell.source}
                      onChange={(newVal) =>
                        handleUpdateCell(idx, { source: newVal })
                      }
                      placeholder="### Step Instructions\nUse Markdown formatting to guide learners through this section of the notebook..."
                      minRows={5}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* =====================================================================
          TAB 2: VIRTUAL WORKSPACE FOLDER STRUCTURE & MULTI-FILE DATASETS
         ===================================================================== */}
      {activeSubTab === "dataset" && (
        <div className="space-y-4">
          <input
            ref={filesInputRef}
            type="file"
            multiple
            accept=".csv,.tsv,.json,.txt,.py,.sql,.md,text/csv,application/json,text/plain"
            onChange={handleUploadMultipleFiles}
            className="hidden"
          />

          {/* Top Workspace Directory Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-4 rounded-xl border border-slate-200">
            <div>
              <div className="flex items-center gap-2">
                <i className="fas fa-folder-tree text-brand-teal text-sm"></i>
                <h6 className="text-xs font-bold text-brand-dark">
                  Virtual Python Workspace Filesystem (<code>/workspace/</code>)
                </h6>
                <span className="px-2 py-0.5 rounded bg-brand-teal/10 text-brand-teal font-mono text-[10px] font-bold">
                  {mountedFiles.length} Mounted{" "}
                  {mountedFiles.length === 1 ? "File" : "Files"}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Upload multiple <code className="font-mono">.csv</code>,{" "}
                <code className="font-mono">.json</code>,{" "}
                <code className="font-mono">.py</code>, or{" "}
                <code className="font-mono">.txt</code> files and organize them into folders like{" "}
                <code className="font-mono text-brand-teal">data/</code> or{" "}
                <code className="font-mono text-brand-teal">helpers/</code>.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => filesInputRef.current?.click()}
                className="px-3.5 py-1.5 rounded-lg bg-brand-teal hover:bg-[#006066] text-white text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-2xs"
              >
                <i className="fas fa-cloud-upload-alt text-[11px]"></i>
                <span>Upload Files (Multi-Select)</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  handleAddWorkspaceFile(
                    "data",
                    `dataset_${mountedFiles.length + 1}.csv`,
                    "id,name,score\n1,Alpha,95\n2,Beta,88\n"
                  )
                }
                className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-semibold flex items-center gap-1.5 transition-colors"
              >
                <i className="fas fa-file-csv text-brand-teal text-[11px]"></i>
                <span>+ New CSV</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  handleAddWorkspaceFile(
                    "helpers",
                    "utils.py",
                    "# Helper module mounted at helpers/utils.py\ndef clean_text(val):\n    return str(val).strip()\n"
                  )
                }
                className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-semibold flex items-center gap-1.5 transition-colors"
              >
                <i className="fab fa-python text-brand-teal text-[11px]"></i>
                <span>+ New .py Module</span>
              </button>
            </div>
          </div>

          {mountedFiles.length === 0 ? (
            <div className="bg-white rounded-xl border border-dashed border-slate-200 text-center py-10 px-4 space-y-3">
              <div className="w-11 h-11 rounded-full bg-brand-teal/10 text-brand-teal flex items-center justify-center mx-auto">
                <i className="fas fa-folder-open text-base"></i>
              </div>
              <div>
                <p className="text-xs font-bold text-brand-dark">
                  Workspace directory is empty
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5 max-w-md mx-auto">
                  Upload one or many datasets (<code className="font-mono">.csv</code>,{" "}
                  <code className="font-mono">.json</code>,{" "}
                  <code className="font-mono">.txt</code>) or helper Python scripts (<code className="font-mono">.py</code>). They will be mounted automatically inside the learner&apos;s Python 3.11 environment.
                </p>
              </div>
              <div className="flex items-center justify-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => filesInputRef.current?.click()}
                  className="px-4 py-2 rounded-lg bg-brand-teal hover:bg-[#006066] text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
                >
                  <i className="fas fa-upload text-[11px]"></i>
                  <span>Select Files to Mount</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Left Column (4 cols): Virtual Directory Tree Explorer */}
              <div className="lg:col-span-4 bg-slate-900 text-slate-200 rounded-xl border border-slate-800 p-3.5 flex flex-col justify-between space-y-4">
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                    <span className="font-mono text-[11px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                      <i className="fas fa-terminal text-brand-teal text-[10px]"></i>
                      /workspace/
                    </span>
                    <span className="text-[10px] font-mono text-emerald-400">
                      ● Pyodide FS
                    </span>
                  </div>

                  {/* Folder Groups */}
                  <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
                    {Object.entries(folderGroups).map(([folderName, items]) => (
                      <div key={folderName} className="space-y-1">
                        <div className="flex items-center gap-1.5 px-2 py-1 text-xs font-mono font-bold text-amber-300/90">
                          <i className="fas fa-folder-open text-amber-400 text-[11px]"></i>
                          <span>
                            {folderName === "."
                              ? "./ (root)"
                              : `${folderName}/`}
                          </span>
                        </div>
                        <div className="pl-3 space-y-1 border-l border-slate-800 ml-2.5">
                          {items.map(({ file, index }) => {
                            const isSelected =
                              (mountedFiles[selectedFileIndex]
                                ? selectedFileIndex
                                : 0) === index;
                            const ext =
                              file.filename.split(".").pop()?.toLowerCase() ||
                              "csv";
                            const iconClass =
                              ext === "csv" || ext === "tsv"
                                ? "fa-file-csv text-emerald-400"
                                : ext === "json"
                                ? "fa-file-code text-amber-400"
                                : ext === "py"
                                ? "fa-file-code text-sky-400"
                                : "fa-file-alt text-slate-400";

                            return (
                              <div
                                key={file.id || index}
                                onClick={() => setSelectedFileIndex(index)}
                                className={`px-2.5 py-1.5 rounded-lg font-mono text-xs flex items-center justify-between gap-2 cursor-pointer transition-all ${
                                  isSelected
                                    ? "bg-brand-teal text-white font-semibold shadow-2xs"
                                    : "text-slate-300 hover:bg-slate-800"
                                }`}
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <i
                                    className={`fas ${
                                      isSelected
                                        ? "fa-file text-white"
                                        : iconClass
                                    } text-[11px] shrink-0`}
                                  ></i>
                                  <span className="truncate">
                                    {file.filename}
                                  </span>
                                </div>
                                <span
                                  className={`text-[10px] shrink-0 ${
                                    isSelected
                                      ? "text-white/80"
                                      : "text-slate-500"
                                  }`}
                                >
                                  {file.sizeLabel}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-800 text-[10px] font-mono text-slate-400 leading-relaxed">
                  Tip: Files in <code className="text-emerald-300">data/</code>{" "}
                  are accessible via{" "}
                  <code className="text-emerald-300">
                    pd.read_csv(&quot;data/file.csv&quot;)
                  </code>
                </div>
              </div>

              {/* Right Column (8 cols): Active File Inspector & Content Editor */}
              {activeFile && (
                <div className="lg:col-span-8 bg-white rounded-xl border border-slate-200 p-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-mono text-[10px] font-bold">
                        MOUNTED AT ./{getFileVirtualPath(activeFile)}
                      </span>
                      <span className="text-xs font-mono text-slate-500">
                        {activeFile.sizeLabel} • {activeFile.rowCountLabel}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(
                            getPythonLoadSnippet(activeFile)
                          );
                          toast.success("Copied Python load snippet!");
                        }}
                        className="px-2.5 py-1 rounded bg-slate-100 hover:bg-brand-teal/10 text-slate-700 hover:text-brand-teal font-mono text-[10px] font-semibold transition-colors"
                      >
                        <i className="fas fa-copy mr-1"></i>
                        Copy:{" "}
                        <code>{getPythonLoadSnippet(activeFile)}</code>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleDeleteMountedFile(
                            mountedFiles[selectedFileIndex]
                              ? selectedFileIndex
                              : 0
                          )
                        }
                        className="text-xs text-red-600 hover:underline font-semibold px-2"
                      >
                        Remove File
                      </button>
                    </div>
                  </div>

                  {/* Folder Path & Filename Configuration */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[10px] font-mono font-bold uppercase text-slate-500 mb-1">
                        Virtual Folder Directory
                      </label>
                      <select
                        value={activeFile.folderPath ?? "data"}
                        onChange={(e) =>
                          handleUpdateMountedFile(
                            mountedFiles[selectedFileIndex]
                              ? selectedFileIndex
                              : 0,
                            { folderPath: e.target.value }
                          )
                        }
                        className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-lg bg-slate-50 text-brand-dark focus:bg-white focus:border-brand-teal outline-none"
                      >
                        {VIRTUAL_FOLDER_PRESETS.map((p) => (
                          <option key={p.value} value={p.value}>
                            {p.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] font-mono font-bold uppercase text-slate-500 mb-1">
                        Filename
                      </label>
                      <input
                        type="text"
                        value={activeFile.filename}
                        onChange={(e) =>
                          handleUpdateMountedFile(
                            mountedFiles[selectedFileIndex]
                              ? selectedFileIndex
                              : 0,
                            { filename: e.target.value }
                          )
                        }
                        className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-lg bg-slate-50 text-brand-dark focus:bg-white focus:border-brand-teal outline-none"
                        placeholder="customers.csv"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-mono font-bold uppercase text-slate-500 mb-1">
                        Metadata Badge
                      </label>
                      <input
                        type="text"
                        value={activeFile.rowCountLabel}
                        onChange={(e) =>
                          handleUpdateMountedFile(
                            mountedFiles[selectedFileIndex]
                              ? selectedFileIndex
                              : 0,
                            { rowCountLabel: e.target.value }
                          )
                        }
                        className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-lg bg-slate-50 text-brand-dark focus:bg-white focus:border-brand-teal outline-none"
                      />
                    </div>
                  </div>

                  {/* Raw File Content Editor (Monaco) */}
                  <div>
                    <label className="block text-[10px] font-mono font-bold uppercase text-slate-500 mb-1.5">
                      File Contents (Mounted into{" "}
                      <code>./{getFileVirtualPath(activeFile)}</code>)
                    </label>
                    <div className="rounded-lg overflow-hidden border border-slate-800 bg-[#1e1e1e]">
                      <Editor
                        height="200px"
                        language={
                          activeFile.filename.endsWith(".json")
                            ? "json"
                            : activeFile.filename.endsWith(".py")
                            ? "python"
                            : activeFile.filename.endsWith(".sql")
                            ? "sql"
                            : "plaintext"
                        }
                        theme="vs-dark"
                        value={activeFile.csvContent}
                        onChange={(val) => {
                          const content = val ?? "";
                          const lines = content.trim().split("\n");
                          const isCsv =
                            activeFile.filename.endsWith(".csv") ||
                            activeFile.filename.endsWith(".tsv");
                          const cols = isCsv
                            ? lines[0]?.split(",").length || 1
                            : 1;
                          const sizeKb = Math.max(
                            0.1,
                            new Blob([content]).size / 1024
                          ).toFixed(1);
                          handleUpdateMountedFile(
                            mountedFiles[selectedFileIndex]
                              ? selectedFileIndex
                              : 0,
                            {
                              csvContent: content,
                              sizeLabel: `${sizeKb} KB`,
                              rowCountLabel: isCsv
                                ? `${Math.max(
                                    0,
                                    lines.length - 1
                                  )} rows • ${cols} columns`
                                : `${lines.length} lines`,
                            }
                          );
                        }}
                        options={{
                          minimap: { enabled: false },
                          fontSize: 12,
                          lineNumbers: "on",
                          scrollBeyondLastLine: false,
                          automaticLayout: true,
                          padding: { top: 10, bottom: 10 },
                        }}
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          TAB 3: AUTOGRADER VALIDATION CHECKPOINTS (WITH MONACO PYTHON EDITOR)
         ===================================================================== */}
      {activeSubTab === "autograder" && (
        <div className="space-y-3">
          <div className="flex items-center justify-between bg-white p-3.5 rounded-xl border border-slate-200">
            <div>
              <p className="text-xs font-bold text-brand-dark">
                Autograder Validation Checkpoints (`pytest` / Python `assert`)
              </p>
              <p className="text-[11px] text-slate-500">
                These checks populate the learner&apos;s bottom Automated Grader Footer and verify live variables or printed output in Python 3.11.
              </p>
            </div>
            <button
              type="button"
              onClick={handleAddTest}
              className="px-3.5 py-1.5 rounded-lg bg-brand-teal hover:bg-[#006066] text-white text-xs font-semibold shrink-0 transition-colors"
            >
              + Add Checkpoint
            </button>
          </div>

          {config.autograderTests.length === 0 ? (
            <div className="text-center py-8 bg-white rounded-xl border border-dashed border-slate-200 text-xs text-slate-500">
              No autograder checkpoints yet. Click{" "}
              <strong>+ Add Checkpoint</strong> above to add Python{" "}
              <code className="font-mono">assert</code> tests.
            </div>
          ) : (
            config.autograderTests.map((test, idx) => (
              <div
                key={test.id}
                className="p-4 rounded-xl border border-slate-200 bg-white space-y-3 shadow-2xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="w-2 h-2 rounded-full bg-brand-teal shrink-0"></span>
                  <input
                    type="text"
                    value={test.label}
                    onChange={(e) =>
                      handleUpdateTest(idx, { label: e.target.value })
                    }
                    className="flex-1 min-w-[180px] px-2.5 py-1.5 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-lg text-brand-dark focus:bg-white focus:border-brand-teal outline-none"
                    placeholder="e.g. Test 1.1: Dataset Loaded"
                  />
                  <select
                    value={
                      test.targetCellId
                        ? `id:${test.targetCellId}`
                        : test.targetCellIndex
                        ? `idx:${test.targetCellIndex}`
                        : ""
                    }
                    onChange={(e) => {
                      const val = e.target.value;
                      if (!val) {
                        handleUpdateTest(idx, {
                          targetCellIndex: null,
                          targetCellId: null,
                        });
                        return;
                      }
                      if (val.startsWith("id:")) {
                        const cellId = val.slice(3);
                        const cIdx = config.cells.findIndex((c) => c.id === cellId);
                        handleUpdateTest(idx, {
                          targetCellId: cellId,
                          targetCellIndex: cIdx >= 0 ? cIdx + 1 : null,
                        });
                      } else if (val.startsWith("idx:")) {
                        const cellNum = parseInt(val.slice(4));
                        const cellObj = config.cells[cellNum - 1];
                        handleUpdateTest(idx, {
                          targetCellIndex: cellNum,
                          targetCellId: cellObj ? cellObj.id : null,
                        });
                      }
                    }}
                    className="px-2.5 py-1.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-700 max-w-[280px] truncate"
                    title="Choose whether this check grades the entire notebook or targets a specific cell"
                  >
                    <option value="">Target: All Cells (Shared Kernel)</option>
                    {config.cells.map((c, cIdx) => {
                      const rawFirstLine = (c.source || "").trim().split("\n")[0] || "";
                      const previewSnippet =
                        rawFirstLine.length > 28
                          ? rawFirstLine.slice(0, 28) + "..."
                          : rawFirstLine || (c.type === "code" ? "# empty cell" : "Markdown text");
                      const label =
                        c.type === "code"
                          ? `Cell [${cIdx + 1}] (Python): ${previewSnippet}`
                          : `Cell [${cIdx + 1}] (MD): ${previewSnippet}`;
                      return (
                        <option key={c.id} value={`id:${c.id}`}>
                          {label}
                        </option>
                      );
                    })}
                  </select>
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      value={test.points}
                      onChange={(e) =>
                        handleUpdateTest(idx, {
                          points: parseInt(e.target.value) || 10,
                        })
                      }
                      className="w-16 px-2 py-1.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg text-right text-brand-teal font-bold"
                    />
                    <span className="text-[10px] font-mono text-slate-500">
                      pts
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteTest(idx)}
                    className="text-slate-400 hover:text-red-600 text-xs px-1.5"
                  >
                    <i className="fas fa-trash-alt"></i>
                  </button>
                </div>

                {/* Quick Templates */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-mono text-slate-400 mr-1">
                    Quick Templates:
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      handleUpdateTest(idx, {
                        assertionCode: `assert "heelo" in last_output, f"Expected 'heelo', got '{last_output}'"`,
                      })
                    }
                    className="px-2 py-0.5 rounded bg-slate-100 hover:bg-brand-teal/10 hover:text-brand-teal text-[10px] font-mono text-slate-600 transition-colors"
                  >
                    + Check print() Output
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleUpdateTest(idx, {
                        assertionCode: `assert "my_var" in globals() and my_var == 10, "Define my_var = 10"`,
                      })
                    }
                    className="px-2 py-0.5 rounded bg-slate-100 hover:bg-brand-teal/10 hover:text-brand-teal text-[10px] font-mono text-slate-600 transition-colors"
                  >
                    + Check Variable
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleUpdateTest(idx, {
                        assertionCode: `assert "my_func" in globals() and callable(my_func), "Define function my_func()"`,
                      })
                    }
                    className="px-2 py-0.5 rounded bg-slate-100 hover:bg-brand-teal/10 hover:text-brand-teal text-[10px] font-mono text-slate-600 transition-colors"
                  >
                    + Check Function
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleUpdateTest(idx, {
                        assertionCode: `assert "df" in globals() and len(df) > 0, "Load dataset into df"`,
                      })
                    }
                    className="px-2 py-0.5 rounded bg-slate-100 hover:bg-brand-teal/10 hover:text-brand-teal text-[10px] font-mono text-slate-600 transition-colors"
                  >
                    + Check DataFrame
                  </button>
                </div>

                {/* Monaco Python Assertion Editor */}
                <div className="rounded-lg overflow-hidden border border-slate-800 bg-[#1e1e1e]">
                  <Editor
                    height="82px"
                    language="python"
                    theme="vs-dark"
                    value={test.assertionCode}
                    onChange={(val) =>
                      handleUpdateTest(idx, { assertionCode: val ?? "" })
                    }
                    options={{
                      minimap: { enabled: false },
                      fontSize: 12,
                      fontFamily:
                        "var(--font-jetbrains-mono), 'Fira Code', monospace",
                      lineNumbers: "off",
                      scrollBeyondLastLine: false,
                      automaticLayout: true,
                      padding: { top: 10, bottom: 10 },
                      wordWrap: "on",
                    }}
                  />
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* =====================================================================
          TAB 4: INSTRUCTIONS & THEORY (LEFT-PANE GUIDE WITH MARKDOWN STUDIO)
         ===================================================================== */}
      {activeSubTab === "deliverables" && (
        <div className="space-y-4">
          {/* 1. Instructions & Theory Markdown Content */}
          <div className="bg-white p-4 rounded-xl border border-slate-200 space-y-2.5">
            <div className="flex items-center justify-between">
              <div>
                <label className="block text-xs font-bold text-brand-dark">
                  Instructions &amp; Theory (Learner Left-Pane Guide — Supports Markdown &amp; Tables)
                </label>
                <p className="text-[11px] text-slate-500">
                  This content appears directly inside the learner&apos;s{" "}
                  <strong>Instructions &amp; Theory</strong> tab on the left side of the workbench.
                </p>
              </div>
            </div>
            <MarkdownStudioEditor
              value={config.overview || ""}
              onChange={(val) => syncConfig({ ...config, overview: val })}
              placeholder="Explain the core concepts, formulas, tables, and background theory for this lab..."
              minRows={7}
            />
          </div>

          {/* 2. Pro Tip Callout Box */}
          <div className="bg-white p-4 rounded-xl border border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-xs font-bold text-brand-dark flex items-center gap-1.5">
                  <i className="fas fa-lightbulb text-amber-500"></i>
                  Pro Tip Callout Box (Optional)
                </span>
                <p className="text-[11px] text-slate-500">
                  Highlighted blue callout card displayed beneath the theory section.
                </p>
              </div>
              {config.proTip ? (
                <button
                  type="button"
                  onClick={() => syncConfig({ ...config, proTip: undefined })}
                  className="px-2.5 py-1 rounded-lg border border-red-200 bg-red-50/60 hover:bg-red-100 text-red-600 text-[11px] font-semibold transition-colors"
                >
                  Remove Pro Tip
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    syncConfig({
                      ...config,
                      proTip: {
                        title: "Pro Tip",
                        content:
                          "Vectorized Pandas operations execute in compiled C loops and are significantly faster than row-by-row iteration.",
                      },
                    })
                  }
                  className="px-3 py-1 rounded-lg bg-brand-teal hover:bg-[#006066] text-white text-xs font-semibold transition-colors"
                >
                  + Add Pro Tip
                </button>
              )}
            </div>

            {config.proTip && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 p-3 rounded-lg bg-sky-50/50 border border-sky-200/70">
                <div>
                  <label className="block text-[10px] font-mono font-bold uppercase text-slate-500 mb-1">
                    Callout Title
                  </label>
                  <input
                    type="text"
                    value={config.proTip.title ?? ""}
                    onChange={(e) =>
                      syncConfig({
                        ...config,
                        proTip: {
                          title: e.target.value,
                          content: config.proTip?.content || "",
                        },
                      })
                    }
                    className="w-full px-2.5 py-1.5 text-xs font-semibold bg-white border border-slate-200 rounded text-brand-dark"
                    placeholder="Pro Tip: Vectorization"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-[10px] font-mono font-bold uppercase text-slate-500 mb-1">
                    Callout Message
                  </label>
                  <input
                    type="text"
                    value={config.proTip.content ?? ""}
                    onChange={(e) =>
                      syncConfig({
                        ...config,
                        proTip: {
                          title: config.proTip?.title || "Pro Tip",
                          content: e.target.value,
                        },
                      })
                    }
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded text-slate-700"
                    placeholder="Helpful hint or best practice..."
                  />
                </div>
              </div>
            )}
          </div>

          {/* 3. Step-by-Step Learner Deliverables Checklist */}
          <div className="bg-white p-4 rounded-xl border border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-xs font-bold text-brand-dark">
                  Your Lab Deliverables Checklist
                </span>
                <p className="text-[11px] text-slate-500">
                  Interactive numbered steps in the left pane. Clicking a step jumps the learner to the target cell.
                </p>
              </div>
              <button
                type="button"
                onClick={handleAddDeliverable}
                className="px-3 py-1 rounded-lg bg-brand-teal hover:bg-[#006066] text-white text-xs font-semibold transition-colors"
              >
                + Add Step
              </button>
            </div>

            {config.deliverables.length === 0 ? (
              <div className="text-center py-6 text-xs text-slate-400 border border-dashed border-slate-200 rounded-lg">
                No deliverable steps added yet.
              </div>
            ) : (
              config.deliverables.map((deliv, idx) => (
                <div
                  key={deliv.id || idx}
                  className="p-3 rounded-lg border border-slate-200 bg-slate-50 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="w-5 h-5 rounded-full bg-brand-teal text-white font-bold text-[11px] flex items-center justify-center shrink-0">
                      {idx + 1}
                    </span>
                    <input
                      type="text"
                      value={deliv.title ?? ""}
                      onChange={(e) =>
                        handleUpdateDeliverable(idx, { title: e.target.value })
                      }
                      className="flex-1 px-2.5 py-1 text-xs font-semibold bg-white border border-slate-200 rounded text-brand-dark"
                      placeholder="Deliverable title..."
                    />
                    <input
                      type="text"
                      value={deliv.targetBadge ?? ""}
                      onChange={(e) =>
                        handleUpdateDeliverable(idx, {
                          targetBadge: e.target.value,
                        })
                      }
                      className="w-36 px-2 py-1 text-[11px] font-mono bg-white border border-slate-200 rounded"
                      placeholder="Target: Cell [1]"
                    />
                    <button
                      type="button"
                      onClick={() => handleDeleteDeliverable(idx)}
                      className="text-slate-400 hover:text-red-600 text-xs px-1"
                    >
                      <i className="fas fa-trash-alt"></i>
                    </button>
                  </div>
                  <input
                    type="text"
                    value={deliv.description ?? ""}
                    onChange={(e) =>
                      handleUpdateDeliverable(idx, {
                        description: e.target.value,
                      })
                    }
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded text-slate-600"
                    placeholder="Detailed step instruction..."
                  />
                </div>
              ))
            )}
          </div>

          {/* 4. Expected Output Schema Preview Table */}
          <div className="bg-white p-4 rounded-xl border border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-xs font-bold text-brand-dark flex items-center gap-1.5">
                  <i className="fas fa-table text-slate-500"></i>
                  Expected Output Schema Preview Table (Optional)
                </span>
                <p className="text-[11px] text-slate-500">
                  Collapsible schema table in the left pane showing expected column names, data types, and null rules.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  syncConfig({
                    ...config,
                    schemaPreview: [
                      ...(config.schemaPreview || []),
                      {
                        column: "column_name",
                        dtype: "float64",
                        nullsAllowed: "0% (Post-Clean)",
                      },
                    ],
                  })
                }
                className="px-3 py-1 rounded-lg bg-brand-teal hover:bg-[#006066] text-white text-xs font-semibold transition-colors"
              >
                + Add Schema Row
              </button>
            </div>

            {!config.schemaPreview || config.schemaPreview.length === 0 ? (
              <div className="text-center py-5 text-xs text-slate-400 border border-dashed border-slate-200 rounded-lg">
                No schema preview rows configured (accordion hidden for learners).
              </div>
            ) : (
              <div className="space-y-2">
                {config.schemaPreview.map((row, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-1 md:grid-cols-7 gap-2 p-2.5 rounded-lg bg-slate-50 border border-slate-200 items-center"
                  >
                    <input
                      type="text"
                      value={row.column ?? ""}
                      onChange={(e) => {
                        const next = [...(config.schemaPreview || [])];
                        next[idx] = { ...row, column: e.target.value };
                        syncConfig({ ...config, schemaPreview: next });
                      }}
                      className="md:col-span-2 px-2.5 py-1 text-xs font-mono font-semibold bg-white border border-slate-200 rounded text-brand-dark"
                      placeholder="Column (e.g. customer_id)"
                    />
                    <input
                      type="text"
                      value={row.dtype ?? ""}
                      onChange={(e) => {
                        const next = [...(config.schemaPreview || [])];
                        next[idx] = { ...row, dtype: e.target.value };
                        syncConfig({ ...config, schemaPreview: next });
                      }}
                      className="md:col-span-2 px-2.5 py-1 text-xs font-mono bg-white border border-slate-200 rounded text-sky-700"
                      placeholder="Dtype (e.g. float64)"
                    />
                    <input
                      type="text"
                      value={row.nullsAllowed ?? (row as any).validation ?? ""}
                      onChange={(e) => {
                        const next = [...(config.schemaPreview || [])];
                        next[idx] = { ...row, nullsAllowed: e.target.value };
                        syncConfig({ ...config, schemaPreview: next });
                      }}
                      className="md:col-span-2 px-2.5 py-1 text-xs font-mono bg-white border border-slate-200 rounded text-slate-700"
                      placeholder="Nulls Allowed (e.g. 0% Post-Clean)"
                    />
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => {
                          const next = (config.schemaPreview || []).filter(
                            (_, i) => i !== idx
                          );
                          syncConfig({ ...config, schemaPreview: next });
                        }}
                        className="text-slate-400 hover:text-red-600 text-xs px-1.5"
                        title="Remove Schema Row"
                      >
                        <i className="fas fa-trash-alt"></i>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 5: VIDEO TIMESTAMPS & RUBRIC
         ===================================================================== */}
      {activeSubTab === "timestamps" && (
        <div className="space-y-4">
          {/* Synchronized Code Timestamps */}
          <div className="bg-white p-4 rounded-xl border border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-bold text-brand-dark">
                  Synchronized Video-to-Cell Timestamps
                </p>
                <p className="text-[11px] text-slate-500">
                  Clicking a timestamp in the learner&apos;s Video Recap tab jumps directly to the linked Notebook Cell.
                </p>
              </div>
              <button
                type="button"
                onClick={handleAddTimestamp}
                className="px-3 py-1 rounded-lg bg-brand-teal hover:bg-[#006066] text-white text-xs font-semibold transition-colors"
              >
                + Add Timestamp
              </button>
            </div>

            {(config.videoRecap?.timestamps || []).length === 0 ? (
              <div className="text-center py-6 text-xs text-slate-400 border border-dashed border-slate-200 rounded-lg">
                No video timestamps configured yet.
              </div>
            ) : (
              (config.videoRecap?.timestamps || []).map((ts, idx) => (
                <div
                  key={ts.id}
                  className="grid grid-cols-1 md:grid-cols-6 gap-2 p-2.5 rounded-lg bg-slate-50 border border-slate-200 items-center"
                >
                  <input
                    type="text"
                    value={ts.time}
                    onChange={(e) => {
                      const list = [...(config.videoRecap?.timestamps || [])];
                      list[idx] = { ...ts, time: e.target.value };
                      syncConfig({
                        ...config,
                        videoRecap: { ...config.videoRecap!, timestamps: list },
                      });
                    }}
                    className="px-2 py-1 text-xs font-mono bg-white border border-slate-200 rounded"
                    placeholder="02:15"
                  />
                  <input
                    type="text"
                    value={ts.title}
                    onChange={(e) => {
                      const list = [...(config.videoRecap?.timestamps || [])];
                      list[idx] = { ...ts, title: e.target.value };
                      syncConfig({
                        ...config,
                        videoRecap: { ...config.videoRecap!, timestamps: list },
                      });
                    }}
                    className="md:col-span-2 px-2 py-1 text-xs font-semibold bg-white border border-slate-200 rounded"
                    placeholder="Timestamp topic"
                  />
                  <input
                    type="text"
                    value={ts.description}
                    onChange={(e) => {
                      const list = [...(config.videoRecap?.timestamps || [])];
                      list[idx] = { ...ts, description: e.target.value };
                      syncConfig({
                        ...config,
                        videoRecap: { ...config.videoRecap!, timestamps: list },
                      });
                    }}
                    className="md:col-span-2 px-2 py-1 text-xs bg-white border border-slate-200 rounded"
                    placeholder="Short description"
                  />
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      min={1}
                      value={ts.targetCellIndex}
                      onChange={(e) => {
                        const cellNum = parseInt(e.target.value) || 1;
                        const cellObj = config.cells[cellNum - 1];
                        const list = [...(config.videoRecap?.timestamps || [])];
                        list[idx] = {
                          ...ts,
                          targetCellIndex: cellNum,
                          targetCellId: cellObj ? cellObj.id : null,
                          cellLabel: `Jump to Cell [${cellNum}]`,
                        };
                        syncConfig({
                          ...config,
                          videoRecap: {
                            ...config.videoRecap!,
                            timestamps: list,
                          },
                        });
                      }}
                      className="w-14 px-2 py-1 text-xs font-mono bg-white border border-slate-200 rounded"
                      title="Target Cell Number"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const list = (
                          config.videoRecap?.timestamps || []
                        ).filter((_, i) => i !== idx);
                        syncConfig({
                          ...config,
                          videoRecap: {
                            ...config.videoRecap!,
                            timestamps: list,
                          },
                        });
                      }}
                      className="text-slate-400 hover:text-red-600 text-xs px-1"
                    >
                      <i className="fas fa-trash-alt"></i>
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Grading Rubric Editor */}
          <div className="bg-white p-4 rounded-xl border border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-bold text-brand-dark">
                  Evaluation Rubric (Powers Learner Rubric Tab)
                </p>
                <p className="text-[11px] text-slate-500">
                  Define transparent grading criteria shown to students before they submit.
                </p>
              </div>
              <button
                type="button"
                onClick={handleAddRubricItem}
                className="px-3 py-1 rounded-lg bg-brand-teal hover:bg-[#006066] text-white text-xs font-semibold transition-colors"
              >
                + Add Criterion
              </button>
            </div>

            {(config.rubric || []).length === 0 ? (
              <div className="text-center py-6 text-xs text-slate-400 border border-dashed border-slate-200 rounded-lg">
                No rubric criteria configured yet.
              </div>
            ) : (
              (config.rubric || []).map((item, idx) => (
                <div
                  key={item.id}
                  className="grid grid-cols-1 md:grid-cols-6 gap-2 p-2.5 rounded-lg bg-slate-50 border border-slate-200 items-center"
                >
                  <input
                    type="text"
                    value={item.criterion}
                    onChange={(e) => {
                      const list = [...(config.rubric || [])];
                      list[idx] = { ...item, criterion: e.target.value };
                      syncConfig({ ...config, rubric: list });
                    }}
                    className="md:col-span-2 px-2.5 py-1 text-xs font-semibold bg-white border border-slate-200 rounded"
                    placeholder="Criterion title"
                  />
                  <input
                    type="text"
                    value={item.description}
                    onChange={(e) => {
                      const list = [...(config.rubric || [])];
                      list[idx] = { ...item, description: e.target.value };
                      syncConfig({ ...config, rubric: list });
                    }}
                    className="md:col-span-3 px-2.5 py-1 text-xs bg-white border border-slate-200 rounded"
                    placeholder="Description"
                  />
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      value={item.points}
                      onChange={(e) => {
                        const list = [...(config.rubric || [])];
                        list[idx] = {
                          ...item,
                          points: parseInt(e.target.value) || 10,
                        };
                        syncConfig({ ...config, rubric: list });
                      }}
                      className="w-16 px-2 py-1 text-xs font-mono font-bold text-brand-teal bg-white border border-slate-200 rounded text-right"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const list = (config.rubric || []).filter(
                          (_, i) => i !== idx
                        );
                        syncConfig({ ...config, rubric: list });
                      }}
                      className="text-slate-400 hover:text-red-600 text-xs px-1"
                    >
                      <i className="fas fa-trash-alt"></i>
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

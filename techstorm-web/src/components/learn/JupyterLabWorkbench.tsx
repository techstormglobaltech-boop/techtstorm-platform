"use client";

import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import Link from "next/link";
import Editor from "@monaco-editor/react";
import ReactMarkdown from "react-markdown";
import toast from "react-hot-toast";
import {
  JupyterLabConfig,
  JupyterCell,
  parseJupyterLabConfig,
  isJupyterLabLesson,
  exportCellsToIpynb,
  parseIpynbJson,
  getMountedFilesList,
  getFileVirtualPath,
  getPythonLoadSnippet,
} from "@/lib/jupyter-types";
import { usePythonKernel, AutograderResult } from "@/hooks/usePythonKernel";
import { askAiTutor } from "@/app/actions/ai";
import { sanitizeNotebookHtml } from "@/lib/sanitize-html";
import LessonQuiz from "./LessonQuiz";
import FileUploader from "@/components/ui/FileUploader";
import RichMarkdownContent from "@/components/ui/RichMarkdownContent";
import WorkbenchTourOverlay, {
  WORKBENCH_TOUR_STORAGE_KEY,
  WorkbenchTourStep,
} from "./WorkbenchTourOverlay";

interface JupyterLabWorkbenchProps {
  course: any;
  activeLesson: any;
  allLessons?: any[];
  onSelectLesson: (lesson: any) => void;
  onMarkComplete: () => Promise<void>;
  isCompleting?: boolean;
  onSubmitLab: (assignmentId: string, submissionSummary: string, fileUrl?: string | null) => Promise<void>;
  onSaveNotebook?: (lessonId: string, content: string) => Promise<void>;
  isSubmittingLab: boolean;
}

function extractCellsFromSubmission(
  content: string | undefined | null,
  mentorCells: JupyterCell[] = []
): JupyterCell[] | null {
  if (!content) return null;
  const clean = content.trim();
  if (!clean) return null;

  // 1. Structured JSON (techstorm-jupyter-v1 format)
  if (clean.startsWith("{")) {
    try {
      const parsed = JSON.parse(clean);
      if (Array.isArray(parsed.cells) && parsed.cells.length > 0) {
        const mentorMap = new Map(mentorCells.map((mc) => [mc.id, mc]));
        return parsed.cells.map((sc: any, idx: number) => {
          const mentorCell = mentorMap.get(sc.id);
          const isReadOnly = Boolean(mentorCell?.readOnly);
          return {
            id: sc.id || `cell-${idx + 1}`,
            type: sc.type === "markdown" ? ("markdown" as const) : ("code" as const),
            source: isReadOnly ? (mentorCell?.source ?? sc.source ?? "") : (sc.source ?? ""),
            defaultSource: mentorCell?.defaultSource ?? mentorCell?.source ?? sc.source,
            readOnly: isReadOnly,
            executionCount: sc.executionCount ?? (sc.type === "code" ? Number(sc.cellNum) || 1 : null),
            output: sc.output || null,
          };
        });
      }
    } catch {
      // fallback
    }
  }

  // 2. Fallback: try parsing as raw .ipynb JSON
  try {
    const imported = parseIpynbJson(clean);
    if (imported.length > 0) {
      return imported;
    }
  } catch {
    // ignore
  }

  // 3. Fallback: plaintext legacy format (# --- In [1] ---)
  if (clean.includes("# --- In [") || clean.includes("[Jupyter Lab Submission:")) {
    const blocks = clean.split(/(?=# --- In \[\d+\] ---|# \[Markdown\]:)/g);
    const parsedLegacy: JupyterCell[] = [];
    blocks.forEach((block, idx) => {
      const trimmed = block.trim();
      if (trimmed.startsWith("# [Markdown]:")) {
        parsedLegacy.push({
          id: `cell-legacy-md-${idx}`,
          type: "markdown",
          source: trimmed.replace("# [Markdown]:", "").trim(),
          readOnly: false,
        });
      } else {
        const match = trimmed.match(/^# --- In \[(\d+)\] ---\s*([\s\S]*)$/);
        if (match) {
          const cellNum = match[1];
          const rest = match[2];
          const split = rest.split(/# Output:\s*\n/);
          const code = split[0].trim();
          const out = split[1] ? split[1].replace(/^# /gm, "").trim() : null;
          parsedLegacy.push({
            id: `cell-legacy-code-${idx}`,
            type: "code",
            source: code,
            readOnly: false,
            executionCount: Number(cellNum) || null,
            output: out ? { stdout: out } : null,
          });
        }
      }
    });
    if (parsedLegacy.length > 0) return parsedLegacy;
  }

  return null;
}

export default function JupyterLabWorkbench({
  course,
  activeLesson,
  allLessons = [],
  onSelectLesson,
  onMarkComplete,
  isCompleting = false,
  onSubmitLab,
  onSaveNotebook,
  isSubmittingLab,
}: JupyterLabWorkbenchProps) {
  const labConfig: JupyterLabConfig = useMemo(
    () => parseJupyterLabConfig(activeLesson),
    [activeLesson]
  );

  const isCustomJupyterLesson = useMemo(
    () => isJupyterLabLesson(activeLesson),
    [activeLesson]
  );

  const storageKey = `ts_jupyter_cells_${activeLesson?.id || "default"}`;

  const assignment = activeLesson.assignments?.[0];
  const existingSubmission = assignment?.submissions?.[0];
  const lessonProgress = activeLesson.userProgress?.[0];
  const cloudNotebookRaw = existingSubmission?.content || lessonProgress?.notebookState || null;
  const cloudTimestamp = Math.max(
    existingSubmission?.updatedAt ? new Date(existingSubmission.updatedAt).getTime() : 0,
    existingSubmission?.submittedAt ? new Date(existingSubmission.submittedAt).getTime() : 0,
    lessonProgress?.notebookState && lessonProgress?.updatedAt
      ? new Date(lessonProgress.updatedAt).getTime()
      : 0
  );

  const parsedSubmissionData = useMemo(() => {
    if (!existingSubmission?.content) return null;
    try {
      const trimmed = existingSubmission.content.trim();
      if (trimmed.startsWith("{")) {
        return JSON.parse(trimmed);
      }
    } catch {
      // ignore
    }
    return null;
  }, [existingSubmission?.content]);

  const isCloudDraft = Boolean(parsedSubmissionData?.isDraft === true);
  const [localSubmitted, setLocalSubmitted] = useState(false);
  const [isSavingProgress, setIsSavingProgress] = useState(false);
  const [hasUnsavedCloudChanges, setHasUnsavedCloudChanges] = useState(false);

  useEffect(() => {
    setLocalSubmitted(false);
  }, [activeLesson?.id]);

  const hasSubmitted = Boolean(
    (existingSubmission && !isCloudDraft) || localSubmitted
  );

  const [cells, setCells] = useState<JupyterCell[]>(labConfig.cells);
  const [selectedCellId, setSelectedCellId] = useState<string>(
    labConfig.cells[1]?.id || labConfig.cells[0]?.id || ""
  );
  const [editingMarkdownId, setEditingMarkdownId] = useState<string | null>(null);
  const [runningCellId, setRunningCellId] = useState<string | null>(null);
  const [isRunningAll, setIsRunningAll] = useState(false);
  const [isGrading, setIsGrading] = useState(false);

  // Layout mode: split (42% / 58%), lesson-only (100% left), notebook-only (100% right)
  const [layoutMode, setLayoutMode] = useState<"split" | "lesson" | "notebook">("split");

  // Left pane active tab
  const [leftTab, setLeftTab] = useState<"instructions" | "video" | "quiz" | "rubric">(
    "instructions"
  );
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [isTourOpen, setIsTourOpen] = useState(false);
  const [transcriptSearch, setTranscriptSearch] = useState("");
  const [highlightedCellId, setHighlightedCellId] = useState<string | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<string>("Saved");
  const [attachedFileUrl, setAttachedFileUrl] = useState<string | null>(null);

  // Auto-launch the interactive walkthrough on the learner's first visit
  useEffect(() => {
    try {
      const seen = localStorage.getItem(WORKBENCH_TOUR_STORAGE_KEY);
      if (!seen) {
        const timer = window.setTimeout(() => {
          setIsTourOpen(true);
        }, 650);
        return () => window.clearTimeout(timer);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const handlePrepareTourStep = useCallback((step: WorkbenchTourStep) => {
    if (step.prepareState?.layoutMode) {
      setLayoutMode(step.prepareState.layoutMode);
    }
    if (step.prepareState?.leftTab) {
      setLeftTab(step.prepareState.leftTab);
    }
    if (typeof step.prepareState?.sidebarOpen === "boolean") {
      setSidebarOpen(step.prepareState.sidebarOpen);
    }
  }, []);

  // AI Tutor per-cell state
  const [aiTutorCellId, setAiTutorCellId] = useState<string | null>(null);
  const [aiTutorLoading, setAiTutorLoading] = useState(false);
  const [aiTutorFeedback, setAiTutorFeedback] = useState<string | null>(null);

  // Autograder results map
  const [testResults, setTestResults] = useState<Record<string, AutograderResult>>({});

  const cellRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const ipynbInputRef = useRef<HTMLInputElement | null>(null);
  const executeCellRef = useRef<(cellId: string, advanceNext?: boolean) => void>(() => {});

  // Prepare mounted files for Pyodide virtual FS (supports multi-file folder structure)
  const workspaceFiles = useMemo(
    () => getMountedFilesList(labConfig),
    [labConfig]
  );

  const mountedFiles = useMemo(() => {
    return workspaceFiles.map((f) => ({
      filename: getFileVirtualPath(f),
      content: f.csvContent,
    }));
  }, [workspaceFiles]);

  const { status, statusMessage, runCell, runAutograder, resetKernel } =
    usePythonKernel(mountedFiles);

  // Automatically pick the most relevant left tab when switching lessons
  useEffect(() => {
    if (!activeLesson) return;
    if (activeLesson.type === "QUIZ" && activeLesson.quizzes?.[0]) {
      setLeftTab("quiz");
    } else if (activeLesson.type === "VIDEO" && activeLesson.videoUrl) {
      setLeftTab("video");
    } else {
      setLeftTab("instructions");
    }
    setAttachedFileUrl(null);
  }, [activeLesson?.id, activeLesson?.type, activeLesson?.videoUrl]);

  // Load saved cells from localStorage or cloud submission, syncing mentor lock state
  useEffect(() => {
    let localCells: JupyterCell[] | null = null;
    let localUpdatedAt = 0;

    try {
      const savedRaw = localStorage.getItem(storageKey);
      if (savedRaw) {
        const parsed = JSON.parse(savedRaw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          localCells = parsed;
        } else if (parsed && Array.isArray(parsed.cells) && parsed.cells.length > 0) {
          localCells = parsed.cells;
          localUpdatedAt = Number(parsed.updatedAt) || 0;
        }
      }
    } catch {
      // ignore storage errors
    }

    const serverCells = extractCellsFromSubmission(
      cloudNotebookRaw,
      labConfig.cells
    );
    const serverTimestamp = cloudTimestamp;

    const mentorMap = new Map(
      (labConfig.cells || []).map((mc) => [mc.id, mc])
    );

    const applyMentorLocks = (inputCells: JupyterCell[]) => {
      return inputCells.map((sc: JupyterCell) => {
        const mentorCell = mentorMap.get(sc.id);
        if (mentorCell?.readOnly) {
          return {
            ...sc,
            type: mentorCell.type,
            source: mentorCell.source,
            defaultSource: mentorCell.defaultSource ?? mentorCell.source,
            readOnly: true,
          };
        }
        return {
          ...sc,
          readOnly: Boolean(mentorCell?.readOnly),
        };
      });
    };

    const fingerprint = (list: JupyterCell[]) =>
      JSON.stringify(
        list.map((c) => ({
          id: c.id,
          type: c.type,
          source: c.source,
          stdout: c.output?.stdout || null,
          error: c.output?.error || null,
          resultText: c.output?.resultText || null,
          html: c.output?.html || null,
          imgCount: c.output?.images?.length || 0,
        }))
      );

    // Priority 1: Cloud submission or saved draft exists AND (no local cache on this browser OR cloud is newer)
    if (serverCells && (!localCells || serverTimestamp > localUpdatedAt)) {
      const synced = applyMentorLocks(serverCells);
      setCells(synced);
      setSelectedCellId(synced[1]?.id || synced[0]?.id || "");
      setTestResults({});
      setHasUnsavedCloudChanges(false);
      setLastSavedAt("Synced to Cloud");
      try {
        localStorage.setItem(
          storageKey,
          JSON.stringify({
            updatedAt: serverTimestamp || Date.now(),
            cells: synced,
          })
        );
      } catch {}
      return;
    }

    // Priority 2: Use local storage cache if available
    if (localCells && localCells.length > 0) {
      const synced = applyMentorLocks(localCells);
      const serverSynced = serverCells ? applyMentorLocks(serverCells) : null;
      const matchesCloud = Boolean(
        serverSynced && fingerprint(synced) === fingerprint(serverSynced)
      );
      setCells(synced);
      setSelectedCellId(synced[1]?.id || synced[0]?.id || "");
      setTestResults({});
      setHasUnsavedCloudChanges(!matchesCloud);
      setLastSavedAt(matchesCloud ? "Synced to Cloud" : "Unsaved (Local)");
      return;
    }

    // Priority 3: Fall back to instructor starter cells
    setCells(labConfig.cells);
    setSelectedCellId(labConfig.cells[1]?.id || labConfig.cells[0]?.id || "");
    setTestResults({});
    setHasUnsavedCloudChanges(false);
    setLastSavedAt("Starter Code");
  }, [
    activeLesson?.id,
    cloudNotebookRaw,
    cloudTimestamp,
    labConfig.cells,
    storageKey,
  ]);

  // Warn learner before closing tab if local changes haven't been synced to cloud yet
  useEffect(() => {
    if (!hasUnsavedCloudChanges) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [hasUnsavedCloudChanges]);

  // Persist cell edits to localStorage and mark dirty relative to cloud
  const saveCellsToLocal = useCallback(
    (updatedCells: JupyterCell[]) => {
      setCells(updatedCells);
      setHasUnsavedCloudChanges(true);
      try {
        localStorage.setItem(
          storageKey,
          JSON.stringify({
            updatedAt: Date.now(),
            cells: updatedCells,
          })
        );
        setLastSavedAt("Unsaved (Local)");
      } catch {
        setLastSavedAt("Unsaved");
      }
    },
    [storageKey]
  );

  const updateCellSource = (cellId: string, newSource: string) => {
    let didChange = false;
    setCells((prev) => {
      const target = prev.find((c) => c.id === cellId);
      if (!target || target.readOnly || target.source === newSource) return prev;
      didChange = true;
      const next = prev.map((c) => (c.id === cellId ? { ...c, source: newSource } : c));
      try {
        localStorage.setItem(
          storageKey,
          JSON.stringify({
            updatedAt: Date.now(),
            cells: next,
          })
        );
      } catch {
        // ignore
      }
      return next;
    });
    if (didChange) {
      setHasUnsavedCloudChanges(true);
      setLastSavedAt("Unsaved (Local)");
    }
  };

  // Explicit Cloud Progress Save (works for ALL lessons: assignments AND video/reading/quiz notebooks)
  const handleSaveProgress = async () => {
    const assignmentId = activeLesson.assignments?.[0]?.id;
    const lessonId = activeLesson?.id;

    if (!assignmentId && (!lessonId || !onSaveNotebook)) {
      saveCellsToLocal(cells);
      toast.success("Progress saved locally");
      return;
    }

    setIsSavingProgress(true);
    setLastSavedAt("Syncing to cloud...");

    try {
      const submissionPayload = {
        version: "techstorm-jupyter-v1",
        notebookFilename: labConfig.notebookFilename || "notebook.ipynb",
        attachedFileUrl: attachedFileUrl || null,
        submittedAt: new Date().toISOString(),
        isDraft: true,
        autograder: {
          earnedPoints: 0,
          totalPoints:
            labConfig.autograderTests?.reduce(
              (acc, t) => acc + (t.points || 0),
              0
            ) || 0,
          passedTests: 0,
          totalTests: labConfig.autograderTests?.length || 0,
        },
        cells: cells.map((cell, idx) => ({
          id: cell.id,
          type: cell.type,
          cellNum: idx + 1,
          source: cell.source,
          executionCount:
            cell.executionCount ?? (cell.type === "code" ? idx + 1 : null),
          output: cell.output
            ? {
                stdout: cell.output.stdout || null,
                stderr: cell.output.stderr || null,
                html: cell.output.html || null,
                images:
                  cell.output.images && cell.output.images.length > 0
                    ? cell.output.images
                    : null,
                resultText: cell.output.resultText || null,
                error: cell.output.error || null,
              }
            : null,
        })),
      };

      const serialized = JSON.stringify(submissionPayload);

      if (assignmentId) {
        await onSubmitLab(assignmentId, serialized, attachedFileUrl);
      } else if (lessonId && onSaveNotebook) {
        await onSaveNotebook(lessonId, serialized);
      }

      const now = Date.now();
      try {
        localStorage.setItem(
          storageKey,
          JSON.stringify({
            updatedAt: now,
            cells,
          })
        );
      } catch {}

      const timeStr = new Date().toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      });
      setHasUnsavedCloudChanges(false);
      setLastSavedAt(`Synced ${timeStr}`);
      toast.success(
        "Notebook progress saved to cloud! You can resume from any browser."
      );
    } catch (err: any) {
      saveCellsToLocal(cells);
      toast.error(err?.message || "Failed to save progress to cloud");
      setHasUnsavedCloudChanges(true);
      setLastSavedAt("Unsaved (Local)");
    } finally {
      setIsSavingProgress(false);
    }
  };

  // Keyboard shortcut Ctrl+S / Cmd+S to save to cloud (capture phase so Monaco doesn't swallow it)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        e.stopPropagation();
        handleSaveProgress();
      }
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [cells, attachedFileUrl, activeLesson?.id, activeLesson?.assignments, labConfig]);

  const handleRevertCell = (cellId: string) => {
    saveCellsToLocal(
      cells.map((c) =>
        c.id === cellId
          ? {
              ...c,
              source: c.defaultSource ?? c.source,
              output: null,
              executionCount: null,
            }
          : c
      )
    );
    toast.success("Cell reverted to starter code");
  };

  const handleRevertAllToStarter = () => {
    if (
      !confirm(
        "Are you sure you want to revert this notebook back to the instructor's starter code? Any unsaved edits will be replaced."
      )
    ) {
      return;
    }
    setCells(labConfig.cells);
    try {
      localStorage.removeItem(storageKey);
    } catch {}
    if (cloudNotebookRaw) {
      setHasUnsavedCloudChanges(true);
      setLastSavedAt("Unsaved (Local)");
    } else {
      setHasUnsavedCloudChanges(false);
      setLastSavedAt("Starter Code");
    }
    toast.success("Notebook reverted to instructor starter code");
  };

  const handleExecuteCell = useCallback(
    async (cellId: string, advanceNext = false) => {
      const targetIndex = cells.findIndex((c) => c.id === cellId);
      const targetCell = cells[targetIndex];
      if (!targetCell) return;

      if (targetCell.type === "markdown") {
        setEditingMarkdownId(null);
        if (advanceNext && cells[targetIndex + 1]) {
          setSelectedCellId(cells[targetIndex + 1].id);
        }
        return;
      }

      setRunningCellId(cellId);
      const { output, execCount } = await runCell(targetCell.source, targetIndex + 1);

      setCells((prev) => {
        const next = prev.map((c) =>
          c.id === cellId ? { ...c, output, executionCount: execCount } : c
        );
        try {
          localStorage.setItem(
            storageKey,
            JSON.stringify({
              updatedAt: Date.now(),
              cells: next,
            })
          );
        } catch {
          // ignore
        }
        return next;
      });
      setHasUnsavedCloudChanges(true);
      setLastSavedAt("Unsaved (Local)");
      setRunningCellId(null);

      if (advanceNext && cells[targetIndex + 1]) {
        setSelectedCellId(cells[targetIndex + 1].id);
      }

      // Automatically run autograder checks in the background after code execution
      if (labConfig.autograderTests?.length > 0 && !output?.error) {
        const testsToRun = labConfig.autograderTests.map((t) => {
          if (t.targetCellId) {
            const cIdx = cells.findIndex((c) => c.id === t.targetCellId);
            if (cIdx >= 0) return { ...t, targetCellIndex: cIdx + 1 };
          }
          return t;
        });
        const results = await runAutograder(testsToRun);
        const map: Record<string, AutograderResult> = {};
        results.forEach((r) => {
          map[r.id] = r;
        });
        setTestResults(map);
      }
    },
    [cells, labConfig.autograderTests, runAutograder, runCell, storageKey]
  );

  useEffect(() => {
    executeCellRef.current = handleExecuteCell;
  }, [handleExecuteCell]);

  const handleRunAllCells = async () => {
    setIsRunningAll(true);
    for (let idx = 0; idx < cells.length; idx++) {
      const cell = cells[idx];
      if (cell.type === "code") {
        setSelectedCellId(cell.id);
        setRunningCellId(cell.id);
        const { output, execCount } = await runCell(cell.source, idx + 1);
        setCells((prev) => {
          const next = prev.map((c) =>
            c.id === cell.id ? { ...c, output, executionCount: execCount } : c
          );
          try {
            localStorage.setItem(
              storageKey,
              JSON.stringify({
                updatedAt: Date.now(),
                cells: next,
              })
            );
          } catch {}
          return next;
        });
      }
    }
    setHasUnsavedCloudChanges(true);
    setLastSavedAt("Unsaved (Local)");
    setRunningCellId(null);
    setIsRunningAll(false);

    if (labConfig.autograderTests?.length > 0) {
      await handleRunAllTests(true);
    }
  };

  const handleRunAllTests = async (skipCellExecution = false) => {
    if (!labConfig.autograderTests?.length) return;
    setIsGrading(true);

    // Ensure all code cells are executed in the Python kernel first so variables are defined
    if (!skipCellExecution) {
      for (let idx = 0; idx < cells.length; idx++) {
        const cell = cells[idx];
        if (cell.type === "code" && cell.source.trim()) {
          setRunningCellId(cell.id);
          const { output, execCount } = await runCell(cell.source, idx + 1);
          setCells((prev) =>
            prev.map((c) =>
              c.id === cell.id ? { ...c, output, executionCount: execCount } : c
            )
          );
        }
      }
      setRunningCellId(null);
    }

    const testsToRun = labConfig.autograderTests.map((t) => {
      if (t.targetCellId) {
        const cIdx = cells.findIndex((c) => c.id === t.targetCellId);
        if (cIdx >= 0) return { ...t, targetCellIndex: cIdx + 1 };
      }
      return t;
    });
    const results = await runAutograder(testsToRun);
    const map: Record<string, AutograderResult> = {};
    let passedCount = 0;
    results.forEach((r) => {
      map[r.id] = r;
      if (r.passed) passedCount++;
    });
    setTestResults(map);
    setIsGrading(false);

    if (passedCount === labConfig.autograderTests.length) {
      toast.success(`All ${passedCount} autograder checks passed!`);
    } else {
      toast(`${passedCount} of ${labConfig.autograderTests.length} checks passed`, {
        icon: "🧪",
      });
    }
    return map;
  };

  const handleAddCell = (
    type: "code" | "markdown" = "code",
    target: "after-selected" | "end" | number = "after-selected"
  ) => {
    const newCell: JupyterCell = {
      id: `cell-${Date.now()}`,
      type,
      source:
        type === "code"
          ? "# Write your Python code here\n"
          : "### Notes\nDouble-click to edit markdown...",
      defaultSource: "",
    };

    let insertAt = cells.length;
    if (typeof target === "number") {
      insertAt = Math.max(0, Math.min(cells.length, target));
    } else if (target === "after-selected") {
      const idx = cells.findIndex((c) => c.id === selectedCellId);
      insertAt = idx >= 0 ? idx + 1 : cells.length;
    } else if (target === "end") {
      insertAt = cells.length;
    }

    const updated = [
      ...cells.slice(0, insertAt),
      newCell,
      ...cells.slice(insertAt),
    ];
    saveCellsToLocal(updated);
    setSelectedCellId(newCell.id);
    if (type === "markdown") {
      setEditingMarkdownId(newCell.id);
    }

    setTimeout(() => {
      const el = cellRefs.current[newCell.id];
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    }, 60);
  };

  const handleMoveCell = (cellId: string, direction: "up" | "down") => {
    const idx = cells.findIndex((c) => c.id === cellId);
    if (idx < 0) return;
    const targetIdx = direction === "up" ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= cells.length) return;
    const copy = [...cells];
    const [moved] = copy.splice(idx, 1);
    copy.splice(targetIdx, 0, moved);
    saveCellsToLocal(copy);
  };

  const handleDeleteCell = (cellId: string) => {
    const target = cells.find((c) => c.id === cellId);
    if (target?.readOnly) {
      toast.error("This cell is locked by your instructor and cannot be deleted");
      return;
    }
    if (cells.length <= 1) {
      toast.error("Notebook must contain at least one cell");
      return;
    }
    const updated = cells.filter((c) => c.id !== cellId);
    saveCellsToLocal(updated);
    if (selectedCellId === cellId) {
      setSelectedCellId(updated[0]?.id || "");
    }
  };

  const handleChangeSelectedCellType = (newType: "code" | "markdown") => {
    const target = cells.find((c) => c.id === selectedCellId);
    if (target?.readOnly) {
      toast.error("This cell is locked by your instructor");
      return;
    }
    saveCellsToLocal(
      cells.map((c) => (c.id === selectedCellId ? { ...c, type: newType } : c))
    );
  };

  const handleResetKernel = () => {
    resetKernel();
    setTestResults({});
    setCells((prev) =>
      prev.map((c) => ({ ...c, output: null, executionCount: null }))
    );
    toast.success("Python 3.12 Kernel restarted & datasets re-mounted");
  };

  const handleDownloadIpynb = () => {
    const json = exportCellsToIpynb(cells);
    const blob = new Blob([json], { type: "application/x-ipynb+json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = labConfig.notebookFilename || "techstorm_lab.ipynb";
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Downloaded ${labConfig.notebookFilename}`);
  };

  const handleImportIpynb = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const content = String(ev.target?.result || "");
        const importedCells = parseIpynbJson(content);
        if (importedCells.length > 0) {
          saveCellsToLocal(importedCells);
          setSelectedCellId(importedCells[0].id);
          toast.success(`Imported ${importedCells.length} cells from ${file.name}`);
        }
      } catch (err: any) {
        toast.error(err?.message || "Invalid .ipynb file");
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  const handleDownloadDataset = () => {
    if (!labConfig.dataset) return;
    const blob = new Blob([labConfig.dataset.csvContent], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = labConfig.dataset.filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleJumpToCell = (cellTarget: number | string | null | undefined) => {
    if (cellTarget === null || cellTarget === undefined) return;
    if (layoutMode === "lesson") {
      setLayoutMode("split");
    }
    let target: JupyterCell | undefined;
    if (typeof cellTarget === "string") {
      target = cells.find((c) => c.id === cellTarget);
    }
    if (!target && typeof cellTarget === "number" && cellTarget > 0) {
      // 1-based cell index: Cell [1] is cells[0]
      const zeroBasedIdx = Math.max(0, cellTarget - 1);
      target = cells[zeroBasedIdx];
    }
    if (!target) {
      target = cells[cells.length - 1];
    }
    if (!target) return;
    setSelectedCellId(target.id);
    setHighlightedCellId(target.id);
    const el = cellRefs.current[target.id];
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    setTimeout(() => setHighlightedCellId(null), 2200);
  };

  const handleAskCellAiTutor = async (cell: JupyterCell) => {
    setAiTutorCellId(cell.id);
    setAiTutorLoading(true);
    setAiTutorFeedback(null);

    const contextPrompt = `Jupyter Notebook Lab: ${activeLesson.title}\nLab Overview: ${labConfig.overview}\n${
      cell.output?.error ? `\nPython Traceback Error:\n${cell.output.error}` : ""
    }`;

    try {
      const res = await askAiTutor(cell.source, contextPrompt);
      if (res.success) {
        setAiTutorFeedback(res.feedback || "Review your Pandas syntax and variable names.");
      } else {
        setAiTutorFeedback("Could not reach AI Tutor right now. Check the traceback line number above.");
      }
    } catch {
      setAiTutorFeedback("Error connecting to AI Tutor.");
    } finally {
      setAiTutorLoading(false);
    }
  };

  const handlePrimaryAction = async () => {
    const assignmentId = activeLesson.assignments?.[0]?.id;

    // If this lesson has an assignment, submit the notebook work + mark complete
    if (assignmentId) {
      if (hasSubmitted && !isRevisionRequested) {
        toast("This lab is already submitted and under mentor review.", {
          icon: "ℹ️",
        });
        return;
      }

      const latestResults = (await handleRunAllTests()) || testResults;
      const totalTests = labConfig.autograderTests.length;
      const passedTests = labConfig.autograderTests.filter(
        (t) => latestResults[t.id]?.passed
      ).length;

      const totalPoints = labConfig.autograderTests.reduce(
        (acc, t) => acc + (t.points || 0),
        0
      );
      const earnedPoints = labConfig.autograderTests.reduce(
        (acc, t) => acc + (latestResults[t.id]?.passed ? t.points || 0 : 0),
        0
      );

      // Construct full structured submission snapshot preserving code, outputs, HTML DataFrames, and Matplotlib/Seaborn figures
      const submissionPayload = {
        version: "techstorm-jupyter-v1",
        notebookFilename: labConfig.notebookFilename || "notebook.ipynb",
        attachedFileUrl: attachedFileUrl || null,
        submittedAt: new Date().toISOString(),
        isDraft: false,
        autograder: {
          earnedPoints,
          totalPoints,
          passedTests,
          totalTests,
        },
        cells: cells.map((cell, idx) => ({
          id: cell.id,
          type: cell.type,
          cellNum: idx + 1,
          source: cell.source,
          executionCount: cell.executionCount ?? (cell.type === "code" ? idx + 1 : null),
          output: cell.output
            ? {
                stdout: cell.output.stdout || null,
                stderr: cell.output.stderr || null,
                html: cell.output.html || null,
                images:
                  cell.output.images && cell.output.images.length > 0
                    ? cell.output.images
                    : null,
                resultText: cell.output.resultText || null,
                error: cell.output.error || null,
              }
            : null,
        })),
      };

      await onSubmitLab(
        assignmentId,
        JSON.stringify(submissionPayload),
        attachedFileUrl
      );

      try {
        localStorage.setItem(
          storageKey,
          JSON.stringify({
            updatedAt: Date.now(),
            cells,
          })
        );
      } catch {}

      setHasUnsavedCloudChanges(false);
      setLastSavedAt("Submitted to Mentor");
      setLocalSubmitted(true);
    }

    if (!activeLesson.userProgress?.[0]?.isCompleted) {
      await onMarkComplete();
    } else if (!assignmentId) {
      await onMarkComplete();
    }
  };

  const passedTestsCount = labConfig.autograderTests.filter(
    (t) => testResults[t.id]?.passed
  ).length;
  const totalTestsCount = labConfig.autograderTests.length;
  const totalLabPoints = labConfig.autograderTests.reduce(
    (acc, t) => acc + (t.points || 0),
    0
  );
  const earnedLabPoints = labConfig.autograderTests.reduce(
    (acc, t) => acc + (testResults[t.id]?.passed ? t.points || 0 : 0),
    0
  );

  const selectedCell = cells.find((c) => c.id === selectedCellId) || cells[0];

  const getEmbedUrl = (url: string) => {
    if (!url) return null;
    let videoId = "";
    if (url.includes("v=")) videoId = url.split("v=")[1].split("&")[0];
    else if (url.includes("youtu.be/")) videoId = url.split("youtu.be/")[1].split("?")[0];
    else if (url.includes("embed/")) videoId = url.split("embed/")[1].split("?")[0];
    return videoId ? `https://www.youtube.com/embed/${videoId}` : null;
  };

  const embedUrl = getEmbedUrl(activeLesson.videoUrl);

  const isRevisionRequested = Boolean(
    !localSubmitted &&
      existingSubmission &&
      !isCloudDraft &&
      existingSubmission.status !== "PENDING" &&
      !existingSubmission.feedback?.includes("Approved & Passed") &&
      (existingSubmission.grade?.toLowerCase().includes("needs revision") ||
        existingSubmission.feedback?.includes("Changes Requested (Needs Revision)") ||
        (existingSubmission as any).status === "REVISION_REQUESTED")
  );

  const isGradedApproved = Boolean(
    existingSubmission &&
      !isCloudDraft &&
      existingSubmission.status === "GRADED" &&
      !isRevisionRequested
  );

  const isPendingReview = Boolean(
    (!isCloudDraft && existingSubmission && existingSubmission.status === "PENDING") ||
      (localSubmitted && !isGradedApproved)
  );

  const hasQuiz = Boolean(activeLesson.quizzes?.[0]?.questions?.length);
  const isCompleted = Boolean(activeLesson.userProgress?.[0]?.isCompleted);

  // Previous / Next lesson navigation
  const currentLessonIdx = allLessons.findIndex((l) => l.id === activeLesson.id);
  const prevLesson = currentLessonIdx > 0 ? allLessons[currentLessonIdx - 1] : null;
  const nextLesson =
    currentLessonIdx >= 0 && currentLessonIdx < allLessons.length - 1
      ? allLessons[currentLessonIdx + 1]
      : null;

  // Find current module title
  const currentModule = course.modules?.find((m: any) =>
    m.lessons?.some((l: any) => l.id === activeLesson.id)
  );

  // Track code cell index for In [1], In [2], etc.
  let codeCellCounter = 0;

  return (
    <div className="bg-slate-50 text-slate-900 font-sans antialiased overflow-hidden h-screen flex flex-col select-none">
      {/* Custom Scoped Styles for Pandas DataFrame HTML Output */}
      <style jsx global>{`
        .ts-dataframe-container table {
          width: 100%;
          border-collapse: collapse;
          font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
          font-size: 12px;
          text-align: left;
          border: 1px solid #e2e8f0;
          border-radius: 6px;
          overflow: hidden;
        }
        .ts-dataframe-container thead th {
          background-color: #f1f5f9;
          color: #334155;
          font-weight: 600;
          padding: 6px 12px;
          border-bottom: 1px solid #cbd5e1;
          border-right: 1px solid #e2e8f0;
        }
        .ts-dataframe-container tbody td,
        .ts-dataframe-container tbody th {
          padding: 6px 12px;
          border-bottom: 1px solid #f1f5f9;
          border-right: 1px solid #f1f5f9;
          color: #1e293b;
        }
        .ts-dataframe-container tbody tr:hover {
          background-color: #f8fafc;
        }
        .ts-dataframe-container .ts-df-footer {
          padding: 6px 12px;
          background-color: #f8fafc;
          border-top: 1px solid #e2e8f0;
          font-size: 11px;
          color: #64748b;
        }
      `}</style>

      {/* TOP NAVIGATION BAR (Responsive 3-Zone Flex Layout) */}
      <header
        data-tour="header-navbar"
        className="h-14 bg-white border-b border-slate-200 px-3 sm:px-4 lg:px-5 flex items-center justify-between gap-2 lg:gap-4 shrink-0 z-30"
      >
        {/* Left Zone: Back Link & Course/Lesson Title */}
        <div className="flex items-center gap-2.5 min-w-0 shrink max-w-[200px] sm:max-w-[260px] md:max-w-[320px] 2xl:max-w-[420px]">
          <Link
            href="/mentee/my-courses"
            className="w-8 h-8 rounded-lg border border-slate-200 text-slate-500 hover:text-slate-900 hover:bg-slate-50 transition-colors flex items-center justify-center shrink-0"
            title="Back to My Courses"
          >
            <i className="fas fa-arrow-left text-xs"></i>
          </Link>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-[10px] sm:text-[11px] text-slate-500 font-medium truncate">
              <span className="truncate">{course.title}</span>
              {currentModule && (
                <>
                  <span className="text-slate-300">/</span>
                  <span className="text-sky-700 font-semibold truncate">
                    {currentModule.title}
                  </span>
                </>
              )}
            </div>
            <h1 className="text-xs sm:text-sm font-bold text-slate-900 truncate leading-tight">
              {activeLesson.title}
            </h1>
          </div>
        </div>

        {/* Center Zone: Workspace View Switcher (Pinned Center, Guaranteed Zero Overlap) */}
        <div className="hidden lg:flex items-center justify-center shrink-0 mx-1">
          <div
            data-tour="workspace-switcher"
            className="inline-flex items-center bg-slate-100 p-0.5 sm:p-1 rounded-xl border border-slate-200/80 text-xs font-semibold shrink-0"
          >
            <button
              onClick={() => setLayoutMode("lesson")}
              className={`px-2.5 sm:px-3 py-1 rounded-lg transition-all flex items-center gap-1.5 shrink-0 ${
                layoutMode === "lesson"
                  ? "bg-white text-sky-700 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
              title="Focus on Lesson Guide / Video"
            >
              <i className="fas fa-book-open text-[11px]"></i>
              <span>Lesson</span>
            </button>
            <button
              onClick={() => setLayoutMode("split")}
              className={`px-2.5 sm:px-3 py-1 rounded-lg transition-all flex items-center gap-1.5 shrink-0 ${
                layoutMode === "split"
                  ? "bg-white text-sky-700 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
              title="Split Workbench (Lesson + Jupyter Notebook)"
            >
              <i className="fas fa-columns text-[11px]"></i>
              <span>Split View</span>
            </button>
            <button
              onClick={() => setLayoutMode("notebook")}
              className={`px-2.5 sm:px-3 py-1 rounded-lg transition-all flex items-center gap-1.5 shrink-0 ${
                layoutMode === "notebook"
                  ? "bg-white text-sky-700 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
              title="Full-Screen Jupyter Notebook"
            >
              <i className="fas fa-terminal text-[11px]"></i>
              <span>Notebook</span>
            </button>
          </div>
        </div>

        {/* Right Zone: Primary Actions, Progress, Tour & Syllabus */}
        <div
          data-tour="header-actions"
          className="flex items-center justify-end gap-1.5 sm:gap-2 shrink-0 min-w-0"
        >
          {/* Primary Lesson Action (Completed / Submit Lab / Save Progress / Mark Complete) */}
          {assignment ? (
            isSubmittingLab || isCompleting ? (
              <button
                disabled
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-sky-600 text-white opacity-70 flex items-center gap-1.5 shadow-2xs shrink-0"
              >
                <i className="fas fa-spinner fa-spin text-[11px]"></i>
                <span>Saving...</span>
              </button>
            ) : isRevisionRequested ? (
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  onClick={handleSaveProgress}
                  disabled={isSavingProgress || isSubmittingLab}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 flex items-center gap-1.5 shadow-2xs transition-colors disabled:opacity-60 shrink-0"
                  title="Save progress to your account across devices (Ctrl+S)"
                >
                  {isSavingProgress ? (
                    <i className="fas fa-spinner fa-spin text-sky-600 text-[11px]"></i>
                  ) : (
                    <i className="fas fa-cloud text-sky-600 text-[11px]"></i>
                  )}
                  <span className="hidden xl:inline">Save Progress</span>
                </button>
                <button
                  onClick={handlePrimaryAction}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white flex items-center gap-1.5 shadow-2xs transition-colors shrink-0"
                  title="Your mentor requested revisions. Click to resubmit your revised notebook."
                >
                  <i className="fas fa-undo-alt text-[11px]"></i>
                  <span className="hidden sm:inline">Resubmit Revision</span>
                  <span className="sm:hidden">Resubmit</span>
                </button>
              </div>
            ) : isGradedApproved ? (
              <div
                className="px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-300 flex items-center gap-1.5 shadow-2xs select-none shrink-0"
                title={`Mentor Graded: ${existingSubmission.grade || "Approved"}${existingSubmission.feedback ? ` • "${existingSubmission.feedback}"` : ""}`}
              >
                <i className="fas fa-check-circle text-emerald-600 text-[11px] shrink-0"></i>
                <span className="hidden sm:inline">Completed</span>
                <span className="sm:hidden">Done</span>
                {existingSubmission.grade && (
                  <span
                    className="ml-0.5 px-1.5 py-0.5 rounded bg-emerald-100/90 text-emerald-800 font-mono text-[10px] max-w-[110px] md:max-w-[140px] truncate"
                    title={existingSubmission.grade}
                  >
                    {existingSubmission.grade}
                  </span>
                )}
              </div>
            ) : hasSubmitted ? (
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  onClick={handleSaveProgress}
                  disabled={isSavingProgress || isSubmittingLab}
                  className="px-2 py-1.5 rounded-lg text-xs font-semibold bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 flex items-center gap-1.5 shadow-2xs transition-colors disabled:opacity-60 shrink-0"
                  title="Save notebook updates to your cloud account (Ctrl+S)"
                >
                  {isSavingProgress ? (
                    <i className="fas fa-spinner fa-spin text-sky-600 text-[11px]"></i>
                  ) : (
                    <i className="fas fa-cloud text-sky-600 text-[11px]"></i>
                  )}
                  <span className="hidden xl:inline">Save Updates</span>
                </button>
                <div
                  className="px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 flex items-center gap-1.5 shadow-2xs select-none shrink-0"
                  title="Your lab is submitted and queued for mentor review."
                >
                  <i className="fas fa-check text-emerald-600 text-[11px]"></i>
                  <span>Submitted</span>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  onClick={handleSaveProgress}
                  disabled={isSavingProgress || isSubmittingLab}
                  className={`px-2 sm:px-2.5 py-1.5 rounded-lg text-xs font-semibold border flex items-center gap-1.5 shadow-2xs transition-colors disabled:opacity-60 shrink-0 ${
                    hasUnsavedCloudChanges
                      ? "bg-amber-50 border-amber-300 hover:bg-amber-100 text-amber-900"
                      : "bg-white border-slate-200 hover:bg-slate-50 text-slate-700"
                  }`}
                  title={
                    hasUnsavedCloudChanges
                      ? "You have unsaved local changes — Click or press Ctrl+S to sync to cloud"
                      : "Save progress to your cloud account (Ctrl+S)"
                  }
                >
                  {isSavingProgress ? (
                    <i className="fas fa-spinner fa-spin text-sky-600 text-[11px]"></i>
                  ) : (
                    <i
                      className={`fas ${
                        hasUnsavedCloudChanges
                          ? "fa-cloud-upload-alt text-amber-600"
                          : "fa-cloud text-sky-600"
                      } text-[11px]`}
                    ></i>
                  )}
                  <span className="hidden xl:inline">
                    {hasUnsavedCloudChanges ? "Sync Cloud" : "Saved"}
                  </span>
                </button>
                <button
                  onClick={handlePrimaryAction}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-sky-600 hover:bg-sky-700 text-white flex items-center gap-1.5 shadow-2xs transition-colors shrink-0"
                >
                  <i className="fas fa-cloud-upload-alt text-[11px]"></i>
                  <span>Submit Lab</span>
                </button>
              </div>
            )
          ) : (
            <button
              onClick={handlePrimaryAction}
              disabled={isCompleting}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold shadow-2xs transition-colors flex items-center gap-1.5 shrink-0 ${
                isCompleted
                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100"
                  : "bg-sky-600 hover:bg-sky-700 text-white"
              } disabled:opacity-60`}
            >
              {isCompleting ? (
                <>
                  <i className="fas fa-spinner fa-spin text-[11px]"></i>
                  <span>Saving...</span>
                </>
              ) : isCompleted ? (
                <>
                  <i className="fas fa-check-circle text-[11px]"></i>
                  <span>Completed</span>
                </>
              ) : (
                <>
                  <i className="fas fa-check text-[11px]"></i>
                  <span>Mark Complete</span>
                </>
              )}
            </button>
          )}

          {/* Course Progress - 2xl full bar */}
          <div className="hidden 2xl:flex items-center gap-2 bg-slate-50 px-2.5 py-1.5 rounded-lg border border-slate-200/80 shrink-0">
            <span className="text-[11px] font-medium text-slate-500">Progress</span>
            <div className="w-16 h-1.5 bg-slate-200 rounded-full overflow-hidden">
              <div
                className="bg-sky-600 h-full rounded-full transition-all duration-500"
                style={{ width: `${course.progress || 0}%` }}
              ></div>
            </div>
            <span className="text-xs font-mono font-bold text-sky-700">
              {course.progress || 0}%
            </span>
          </div>

          {/* Course Progress - xl compact pill */}
          <div
            className="hidden xl:flex 2xl:hidden items-center gap-1.5 bg-slate-50 px-2 py-1.5 rounded-lg border border-slate-200/80 text-xs font-mono font-bold text-sky-700 shrink-0"
            title={`Course Progress: ${course.progress || 0}%`}
          >
            <div className="w-8 h-1.5 bg-slate-200 rounded-full overflow-hidden">
              <div
                className="bg-sky-600 h-full rounded-full"
                style={{ width: `${course.progress || 0}%` }}
              ></div>
            </div>
            <span>{course.progress || 0}%</span>
          </div>

          {/* Interactive Walkthrough Tour Button */}
          <button
            type="button"
            onClick={() => setIsTourOpen(true)}
            className="px-2 sm:px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-sky-50 hover:border-sky-200 text-slate-600 hover:text-sky-700 transition-colors flex items-center gap-1.5 text-xs font-semibold shrink-0"
            title="Launch Interactive Workbench Walkthrough"
          >
            <i className="fas fa-compass text-sky-600 text-xs"></i>
            <span className="hidden xl:inline">Tour</span>
          </button>

          {/* Syllabus Drawer Button */}
          <button
            onClick={() => setSidebarOpen(!sidebarOpen)}
            className={`px-2.5 sm:px-3 py-1.5 rounded-lg border transition-colors flex items-center gap-1.5 text-xs font-semibold shrink-0 ${
              sidebarOpen
                ? "bg-sky-50 border-sky-200 text-sky-700"
                : "border-slate-200 text-slate-700 hover:text-slate-900 hover:bg-slate-50"
            }`}
            title="Toggle Course Syllabus"
          >
            <i className="fas fa-list-ul text-xs"></i>
            <span className="hidden sm:inline">Syllabus</span>
          </button>
        </div>
      </header>

      {/* MAIN WORKBENCH (SPLIT-SCREEN) */}
      <main className="flex-1 flex overflow-hidden relative">
        {/* LEFT PANE: PEDAGOGICAL GUIDE */}
        {layoutMode !== "notebook" && (
          <section
            data-tour="left-guide-pane"
            className={`${
              layoutMode === "lesson" ? "w-full" : "w-full lg:w-[42%]"
            } h-full bg-white border-r border-slate-200 flex flex-col shrink-0 select-text transition-all`}
          >
            {/* Sub-Navigation Tabs */}
            <div
              data-tour="left-pane-tabs"
              className="h-11 px-6 border-b border-slate-200 flex items-center gap-6 bg-slate-50/60 shrink-0 overflow-x-auto no-scrollbar"
            >
              <button
                onClick={() => setLeftTab("instructions")}
                className={`h-full border-b-2 text-xs font-bold flex items-center gap-1.5 shrink-0 transition-colors ${
                  leftTab === "instructions"
                    ? "border-sky-600 text-sky-700"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                <i className="fas fa-book-open text-xs"></i>
                Instructions & Theory
              </button>
              <button
                onClick={() => setLeftTab("video")}
                className={`h-full border-b-2 text-xs font-bold flex items-center gap-1.5 shrink-0 transition-colors ${
                  leftTab === "video"
                    ? "border-sky-600 text-sky-700"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                <i className="fas fa-play-circle text-xs"></i>
                Video Recap
                {labConfig.videoRecap?.durationLabel && (
                  <span className="px-1.5 py-0.5 text-[10px] rounded bg-slate-200/80 text-slate-600 font-mono">
                    {labConfig.videoRecap.durationLabel}
                  </span>
                )}
              </button>
              {hasQuiz && (
                <button
                  onClick={() => setLeftTab("quiz")}
                  className={`h-full border-b-2 text-xs font-bold flex items-center gap-1.5 shrink-0 transition-colors ${
                    leftTab === "quiz"
                      ? "border-sky-600 text-sky-700"
                      : "border-transparent text-slate-500 hover:text-slate-800"
                  }`}
                >
                  <i className="fas fa-question-circle text-xs"></i>
                  Knowledge Quiz
                </button>
              )}
              <button
                onClick={() => setLeftTab("rubric")}
                className={`h-full border-b-2 text-xs font-bold flex items-center gap-1.5 shrink-0 transition-colors ${
                  leftTab === "rubric"
                    ? "border-sky-600 text-sky-700"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                <i className="fas fa-clipboard-check text-xs"></i>
                Rubric
                {existingSubmission && (
                  <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                )}
              </button>
            </div>

            {/* Left Scrollable Body */}
            <div
              data-tour="left-guide-body"
              className={`flex-1 overflow-y-auto p-6 space-y-6 ${
                layoutMode === "lesson" ? "max-w-4xl mx-auto w-full" : ""
              }`}
            >
              {leftTab === "instructions" && (
                <>
                  {/* Concept Header */}
                  <div>
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-sky-50 text-sky-700 text-xs font-semibold mb-3 border border-sky-200/60">
                      <i className="fas fa-flask text-xs"></i>
                      <span>
                        {labConfig.taskBadge} •{" "}
                        {activeLesson.duration
                          ? `${Math.max(1, Math.floor(activeLesson.duration / 60))} min`
                          : `${labConfig.estimatedMinutes} min lab`}{" "}
                        • {labConfig.difficulty}
                      </span>
                    </div>
                    <h2 className="text-xl font-bold text-slate-900 tracking-tight leading-snug">
                      {activeLesson.title}
                    </h2>
                    {activeLesson.description &&
                      activeLesson.description !== labConfig.overview && (
                        <p className="mt-1 text-xs font-medium text-slate-500">
                          {activeLesson.description}
                        </p>
                      )}

                    {/* Lesson Reading Markdown or Overview */}
                    {activeLesson.type === "READING" &&
                    activeLesson.textContent &&
                    !isCustomJupyterLesson ? (
                      <div className="mt-4 max-w-none text-slate-700 leading-relaxed bg-slate-50/60 p-5 rounded-xl border border-slate-200/80">
                        <RichMarkdownContent content={activeLesson.textContent} />
                      </div>
                    ) : (
                      <div className="mt-2.5 text-sm text-slate-600 leading-relaxed">
                        <RichMarkdownContent
                          content={
                            labConfig.overview ||
                            activeLesson.assignments?.[0]?.description ||
                            activeLesson.description ||
                            ""
                          }
                        />
                      </div>
                    )}
                  </div>

                  {/* Pro Tip Callout */}
                  {labConfig.proTip && (
                    <div className="p-4 rounded-xl bg-sky-50/70 border-l-4 border-sky-600 space-y-1.5">
                      <div className="flex items-center gap-2 text-sky-900 font-semibold text-xs uppercase tracking-wider">
                        <i className="fas fa-lightbulb text-sky-600"></i>
                        <span>{labConfig.proTip.title}</span>
                      </div>
                      <p className="text-xs text-slate-700 leading-relaxed">
                        {labConfig.proTip.content}
                      </p>
                    </div>
                  )}

                  {/* Deliverables Checklist */}
                  {labConfig.deliverables.length > 0 && (
                    <div data-tour="deliverables-section" className="space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                          Your Lab Deliverables
                        </h3>
                        {totalTestsCount > 0 && (
                          <span className="text-[11px] font-mono text-slate-500">
                            {passedTestsCount}/{totalTestsCount} Verified
                          </span>
                        )}
                      </div>

                      {labConfig.deliverables.map((deliv, index) => {
                        const isPassed = deliv.linkedTestId
                          ? Boolean(testResults[deliv.linkedTestId]?.passed)
                          : false;

                        return (
                          <div
                            key={deliv.id}
                            onClick={() => handleJumpToCell(index + 1)}
                            className={`p-3.5 rounded-xl border transition-all cursor-pointer flex items-start gap-3 ${
                              isPassed
                                ? "border-emerald-200 bg-emerald-50/30 hover:border-emerald-300"
                                : "border-slate-200 bg-slate-50/50 hover:border-sky-300"
                            }`}
                          >
                            <div
                              className={`w-5 h-5 rounded-full font-bold text-xs flex items-center justify-center shrink-0 mt-0.5 ${
                                isPassed
                                  ? "bg-emerald-600 text-white"
                                  : "bg-sky-600 text-white"
                              }`}
                            >
                              {deliv.stepNumber || index + 1}
                            </div>
                            <div className="space-y-1 flex-1 min-w-0">
                              <div className="flex items-center justify-between gap-2">
                                <h4 className="text-sm font-semibold text-slate-900">
                                  {deliv.title}
                                </h4>
                                <span
                                  className={`text-[11px] font-mono font-semibold flex items-center gap-1 shrink-0 ${
                                    isPassed ? "text-emerald-600" : "text-slate-400"
                                  }`}
                                >
                                  <i
                                    className={`fas ${
                                      isPassed ? "fa-check-circle" : "fa-circle"
                                    } text-xs`}
                                  ></i>
                                </span>
                              </div>
                              <p className="text-xs text-slate-600 leading-relaxed">
                                {deliv.description}
                              </p>
                              {deliv.targetBadge && (
                                <div className="pt-1 flex items-center gap-2">
                                  <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200/80 text-[11px] font-mono">
                                    {deliv.targetBadge}
                                  </span>
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Expected Schema Accordion */}
                  {labConfig.schemaPreview?.length > 0 && (
                    <details
                      className="group rounded-xl border border-slate-200 bg-white overflow-hidden"
                      open
                    >
                      <summary className="px-4 py-3 text-xs font-semibold text-slate-700 bg-slate-50 cursor-pointer flex items-center justify-between hover:bg-slate-100 transition-colors list-none">
                        <span className="flex items-center gap-2">
                          <i className="fas fa-table text-slate-500"></i>
                          Expected Output Schema Preview
                        </span>
                        <i className="fas fa-chevron-down text-slate-400 text-xs transition-transform group-open:rotate-180"></i>
                      </summary>
                      <div className="p-3 border-t border-slate-200 overflow-x-auto">
                        <table className="w-full text-left border-collapse font-mono text-[11px]">
                          <thead>
                            <tr className="border-b border-slate-200 text-slate-500">
                              <th className="py-1.5 px-2">Column</th>
                              <th className="py-1.5 px-2">Expected Dtype</th>
                              <th className="py-1.5 px-2">Nulls Allowed</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 text-slate-700">
                            {labConfig.schemaPreview.map((row, idx) => (
                              <tr key={idx}>
                                <td className="py-1.5 px-2 font-semibold text-slate-900">
                                  {row.column}
                                </td>
                                <td className="py-1.5 px-2 text-sky-700">{row.dtype}</td>
                                <td
                                  className={`py-1.5 px-2 font-semibold ${
                                    (
                                      row.nullsAllowed ||
                                      (row as any).validation ||
                                      ""
                                    ).includes("Post-Clean")
                                      ? "text-emerald-600"
                                      : ""
                                  }`}
                                >
                                  {row.nullsAllowed ||
                                    (row as any).validation ||
                                    ""}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </details>
                  )}

                  {/* Pre-Mounted Workspace Filesystem Tree */}
                  {workspaceFiles.length > 0 && (
                    <div className="pt-2 border-t border-slate-100 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                          <i className="fas fa-folder-tree text-sky-600"></i>
                          Mounted Workspace Files ({workspaceFiles.length})
                        </span>
                        <span className="text-[10px] font-mono text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                          ● /workspace/
                        </span>
                      </div>

                      <div className="space-y-2">
                        {workspaceFiles.map((fileItem, fIdx) => {
                          const vPath = getFileVirtualPath(fileItem);
                          const snippet = getPythonLoadSnippet(fileItem);
                          return (
                            <div
                              key={fileItem.id || fIdx}
                              className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <div className="w-7 h-7 rounded-lg bg-sky-100 text-sky-700 flex items-center justify-center shrink-0">
                                    <i className="fas fa-file-code text-xs"></i>
                                  </div>
                                  <div className="truncate">
                                    <p className="text-xs font-semibold text-slate-800 truncate font-mono">
                                      ./{vPath}
                                    </p>
                                    <p className="text-[11px] text-slate-500">
                                      {fileItem.sizeLabel} •{" "}
                                      {fileItem.rowCountLabel}
                                    </p>
                                  </div>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      navigator.clipboard.writeText(snippet);
                                      toast.success(`Copied: ${snippet}`);
                                    }}
                                    className="px-2 py-1 rounded-md text-[11px] font-mono font-semibold text-slate-700 bg-white border border-slate-200 hover:border-sky-400 hover:text-sky-700 transition-colors"
                                    title="Copy Python load code"
                                  >
                                    <i className="fas fa-copy mr-1 text-[10px]"></i>
                                    Copy Path
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const blob = new Blob(
                                        [fileItem.csvContent],
                                        { type: "text/plain;charset=utf-8;" }
                                      );
                                      const url = URL.createObjectURL(blob);
                                      const a = document.createElement("a");
                                      a.href = url;
                                      a.download = fileItem.filename;
                                      a.click();
                                      URL.revokeObjectURL(url);
                                    }}
                                    className="px-2 py-1 rounded-md text-xs font-semibold text-sky-700 hover:bg-sky-100 transition-colors"
                                    title="Download file"
                                  >
                                    <i className="fas fa-download text-xs"></i>
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Additional Lesson Attachments */}
                  {activeLesson.attachments?.length > 0 && (
                    <div className="space-y-2 pt-2">
                      <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        Lesson Attachments & Resources
                      </h4>
                      {activeLesson.attachments.map((file: any) => (
                        <a
                          key={file.id}
                          href={file.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center justify-between p-2.5 rounded-xl border border-slate-200 hover:border-sky-300 bg-white text-xs transition-colors"
                        >
                          <span className="font-medium text-slate-700 truncate">
                            <i className="fas fa-paperclip text-slate-400 mr-2"></i>
                            {file.name}
                          </span>
                          <span className="text-sky-600 font-semibold">Download</span>
                        </a>
                      ))}
                    </div>
                  )}
                </>
              )}

              {leftTab === "video" && (
                <>
                  {/* Video Header */}
                  <div>
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-sky-50 text-sky-700 text-xs font-semibold mb-2.5 border border-sky-200/60">
                      <i className="fas fa-video text-xs"></i>
                      <span>Concept Walkthrough • Synchronized with Notebook</span>
                    </div>
                    <h2 className="text-lg font-bold text-slate-900 tracking-tight leading-snug">
                      Video Recap: {activeLesson.title}
                    </h2>
                    <p className="mt-1 text-xs text-slate-500">
                      Watch the lecture on the left and test the concepts live in your Jupyter Notebook on the right.
                    </p>
                  </div>

                  {/* Video Player Container */}
                  <div className="rounded-xl overflow-hidden bg-slate-950 border border-slate-800 shadow-md">
                    <div className="relative aspect-video bg-slate-900 flex items-center justify-center">
                      {activeLesson.videoUrl ? (
                        embedUrl ? (
                          <iframe
                            src={embedUrl}
                            className="w-full h-full"
                            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                            allowFullScreen
                            title={activeLesson.title}
                          />
                        ) : (
                          <video
                            src={activeLesson.videoUrl}
                            controls
                            className="w-full h-full"
                          />
                        )
                      ) : (
                        <div className="text-center p-6">
                          <div className="w-14 h-14 rounded-full bg-sky-600/90 text-white flex items-center justify-center mx-auto mb-3 shadow-lg">
                            <i className="fas fa-play text-lg ml-0.5"></i>
                          </div>
                          <p className="text-xs font-semibold text-white">
                            Interactive Code Walkthrough
                          </p>
                          <p className="text-[11px] text-slate-400 mt-1 max-w-xs mx-auto">
                            Use the synchronized code timestamps below to jump directly to each step in the notebook.
                          </p>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Synchronized Code Timestamps */}
                  {(labConfig.videoRecap?.timestamps || []).length > 0 && (
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                          <i className="fas fa-link text-sky-600"></i>
                          Synchronized Code Timestamps
                        </h3>
                        <span className="text-[11px] text-slate-400">
                          Click to focus notebook cell
                        </span>
                      </div>

                      <div className="space-y-2">
                        {(labConfig.videoRecap?.timestamps || []).map((ts) => (
                          <div
                            key={ts.id}
                            onClick={() => handleJumpToCell(ts.targetCellIndex)}
                            className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-sky-50/40 hover:border-sky-300 transition-all flex items-center justify-between gap-3 group cursor-pointer"
                          >
                            <div className="flex items-start gap-3 min-w-0">
                              <span className="px-2 py-1 rounded bg-slate-200/80 group-hover:bg-sky-600 group-hover:text-white text-slate-700 font-mono text-[11px] font-bold transition-colors shrink-0">
                                {ts.time}
                              </span>
                              <div className="truncate">
                                <p className="text-xs font-semibold text-slate-900 truncate">
                                  {ts.title}
                                </p>
                                {ts.description && (
                                  <p className="text-[11px] text-slate-500 truncate">
                                    {ts.description}
                                  </p>
                                )}
                              </div>
                            </div>
                            <button className="px-2.5 py-1 rounded-md bg-white border border-slate-200 group-hover:border-sky-300 text-[11px] font-semibold text-sky-700 flex items-center gap-1 shrink-0 shadow-sm">
                              <span>{ts.cellLabel || "Jump to Cell"}</span>
                              <i className="fas fa-arrow-right text-[10px]"></i>
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Interactive Video Transcript */}
                  {(labConfig.videoRecap?.transcript || []).length > 0 && (
                    <div className="space-y-3 pt-2 border-t border-slate-100">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                          Interactive Transcript
                        </h3>
                        <div className="relative w-48">
                          <i className="fas fa-search text-slate-400 text-xs absolute left-2.5 top-2"></i>
                          <input
                            type="text"
                            value={transcriptSearch}
                            onChange={(e) => setTranscriptSearch(e.target.value)}
                            placeholder="Search transcript..."
                            className="w-full pl-7 pr-2.5 py-1 text-xs rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:border-sky-500 focus:outline-none"
                          />
                        </div>
                      </div>

                      <div className="rounded-xl border border-slate-200 bg-slate-50/40 p-3 max-h-56 overflow-y-auto space-y-3 text-xs leading-relaxed">
                        {labConfig.videoRecap!.transcript
                          .filter((item) =>
                            item.text
                              .toLowerCase()
                              .includes(transcriptSearch.toLowerCase())
                          )
                          .map((item, idx) => (
                            <div
                              key={idx}
                              className="flex gap-3 p-2 rounded-lg hover:bg-white transition-colors"
                            >
                              <span className="font-mono text-[11px] text-slate-400 shrink-0 pt-0.5">
                                {item.time}
                              </span>
                              <p className="text-slate-600">{item.text}</p>
                            </div>
                          ))}
                      </div>
                    </div>
                  )}
                </>
              )}

              {leftTab === "quiz" && hasQuiz && (
                <div className="space-y-4">
                  <div>
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-sky-50 text-sky-700 text-xs font-semibold mb-2 border border-sky-200/60">
                      <i className="fas fa-check-double text-xs"></i>
                      <span>Knowledge Check</span>
                    </div>
                    <h2 className="text-lg font-bold text-slate-900">
                      {activeLesson.quizzes[0].title || activeLesson.title}
                    </h2>
                    <p className="text-xs text-slate-500 mt-1">
                      You can use the interactive Python notebook on the right to test expressions before selecting your answer.
                    </p>
                  </div>
                  <LessonQuiz quiz={activeLesson.quizzes[0]} onContinue={onMarkComplete} />
                </div>
              )}

              {leftTab === "rubric" && (
                <div className="space-y-6">
                  <div>
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-sky-50 text-sky-700 text-xs font-semibold mb-2.5 border border-sky-200/60">
                      <i className="fas fa-award text-xs"></i>
                      <span>Automated & Mentor Evaluation Rubric</span>
                    </div>
                    <h2 className="text-lg font-bold text-slate-900">
                      Grading Criteria & Submission
                    </h2>
                    <p className="text-xs text-slate-500 mt-1">
                      Your notebook is evaluated against the automated Python assertions below and submitted to your course mentor.
                    </p>
                  </div>

                  {/* Submission / Mentor Grade Banner if genuinely submitted or graded */}
                  {existingSubmission && !isCloudDraft && (
                    <div
                      className={`rounded-xl border transition-all overflow-hidden ${
                        isRevisionRequested
                          ? "bg-amber-50/90 border-amber-300 shadow-2xs"
                          : isGradedApproved
                          ? "bg-emerald-50/70 border-emerald-200 shadow-2xs"
                          : "bg-sky-50/70 border-sky-200 shadow-2xs"
                      }`}
                    >
                      <div className="p-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex flex-wrap items-center gap-2.5">
                            <span
                              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold ${
                                isRevisionRequested
                                  ? "bg-amber-100 text-amber-900 border border-amber-300"
                                  : isGradedApproved
                                  ? "bg-emerald-100 text-emerald-800 border border-emerald-300/80"
                                  : "bg-sky-100 text-sky-800 border border-sky-300/80"
                              }`}
                            >
                              <i
                                className={`fas ${
                                  isRevisionRequested
                                    ? "fa-undo text-amber-600"
                                    : isGradedApproved
                                    ? "fa-check-circle text-emerald-600"
                                    : "fa-hourglass-half text-sky-600"
                                } text-xs`}
                              ></i>
                              <span>
                                {isRevisionRequested
                                  ? "Revision Requested by Mentor"
                                  : isGradedApproved
                                  ? "Graded & Approved"
                                  : "Submission In Review"}
                              </span>
                            </span>

                            {existingSubmission.submittedAt && (
                              <span className="text-[11px] text-slate-500 inline-flex items-center gap-1 font-medium">
                                <i className="far fa-calendar-alt text-slate-400"></i>
                                {new Date(existingSubmission.submittedAt).toLocaleDateString(undefined, {
                                  month: "short",
                                  day: "numeric",
                                  year: "numeric",
                                })}
                              </span>
                            )}
                          </div>

                          {/* Grade Pill (if graded) */}
                          {existingSubmission.grade && (
                            <div
                              className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-white shadow-2xs font-mono text-xs font-bold shrink-0 ${
                                isRevisionRequested ? "bg-amber-700" : "bg-emerald-700"
                              }`}
                            >
                              <i className={`fas ${isRevisionRequested ? "fa-exclamation-circle text-amber-200" : "fa-award text-amber-300"} text-xs`}></i>
                              <span>Grade: {existingSubmission.grade}</span>
                            </div>
                          )}
                        </div>

                        {/* Status Note */}
                        {isRevisionRequested ? (
                          <div className="mt-2.5 p-2.5 rounded-lg bg-amber-100/70 border border-amber-200/80 text-xs text-amber-950 space-y-1">
                            <p className="font-semibold flex items-center gap-1.5 text-amber-900">
                              <i className="fas fa-info-circle text-amber-700"></i>
                              Action Required:
                            </p>
                            <p className="leading-relaxed">
                              Your mentor reviewed your work and requested revisions. Please read the evaluation feedback below, modify your notebook code or figures, and click <strong>&quot;Resubmit Revision&quot;</strong> in the toolbar above.
                            </p>
                          </div>
                        ) : isPendingReview ? (
                          <div className="mt-2.5 p-2.5 rounded-lg bg-sky-100/70 border border-sky-200/80 text-xs text-sky-950 space-y-1">
                            <p className="font-semibold flex items-center gap-1.5 text-sky-900">
                              <i className="fas fa-clock text-sky-700"></i>
                              {existingSubmission?.feedback
                                ? "Revision Submitted — Under Review"
                                : "Lab Submitted — Under Review"}
                            </p>
                            <p className="leading-relaxed text-sky-900/80">
                              {existingSubmission?.feedback
                                ? "Your revised notebook and outputs have been submitted and are queued for mentor re-evaluation. Submissions are locked while under review."
                                : "Your notebook submission has been received and is queued for mentor evaluation. Submissions are locked while under review."}
                            </p>
                          </div>
                        ) : null}

                        {/* Optional Attached File Link */}
                        {existingSubmission.fileUrl && (
                          <div className="mt-3 flex items-center gap-2 text-xs">
                            <span className="font-semibold text-slate-600">Attached File:</span>
                            <a
                              href={existingSubmission.fileUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-mono font-medium transition-colors bg-white text-slate-700 border border-slate-200 hover:bg-slate-100/50"
                            >
                              <i className="fas fa-paperclip text-[10px]"></i>
                              <span>View Submission Attachment</span>
                              <i className="fas fa-external-link-alt text-[9px] opacity-70"></i>
                            </a>
                          </div>
                        )}
                      </div>

                      {/* Mentor Feedback & Qualitative Breakdown */}
                      {existingSubmission.feedback && (
                        <div className="border-t border-slate-200/80 bg-white/70 p-4 rounded-b-xl space-y-2">
                          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                            <i className="fas fa-comment-dots text-brand-teal"></i>
                            <span>Mentor Feedback & Notes</span>
                          </div>
                          <div className="p-3.5 bg-white rounded-lg border border-slate-200/80 shadow-2xs text-xs text-slate-700">
                            <RichMarkdownContent content={existingSubmission.feedback} />
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Cloud Progress Saved Banner (when student has saved drafts but not submitted) */}
                  {existingSubmission && isCloudDraft && (
                    <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-4 shadow-2xs space-y-2">
                      <div className="flex items-center justify-between gap-3 flex-wrap">
                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-sky-100 text-sky-800 border border-sky-300/80">
                          <i className="fas fa-cloud text-sky-600 text-xs"></i>
                          <span>Draft In Progress (Unsubmitted)</span>
                        </span>
                        {existingSubmission.submittedAt && (
                          <span className="text-[11px] text-slate-500 font-medium inline-flex items-center gap-1">
                            <i className="fas fa-history text-slate-400 text-[10px]"></i>
                            Last synced {new Date(existingSubmission.submittedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-sky-900/80 leading-relaxed">
                        Your notebook cells and outputs are backed up to your account across devices. This lab is currently an in-progress draft and has <strong>not</strong> been submitted for mentor grading yet. When you are finished, click <strong>&ldquo;Submit Lab&rdquo;</strong> in the top header.
                      </p>
                    </div>
                  )}

                  <div className="space-y-3">
                    {labConfig.rubric.map((item, idx) => {
                      const correspondingTest = labConfig.autograderTests[idx];
                      const passed = correspondingTest
                        ? testResults[correspondingTest.id]?.passed
                        : false;

                      return (
                        <div
                          key={item.id}
                          className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-1.5"
                        >
                          <div className="flex items-center justify-between">
                            <h4 className="text-sm font-semibold text-slate-900">
                              {item.criterion}
                            </h4>
                            <span
                              className={`px-2 py-0.5 rounded text-xs font-mono font-bold ${
                                passed
                                  ? "bg-emerald-100 text-emerald-800"
                                  : "bg-slate-200 text-slate-700"
                              }`}
                            >
                              {passed ? `${item.points}/${item.points}` : `0/${item.points}`} pts
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 leading-relaxed">
                            {item.description}
                          </p>
                        </div>
                      );
                    })}
                  </div>

                  {/* Optional Supplementary File Upload for Assignments */}
                  {activeLesson.assignments?.[0] && (
                    <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-2">
                      <p className="text-xs font-bold text-slate-700">
                        Supplementary File Attachment (Optional)
                      </p>
                      {hasSubmitted && !isRevisionRequested ? (
                        <p className="text-[11px] text-slate-500 italic">
                          File upload is locked while your submission is under review or completed.
                        </p>
                      ) : (
                        <>
                          <p className="text-[11px] text-slate-500">
                            Your Jupyter Notebook cells and outputs are automatically included when you click &ldquo;Submit Lab&rdquo;. You can also attach an external report or file below:
                          </p>
                          <FileUploader
                            label="Attach File"
                            bucket="submissions"
                            onUploadComplete={(url) => setAttachedFileUrl(url)}
                          />
                          {attachedFileUrl && (
                            <p className="text-xs text-emerald-600 font-semibold flex items-center gap-1">
                              <i className="fas fa-check-circle"></i>
                              Supplementary file ready to submit
                            </p>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>
        )}

        {/* RIGHT PANE: INTERACTIVE JUPYTER NOTEBOOK WORKBENCH */}
        {layoutMode !== "lesson" && (
          <section
            className={`${
              layoutMode === "notebook" ? "w-full" : "w-full lg:w-[58%]"
            } h-full bg-slate-50 flex flex-col shrink-0 overflow-hidden transition-all`}
          >
            {/* Jupyter Notebook Action Toolbar (Non-Overlapping Compact Layout) */}
            <div
              data-tour="notebook-toolbar"
              className="h-11 px-3.5 bg-slate-100/90 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0 overflow-x-auto no-scrollbar"
            >
              {/* Hidden file input for .ipynb import */}
              <input
                ref={ipynbInputRef}
                type="file"
                accept=".ipynb,application/json"
                onChange={handleImportIpynb}
                className="hidden"
              />

              {/* Left Group: Notebook File Actions & Cell Controls */}
              <div className="flex items-center gap-2 shrink-0">
                {/* Unified File Pill (Filename + Status + Save + Import/Download + Revert) */}
                <div className="flex items-center bg-white border border-slate-200/90 rounded-lg p-0.5 shadow-2xs shrink-0">
                  <div
                    className="flex items-center gap-1.5 px-2 py-0.5"
                    title={`${labConfig.notebookFilename} • ${lastSavedAt}`}
                  >
                    <i className="fas fa-book text-amber-600 text-[11px]"></i>
                    <span className="font-mono text-[11px] font-semibold text-slate-700 truncate max-w-[110px] hidden xl:inline">
                      {labConfig.notebookFilename}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[9px] rounded font-medium ${
                        isSavingProgress || lastSavedAt.includes("Syncing")
                          ? "bg-sky-50 text-sky-700 border border-sky-200"
                          : hasUnsavedCloudChanges
                          ? "bg-amber-50 text-amber-800 border border-amber-300"
                          : lastSavedAt.includes("Synced") || lastSavedAt.includes("Submitted")
                          ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                          : "bg-slate-100 text-slate-600 border border-slate-200"
                      }`}
                      title={
                        hasUnsavedCloudChanges
                          ? "Changes are saved in this browser only. Click the cloud button or press Ctrl+S to sync to your cloud account."
                          : `${labConfig.notebookFilename} • ${lastSavedAt}`
                      }
                    >
                      {hasUnsavedCloudChanges && !isSavingProgress && (
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
                      )}
                      {!hasUnsavedCloudChanges &&
                        (lastSavedAt.includes("Synced") || lastSavedAt.includes("Submitted")) && (
                          <i className="fas fa-check text-[8px] text-emerald-600"></i>
                        )}
                      {lastSavedAt}
                    </span>
                  </div>
                  <div className="h-3.5 w-[1px] bg-slate-200"></div>
                  <button
                    onClick={handleSaveProgress}
                    disabled={isSavingProgress}
                    className={`relative px-2 py-1 rounded-md transition-colors flex items-center gap-1 text-[11px] font-semibold ${
                      hasUnsavedCloudChanges
                        ? "bg-amber-50 hover:bg-amber-100 text-amber-700"
                        : "hover:bg-sky-50 text-slate-500 hover:text-sky-600"
                    }`}
                    title={
                      hasUnsavedCloudChanges
                        ? "You have unsaved local changes — Click or press Ctrl+S to save to cloud"
                        : "All changes synced to cloud (Ctrl+S)"
                    }
                  >
                    {isSavingProgress ? (
                      <i className="fas fa-spinner fa-spin text-sky-600 text-[11px]"></i>
                    ) : (
                      <i
                        className={`fas ${
                          hasUnsavedCloudChanges ? "fa-cloud-upload-alt" : "fa-cloud"
                        } text-[11px]`}
                      ></i>
                    )}
                    {hasUnsavedCloudChanges && !isSavingProgress && (
                      <span className="hidden md:inline text-[10px]">Sync</span>
                    )}
                  </button>
                  <button
                    onClick={() => ipynbInputRef.current?.click()}
                    className="px-2 py-1 rounded-md hover:bg-slate-100 text-slate-500 hover:text-slate-900 transition-colors"
                    title="Import .ipynb File"
                  >
                    <i className="fas fa-folder-open text-[11px]"></i>
                  </button>
                  <button
                    onClick={handleDownloadIpynb}
                    className="px-2 py-1 rounded-md hover:bg-slate-100 text-slate-500 hover:text-slate-900 transition-colors"
                    title="Download Notebook (.ipynb)"
                  >
                    <i className="fas fa-download text-[11px]"></i>
                  </button>
                  <button
                    onClick={handleRevertAllToStarter}
                    className="px-2 py-1 rounded-md hover:bg-rose-50 text-slate-400 hover:text-rose-600 transition-colors"
                    title="Revert All Cells to Instructor's Starter Code"
                  >
                    <i className="fas fa-undo text-[10px]"></i>
                  </button>
                </div>

                {/* Unified Cell Builder Pill (+ Cell & Type Selector) */}
                <div className="flex items-center bg-white border border-slate-200/90 rounded-lg p-0.5 shadow-2xs shrink-0">
                  <button
                    onClick={() =>
                      handleAddCell(
                        selectedCell?.type === "markdown" ? "markdown" : "code",
                        "after-selected"
                      )
                    }
                    className="px-2.5 py-1 rounded-md hover:bg-slate-100 text-slate-700 hover:text-sky-700 transition-colors text-xs font-semibold flex items-center gap-1 shrink-0 whitespace-nowrap"
                    title="Insert Cell Below Selected Cell"
                  >
                    <i className="fas fa-plus text-[10px] text-sky-600"></i>
                    <span>Cell</span>
                  </button>
                  <div className="h-3.5 w-[1px] bg-slate-200 mx-0.5 shrink-0"></div>
                  <select
                    value={selectedCell?.type || "code"}
                    onChange={(e) =>
                      handleChangeSelectedCellType(
                        e.target.value as "code" | "markdown"
                      )
                    }
                    aria-label="Cell Type"
                    className="bg-transparent px-1.5 py-0.5 text-xs font-medium text-slate-600 hover:text-slate-900 focus:outline-none cursor-pointer shrink-0"
                  >
                    <option value="code">Code</option>
                    <option value="markdown">Markdown</option>
                  </select>
                </div>
              </div>

              {/* Center Group: Execution Cluster (Run & Run All) */}
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  onClick={() => handleExecuteCell(selectedCellId, true)}
                  disabled={Boolean(runningCellId) || status === "loading"}
                  className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 shadow-2xs transition-colors whitespace-nowrap shrink-0"
                  title="Run Selected Cell (Shift + Enter)"
                >
                  <i className="fas fa-play text-[9px]"></i>
                  <span>Run</span>
                </button>

                <button
                  onClick={handleRunAllCells}
                  disabled={isRunningAll || status === "loading"}
                  className="px-2.5 py-1 rounded-lg bg-white border border-slate-200/90 hover:bg-slate-50 disabled:opacity-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 shadow-2xs transition-colors whitespace-nowrap shrink-0"
                  title="Run All Cells Sequentially"
                >
                  <i className="fas fa-forward text-[9px] text-slate-500"></i>
                  <span>Run All</span>
                </button>
              </div>

              {/* Right Group: Cohesive Kernel Status & Reset Pill */}
              <div className="flex items-center bg-white border border-slate-200/90 rounded-lg p-0.5 shadow-2xs shrink-0">
                <div
                  className="flex items-center gap-1.5 px-2 py-0.5 whitespace-nowrap"
                  title={statusMessage}
                >
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      status === "ready"
                        ? "bg-emerald-500 animate-pulse"
                        : status === "busy" || status === "loading"
                        ? "bg-amber-500 animate-ping"
                        : "bg-red-500"
                    }`}
                  ></span>
                  <span className="font-mono text-[11px] font-medium text-slate-700">
                    {status === "ready"
                      ? "Python 3.12"
                      : status === "busy"
                      ? "Running..."
                      : status === "loading"
                      ? "Booting..."
                      : "Kernel Error"}
                  </span>
                </div>
                <div className="h-3.5 w-[1px] bg-slate-200 shrink-0"></div>
                <button
                  onClick={handleResetKernel}
                  className="px-2 py-1 rounded-md hover:bg-slate-100 text-slate-500 hover:text-sky-700 text-[11px] font-semibold transition-colors flex items-center gap-1 whitespace-nowrap shrink-0"
                  title="Restart Python 3.12 Kernel & Clear Memory"
                >
                  <i className="fas fa-redo-alt text-[10px]"></i>
                  <span className="hidden 2xl:inline">Reset</span>
                </button>
              </div>
            </div>

            {/* Notebook Canvas (Cells List) */}
            <div
              data-tour="notebook-canvas"
              className="flex-1 overflow-y-auto p-5 space-y-5 select-text"
            >
              {cells.map((cell, cellIdx) => {
                const isSelected = selectedCellId === cell.id;
                const isHighlighted = highlightedCellId === cell.id;
                const isRunningThisCell = runningCellId === cell.id;

                if (cell.type === "markdown") {
                  const isEditingMd = editingMarkdownId === cell.id && !cell.readOnly;
                  return (
                    <div
                      key={cell.id}
                      ref={(el) => {
                        cellRefs.current[cell.id] = el;
                      }}
                      onClick={() => setSelectedCellId(cell.id)}
                      onDoubleClick={() => {
                        if (!cell.readOnly) {
                          setEditingMarkdownId(cell.id);
                        }
                      }}
                      className={`group relative pl-14 pr-4 py-3 rounded-xl border transition-all bg-white ${
                        isHighlighted
                          ? "border-sky-500 ring-2 ring-sky-400/40"
                          : isSelected
                          ? "border-sky-400 shadow-xs"
                          : "border-transparent hover:border-slate-200/80"
                      }`}
                    >
                      <div className="absolute left-3 top-3.5 font-mono text-[11px] text-slate-400 select-none flex items-center gap-1">
                        <span>md</span>
                        {cell.readOnly && (
                          <i
                            className="fas fa-lock text-[9px] text-amber-500"
                            title="Locked by instructor"
                          ></i>
                        )}
                      </div>
                      {isEditingMd ? (
                        <div className="space-y-2">
                          <textarea
                            value={cell.source}
                            onChange={(e) => updateCellSource(cell.id, e.target.value)}
                            rows={4}
                            className="w-full p-2.5 font-mono text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-sky-500"
                          />
                          <div className="flex justify-end gap-2">
                            <button
                              onClick={() => setEditingMarkdownId(null)}
                              className="px-2.5 py-1 rounded bg-sky-600 text-white text-xs font-semibold"
                            >
                              Render Markdown
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex-1 min-w-0 max-w-none text-xs text-slate-700">
                            <RichMarkdownContent content={cell.source} />
                          </div>
                          {cell.readOnly ? (
                            <span
                              className="px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200/80 font-mono text-[10px] font-semibold flex items-center gap-1 shrink-0"
                              title="This cell is locked by your instructor"
                            >
                              <i className="fas fa-lock text-[9px]"></i>
                              <span>Locked</span>
                            </span>
                          ) : (
                            <div className="opacity-0 group-hover:opacity-100 flex items-center gap-1 shrink-0 transition-opacity">
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setEditingMarkdownId(cell.id);
                                }}
                                className="p-1 text-slate-400 hover:text-slate-700 text-xs"
                                title="Edit Markdown"
                              >
                                <i className="fas fa-pen"></i>
                              </button>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDeleteCell(cell.id);
                                }}
                                className="p-1 text-slate-400 hover:text-red-600 text-xs"
                                title="Delete Cell"
                              >
                                <i className="fas fa-trash"></i>
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                }

                codeCellCounter++;
                const isFirstCodeCell = codeCellCounter === 1;
                const displayIndex = cell.executionCount || codeCellCounter;
                const lineCount = Math.max(4, cell.source.split("\n").length + 1);
                const editorHeight = Math.min(340, Math.max(110, lineCount * 20 + 20));

                return (
                  <div
                    key={cell.id}
                    ref={(el) => {
                      cellRefs.current[cell.id] = el;
                    }}
                    onClick={() => setSelectedCellId(cell.id)}
                    {...(isFirstCodeCell ? { "data-tour": "first-code-cell" } : {})}
                    className={`rounded-xl border bg-white shadow-sm overflow-hidden transition-all ${
                      isHighlighted
                        ? "border-2 border-sky-500 ring-4 ring-sky-400/20"
                        : isSelected
                        ? "border-2 border-sky-600 ring-3 ring-sky-500/10"
                        : "border-slate-200 hover:border-slate-300"
                    }`}
                  >
                    {/* Code Input Area */}
                    <div className="flex relative bg-slate-50/70 border-b border-slate-200/80">
                      <div
                        className={`w-14 pt-3.5 text-right pr-3 font-mono text-xs select-none shrink-0 ${
                          isSelected ? "font-bold text-sky-600" : "text-slate-400"
                        }`}
                      >
                        {isRunningThisCell ? "In [*]:" : `In [${displayIndex}]:`}
                      </div>

                      <div className="flex-1 py-2 pr-2 min-w-0">
                        {/* Cell Action Bar */}
                        <div className="flex items-center justify-between px-2 pb-1.5">
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] font-mono text-slate-400 uppercase tracking-wider">
                              Python 3 • Shift+Enter to run
                            </span>
                            {cell.readOnly && (
                              <span
                                className="px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200/80 font-mono text-[10px] font-bold flex items-center gap-1"
                                title="This code cell is locked by your instructor (Read-Only)"
                              >
                                <i className="fas fa-lock text-[9px]"></i>
                                <span>READ-ONLY</span>
                              </span>
                            )}
                            {(() => {
                              const cellTests = (labConfig.autograderTests || []).filter(
                                (t) => t.targetCellId === cell.id || t.targetCellIndex === cellIdx + 1
                              );
                              if (cellTests.length === 0) return null;
                              return (
                                <span
                                  className="px-2 py-0.5 rounded bg-sky-50 text-sky-700 border border-sky-200/80 font-mono text-[10px] font-bold flex items-center gap-1 cursor-pointer hover:bg-sky-100 transition-colors"
                                  title={cellTests.map((t) => `${t.label} (${t.points} pts)`).join("\n")}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleRunAllTests();
                                  }}
                                >
                                  <i className="fas fa-clipboard-check text-[9px] text-sky-600"></i>
                                  <span>
                                    {cellTests.length} Check{cellTests.length > 1 ? "s" : ""} Linked
                                  </span>
                                </span>
                              );
                            })()}
                          </div>
                          <div className="flex items-center gap-1">
                            {!cell.readOnly && (
                              <>
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleMoveCell(cell.id, "up");
                                  }}
                                  disabled={cellIdx === 0}
                                  className="p-1 rounded text-slate-400 hover:text-slate-700 disabled:opacity-30 text-[11px]"
                                  title="Move Cell Up"
                                >
                                  <i className="fas fa-arrow-up"></i>
                                </button>
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleMoveCell(cell.id, "down");
                                  }}
                                  disabled={cellIdx === cells.length - 1}
                                  className="p-1 rounded text-slate-400 hover:text-slate-700 disabled:opacity-30 text-[11px]"
                                  title="Move Cell Down"
                                >
                                  <i className="fas fa-arrow-down"></i>
                                </button>
                              </>
                            )}

                            {!cell.readOnly &&
                              cell.defaultSource &&
                              cell.source !== cell.defaultSource && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleRevertCell(cell.id);
                                  }}
                                  className="px-2 py-0.5 rounded text-[11px] font-medium text-slate-600 hover:bg-slate-200/70 transition-colors"
                                  title="Reset cell to starter template"
                                >
                                  Revert
                                </button>
                              )}

                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleAskCellAiTutor(cell);
                              }}
                              {...(isFirstCodeCell ? { "data-tour": "ask-ai-button" } : {})}
                              className="px-2 py-0.5 rounded bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 text-[11px] font-semibold flex items-center gap-1 transition-colors"
                              title="Stuck? Get Socratic AI Hint for this cell"
                            >
                              <i className="fas fa-robot text-[10px]"></i>
                              <span>Ask AI</span>
                            </button>

                            {!cell.readOnly && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDeleteCell(cell.id);
                                }}
                                className="p-1 rounded text-slate-400 hover:text-red-600 transition-colors"
                                title="Delete Cell"
                              >
                                <i className="fas fa-trash-alt text-[11px]"></i>
                              </button>
                            )}

                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleExecuteCell(cell.id, false);
                              }}
                              disabled={isRunningThisCell || status === "loading"}
                              className="px-2.5 py-0.5 rounded bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-[11px] font-semibold shadow-2xs flex items-center gap-1 transition-colors"
                            >
                              {isRunningThisCell ? (
                                <>
                                  <i className="fas fa-spinner fa-spin text-[10px]"></i>
                                  <span>Running...</span>
                                </>
                              ) : (
                                <>
                                  <i className="fas fa-play text-[9px]"></i>
                                  <span>Run</span>
                                </>
                              )}
                            </button>
                          </div>
                        </div>

                        {/* Monaco Code Editor with Shift+Enter & Ctrl+Enter shortcuts */}
                        <div className="rounded-lg overflow-hidden border border-slate-200/80 bg-white">
                          <Editor
                            height={`${editorHeight}px`}
                            defaultLanguage="python"
                            theme="vs"
                            value={cell.source}
                            onChange={(val) => updateCellSource(cell.id, val || "")}
                            onMount={(editor, monaco) => {
                              // Shift + Enter -> Run cell and move to next cell
                              editor.addCommand(
                                monaco.KeyMod.Shift | monaco.KeyCode.Enter,
                                () => {
                                  executeCellRef.current(cell.id, true);
                                }
                              );
                              // Ctrl/Cmd + Enter -> Run cell in place
                              editor.addCommand(
                                monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter,
                                () => {
                                  executeCellRef.current(cell.id, false);
                                }
                              );
                            }}
                            options={{
                              readOnly: Boolean(cell.readOnly),
                              domReadOnly: Boolean(cell.readOnly),
                              minimap: { enabled: false },
                              fontSize: 13,
                              fontFamily: "'JetBrains Mono', Consolas, monospace",
                              lineNumbers: "on",
                              scrollBeyondLastLine: false,
                              wordWrap: "on",
                              padding: { top: 10, bottom: 10 },
                              overviewRulerLanes: 0,
                              renderLineHighlight: "none",
                            }}
                          />
                        </div>
                      </div>
                    </div>

                    {/* Inline AI Socratic Tutor Drawer for this Cell */}
                    {aiTutorCellId === cell.id && (aiTutorLoading || aiTutorFeedback) && (
                      <div className="bg-purple-950 text-purple-100 px-5 py-3.5 border-b border-purple-800 flex items-start justify-between gap-4">
                        <div className="space-y-1 text-xs leading-relaxed">
                          <div className="font-bold text-purple-300 flex items-center gap-1.5">
                            <i className="fas fa-robot"></i>
                            <span>TechStorm Socratic AI Tutor</span>
                          </div>
                          {aiTutorLoading ? (
                            <p className="text-purple-200 animate-pulse">
                              Inspecting your Python cell & kernel output...
                            </p>
                          ) : (
                            <p className="whitespace-pre-line text-purple-100">
                              {aiTutorFeedback}
                            </p>
                          )}
                        </div>
                        <button
                          onClick={() => setAiTutorCellId(null)}
                          className="text-purple-300 hover:text-white text-xs"
                        >
                          <i className="fas fa-times"></i>
                        </button>
                      </div>
                    )}

                    {/* Cell Output Area */}
                    {cell.output && (
                      <div className="flex bg-white p-3.5 items-start">
                        <div className="w-11 text-right pr-3 font-mono text-xs text-rose-600/80 select-none shrink-0 pt-0.5">
                          Out [{displayIndex}]:
                        </div>
                        <div className="flex-1 overflow-x-auto space-y-2.5 min-w-0">
                          {/* Standard Output */}
                          {cell.output.stdout && (
                            <pre className="font-mono text-xs text-slate-700 bg-slate-50 px-3 py-2 rounded-lg border border-slate-200/80 whitespace-pre-wrap">
                              {cell.output.stdout}
                            </pre>
                          )}

                          {/* Pandas DataFrame HTML Table */}
                          {cell.output.html && (
                            <div
                              className="ts-dataframe-container overflow-x-auto"
                              dangerouslySetInnerHTML={{ __html: sanitizeNotebookHtml(cell.output.html) }}
                            />
                          )}

                          {/* Plain Result Text (when no HTML representation) */}
                          {!cell.output.html && cell.output.resultText && (
                            <pre className="font-mono text-xs text-emerald-800 bg-emerald-50/70 px-3 py-2 rounded-lg border border-emerald-200/60 whitespace-pre-wrap">
                              {cell.output.resultText}
                            </pre>
                          )}

                          {/* Matplotlib / Seaborn Inline Figures */}
                          {cell.output.images &&
                            cell.output.images.map((b64, imgIdx) => (
                              <div
                                key={imgIdx}
                                className="p-3 rounded-xl border border-slate-200 bg-slate-50/40 inline-block max-w-full"
                              >
                                <div className="flex items-center justify-between mb-2">
                                  <span className="text-[11px] font-semibold text-slate-600 font-mono">
                                    matplotlib.figure ({imgIdx + 1})
                                  </span>
                                  <a
                                    href={`data:image/png;base64,${b64}`}
                                    download={`plot_cell_${displayIndex}.png`}
                                    className="text-[11px] text-sky-600 hover:underline font-medium flex items-center gap-1"
                                  >
                                    <i className="fas fa-download text-[10px]"></i>
                                    Export PNG
                                  </a>
                                </div>
                                <img
                                  src={`data:image/png;base64,${b64}`}
                                  alt={`Cell ${displayIndex} Plot`}
                                  className="max-h-72 w-auto rounded bg-white border border-slate-100"
                                />
                              </div>
                            ))}

                          {/* Python Traceback / Error */}
                          {cell.output.error && (
                            <div className="p-3 rounded-lg bg-red-50 border border-red-200 space-y-2">
                              <div className="flex items-center justify-between">
                                <span className="text-xs font-bold text-red-700 font-mono flex items-center gap-1.5">
                                  <i className="fas fa-exclamation-triangle"></i>
                                  Python Exception Traceback
                                </span>
                                <button
                                  onClick={() => handleAskCellAiTutor(cell)}
                                  className="px-2.5 py-1 rounded bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold flex items-center gap-1"
                                >
                                  <i className="fas fa-magic text-[10px]"></i>
                                  Explain Error with AI
                                </button>
                              </div>
                              <pre className="font-mono text-[11px] text-red-800 whitespace-pre-wrap overflow-x-auto leading-relaxed">
                                {cell.output.error === "PythonError"
                                  ? "Traceback (most recent call last):\n  File \"<cell>\", line 1\nPythonError: An error occurred during cell execution. Click 'Run' to display the updated, detailed Python traceback."
                                  : cell.output.error}
                              </pre>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Add Cell Bottom Button */}
              <div className="flex items-center justify-center gap-3 py-4">
                <button
                  type="button"
                  onClick={() => handleAddCell("code", "end")}
                  className="px-4 py-2 rounded-lg border border-dashed border-slate-300 hover:border-sky-500 text-xs font-semibold text-slate-600 hover:text-sky-700 bg-white/70 hover:bg-sky-50/50 transition-all flex items-center gap-1.5 shadow-2xs hover:shadow-xs"
                >
                  <i className="fas fa-plus text-[10px] text-sky-600"></i>
                  <span>Add Code Cell</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleAddCell("markdown", "end")}
                  className="px-4 py-2 rounded-lg border border-dashed border-slate-300 hover:border-sky-500 text-xs font-semibold text-slate-600 hover:text-sky-700 bg-white/70 hover:bg-sky-50/50 transition-all flex items-center gap-1.5 shadow-2xs hover:shadow-xs"
                >
                  <i className="fas fa-paragraph text-[10px] text-indigo-500"></i>
                  <span>Add Markdown</span>
                </button>
              </div>
            </div>
          </section>
        )}

        {/* SLIDE-OVER COURSE SYLLABUS DRAWER */}
        {sidebarOpen && (
          <aside className="w-80 bg-white border-l border-slate-200 h-full absolute right-0 top-0 z-40 shadow-2xl flex flex-col">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-sky-600">
                  Course Syllabus
                </span>
                <h3 className="text-sm font-bold text-slate-900 truncate max-w-[210px]">
                  {course.title}
                </h3>
              </div>
              <button
                onClick={() => setSidebarOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60"
              >
                <i className="fas fa-times"></i>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-3">
              {course.modules?.map((mod: any, mIdx: number) => (
                <div
                  key={mod.id}
                  className="rounded-xl border border-slate-200 bg-white overflow-hidden"
                >
                  <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-100 text-xs font-bold text-slate-800">
                    Module {mIdx + 1}: {mod.title}
                  </div>
                  <div className="divide-y divide-slate-100">
                    {mod.lessons?.map((lesson: any) => {
                      const isCurrent = lesson.id === activeLesson.id;
                      const isDone = lesson.userProgress?.[0]?.isCompleted;
                      return (
                        <button
                          key={lesson.id}
                          onClick={() => {
                            onSelectLesson(lesson);
                            setSidebarOpen(false);
                          }}
                          className={`w-full px-3.5 py-2.5 text-left flex items-center gap-2.5 text-xs transition-colors ${
                            isCurrent
                              ? "bg-sky-50/90 text-sky-800 font-semibold border-l-2 border-sky-600"
                              : "text-slate-600 hover:bg-slate-50"
                          }`}
                        >
                          <i
                            className={`fas ${
                              isDone
                                ? "fa-check-circle text-emerald-500"
                                : isCurrent
                                ? "fa-flask text-sky-600"
                                : "fa-circle text-slate-300"
                            }`}
                          ></i>
                          <span className="truncate flex-1">{lesson.title}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </aside>
        )}
      </main>

      {/* BOTTOM DOCKED AUTOGRADER & LESSON NAVIGATION BAR */}
      <footer
        data-tour="autograder-footer"
        className="h-12 bg-slate-900 text-white px-5 flex items-center justify-between gap-4 shrink-0 z-30 border-t border-slate-800"
      >
        {/* Left Zone: Grader Status & Score Pill */}
        <div className="flex items-center gap-2.5 px-3 py-1.5 rounded-lg bg-slate-800/90 border border-slate-700/80 shrink-0">
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              isGrading
                ? "bg-amber-400 animate-ping"
                : passedTestsCount === totalTestsCount && totalTestsCount > 0
                ? "bg-emerald-400"
                : "bg-sky-400"
            }`}
          ></span>
          <span className="text-xs font-semibold tracking-wide text-slate-100 whitespace-nowrap">
            Autograder: {passedTestsCount}/{totalTestsCount}
          </span>
          <span className="px-1.5 py-0.5 rounded bg-slate-900 text-sky-400 font-mono text-[11px] font-bold border border-slate-700 whitespace-nowrap">
            {earnedLabPoints}/{totalLabPoints} pts
          </span>
        </div>

        {/* Center Zone: Interactive Test Check Pills (Uses all available middle width) */}
        <div className="hidden md:flex flex-1 items-center justify-center gap-2 min-w-0 overflow-x-auto no-scrollbar py-1">
          {labConfig.autograderTests.map((test, idx) => {
            const res = testResults[test.id];
            const passed = res?.passed;
            const failed = res && !res.passed;
            return (
              <button
                key={test.id}
                onClick={() => {
                  if (test.targetCellId) {
                    handleJumpToCell(test.targetCellId);
                  } else if (test.targetCellIndex && test.targetCellIndex > 0) {
                    handleJumpToCell(test.targetCellIndex);
                  } else {
                    const firstCode = cells.find((c) => c.type === "code");
                    if (firstCode) handleJumpToCell(firstCode.id);
                  }
                }}
                title={
                  (test.targetCellIndex ? `[Cell ${test.targetCellIndex}] ` : "") +
                  (res?.error ? `Error: ${res.error}` : test.hint || test.label)
                }
                className={`px-2.5 py-1 rounded-lg text-[11px] font-mono border transition-all flex items-center gap-1.5 shrink-0 whitespace-nowrap ${
                  passed
                    ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30 hover:bg-emerald-500/25"
                    : failed
                    ? "bg-rose-500/15 text-rose-300 border-rose-500/30 hover:bg-rose-500/25"
                    : "bg-slate-800/80 text-slate-300 border-slate-700 hover:border-slate-600"
                }`}
              >
                <i
                  className={`fas ${
                    passed
                      ? "fa-check-circle text-emerald-400"
                      : failed
                      ? "fa-times-circle text-rose-400"
                      : "fa-circle text-slate-500"
                  } text-[10px]`}
                ></i>
                <span>{test.label.replace(/^Test \d+\.\d+:\s*/, "")}</span>
                {test.targetCellIndex && test.targetCellIndex > 0 && (
                  <span className="px-1.5 py-0.2 rounded bg-slate-700/80 text-[9px] font-mono text-sky-300 font-bold">
                    Cell [{test.targetCellIndex}]
                  </span>
                )}
                <span className="text-[10px] opacity-60">({test.points}p)</span>
              </button>
            );
          })}
        </div>

        {/* Right Zone: Run Tests & Prev/Next Lesson Navigation */}
        <div className="flex items-center justify-end gap-2 shrink-0">
          <button
            onClick={() => handleRunAllTests(false)}
            disabled={isGrading || status === "loading"}
            className="px-3 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-xs font-semibold text-sky-300 border border-sky-500/30 transition-colors flex items-center gap-1.5 whitespace-nowrap"
          >
            <i
              className={`fas ${
                isGrading ? "fa-spinner fa-spin" : "fa-vial"
              } text-[11px]`}
            ></i>
            <span>Run Tests</span>
          </button>

          {(prevLesson || nextLesson) && (
            <div className="h-4 w-[1px] bg-slate-700 mx-0.5 hidden sm:block"></div>
          )}

          {prevLesson && (
            <button
              onClick={() => onSelectLesson(prevLesson)}
              className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-300 border border-slate-700 transition-colors hidden sm:flex items-center gap-1.5 whitespace-nowrap"
              title={`Previous: ${prevLesson.title}`}
            >
              <i className="fas fa-chevron-left text-[10px]"></i>
              <span>Prev</span>
            </button>
          )}

          {nextLesson && (
            <button
              onClick={async () => {
                if (!isCompleted) {
                  await onMarkComplete();
                }
                onSelectLesson(nextLesson);
              }}
              className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white transition-colors hidden sm:flex items-center gap-1.5 shadow-xs whitespace-nowrap"
              title={`Next: ${nextLesson.title}`}
            >
              <span>{isCompleted || hasSubmitted ? "Next Lesson" : "Complete & Next"}</span>
              <i className="fas fa-chevron-right text-[10px]"></i>
            </button>
          )}
        </div>
      </footer>

      {/* Interactive Walkthrough Tour Overlay */}
      <WorkbenchTourOverlay
        isOpen={isTourOpen}
        onClose={() => setIsTourOpen(false)}
        onPrepareStep={handlePrepareTourStep}
      />
    </div>
  );
}

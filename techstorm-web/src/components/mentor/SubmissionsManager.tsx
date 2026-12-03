"use client";

import { useState, useTransition, useMemo, useEffect } from "react";
import { createPortal } from "react-dom";
import { gradeSubmission } from "@/app/actions/submissions";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import Modal from "@/components/ui/Modal";
import RichMarkdownContent from "@/components/ui/RichMarkdownContent";
import { sanitizeNotebookHtml } from "@/lib/sanitize-html";

interface SubmissionsManagerProps {
  initialSubmissions: any[];
  courseId: string;
}

interface RubricScores {
  functionality: number; // max 40
  quality: number; // max 25
  insights: number; // max 20
  documentation: number; // max 15
}

const DEFAULT_RUBRIC: RubricScores = {
  functionality: 35,
  quality: 22,
  insights: 18,
  documentation: 13,
};

export interface ParsedSubmissionCell {
  type: "code" | "markdown" | "raw";
  cellNum?: number | string;
  code?: string;
  content?: string;
  output?: string | null;
  stderr?: string | null;
  html?: string | null;
  images?: string[];
  error?: string | null;
}

export interface ParsedSubmission {
  autograderBadge: string | null;
  isJupyter: boolean;
  cells: ParsedSubmissionCell[];
  raw: string;
  notebookFilename?: string;
  totalFigures: number;
  structuredData?: any;
  attachedFileUrl?: string | null;
}

function parseSubmissionContent(rawContent: string): ParsedSubmission {
  if (!rawContent) {
    return {
      autograderBadge: null,
      isJupyter: false,
      cells: [],
      raw: "",
      totalFigures: 0,
      attachedFileUrl: null,
    };
  }

  let cleanContent = rawContent.trim();
  let attachedFileUrl: string | null = null;

  // Extract attached file if legacy concatenated: [Attached File]: url
  const attachedFileMatch = cleanContent.match(/\[Attached File\]:\s*(https?:\/\/[^\s]+)/i);
  if (attachedFileMatch) {
    attachedFileUrl = attachedFileMatch[1];
    cleanContent = cleanContent.replace(/\[Attached File\]:\s*https?:\/\/[^\s]+/gi, "").trim();
  }

  // 1. Try Structured JSON Notebook Submission (V1 format)
  if (cleanContent.startsWith("{")) {
    try {
      const parsed = JSON.parse(cleanContent);
      if (
        parsed.version === "techstorm-jupyter-v1" ||
        Array.isArray(parsed.cells)
      ) {
        if (!attachedFileUrl && parsed.attachedFileUrl) {
          attachedFileUrl = parsed.attachedFileUrl;
        }

        const autograderBadge = parsed.autograder
          ? `${parsed.autograder.earnedPoints}/${parsed.autograder.totalPoints} pts (${parsed.autograder.passedTests}/${parsed.autograder.totalTests} passed)`
          : null;

        const cells: ParsedSubmissionCell[] = (parsed.cells || []).map(
          (c: any, idx: number) => ({
            type: c.type === "markdown" ? ("markdown" as const) : ("code" as const),
            cellNum: c.cellNum ?? idx + 1,
            code: c.type === "code" ? c.source : undefined,
            content: c.type === "markdown" ? c.source : undefined,
            output: c.output?.stdout || c.output?.resultText || null,
            stderr: c.output?.stderr || null,
            html: c.output?.html || null,
            images: Array.isArray(c.output?.images) ? c.output.images : [],
            error: c.output?.error || null,
          })
        );

        const totalFigures = cells.reduce(
          (acc, c) => acc + (c.images ? c.images.length : 0),
          0
        );

        return {
          autograderBadge,
          isJupyter: true,
          cells,
          raw: rawContent,
          notebookFilename: parsed.notebookFilename || "notebook.ipynb",
          totalFigures,
          structuredData: parsed,
          attachedFileUrl,
        };
      }
    } catch {
      // Fallback to text parsing
    }
  }

  // 2. Legacy Plaintext Parser
  const isJupyter =
    rawContent.includes("[Jupyter Lab Submission:") ||
    rawContent.includes("# --- In [");

  const scoreMatch = rawContent.match(
    /Autograder Score:\s*([\d\/\.\s]+pts(?:\s*\([^)]+\))?)/i
  );
  const autograderBadge = scoreMatch ? scoreMatch[1] : null;

  if (!isJupyter) {
    return {
      autograderBadge,
      isJupyter: false,
      cells: [],
      raw: rawContent,
      totalFigures: 0,
    };
  }

  const cellBlocks = rawContent.split(
    /(?=# --- In \[\d+\] ---|# \[Markdown\]:)/g
  );
  const parsedCells: ParsedSubmissionCell[] = cellBlocks
    .map((block) => {
      const trimmed = block.trim();
      if (trimmed.startsWith("# [Markdown]:")) {
        return {
          type: "markdown" as const,
          content: trimmed.replace("# [Markdown]:", "").trim(),
          images: [],
        };
      }
      const match = trimmed.match(/^# --- In \[(\d+)\] ---\s*([\s\S]*)$/);
      if (match) {
        const cellNum = match[1];
        const rest = match[2];
        const outputSplit = rest.split(/# Output:\s*\n/);
        const code = outputSplit[0].trim();
        const output = outputSplit[1]
          ? outputSplit[1].replace(/^# /gm, "").trim()
          : null;
        return {
          type: "code" as const,
          cellNum,
          code,
          output,
          images: [],
        };
      }
      return { type: "raw" as const, content: trimmed, images: [] };
    })
    .filter((c) => c.content || c.code);

  return {
    autograderBadge,
    isJupyter: true,
    cells: parsedCells,
    raw: rawContent,
    totalFigures: 0,
  };
}

function isDraftSubmission(content: string): boolean {
  if (!content) return false;
  try {
    const trimmed = content.trim();
    if (trimmed.startsWith("{")) {
      const parsed = JSON.parse(trimmed);
      return parsed?.isDraft === true;
    }
  } catch {}
  return false;
}

export default function SubmissionsManager({
  initialSubmissions,
  courseId,
}: SubmissionsManagerProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [isReloading, setIsReloading] = useState(false);

  // Filter out any unsubmitted in-progress drafts so mentors only see finalized submissions
  const finalizedSubmissions = useMemo(() => {
    return (initialSubmissions || []).filter((s) => !isDraftSubmission(s.content));
  }, [initialSubmissions]);

  const [submissions, setSubmissions] = useState<any[]>(finalizedSubmissions);

  useEffect(() => {
    setSubmissions(finalizedSubmissions);
  }, [finalizedSubmissions]);

  // Filter & Search states
  const [statusFilter, setStatusFilter] = useState<"ALL" | "PENDING" | "GRADED">("ALL");
  const [searchQuery, setSearchQuery] = useState("");

  // Review Modal state
  const [activeSubmission, setActiveSubmission] = useState<any>(null);
  const [rubricScores, setRubricScores] = useState<RubricScores>(DEFAULT_RUBRIC);
  const [feedbackPraise, setFeedbackPraise] = useState("");
  const [feedbackPrompt, setFeedbackPrompt] = useState("");
  const [feedbackPolish, setFeedbackPolish] = useState("");
  const [reviewDecision, setReviewDecision] = useState<"APPROVED" | "REVISION">("APPROVED");
  const [customGradeOverride, setCustomGradeOverride] = useState("");
  const [activeLeftTab, setActiveLeftTab] = useState<"rendered" | "raw">("rendered");
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Computed filtered list
  const filteredSubmissions = useMemo(() => {
    return submissions.filter((sub) => {
      if (statusFilter !== "ALL" && sub.status !== statusFilter) return false;
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const studentName = sub.user?.name?.toLowerCase() || "";
        const studentEmail = sub.user?.email?.toLowerCase() || "";
        const assignmentTitle = sub.assignment?.title?.toLowerCase() || "";
        const moduleTitle = sub.assignment?.lesson?.module?.title?.toLowerCase() || "";
        const lessonTitle = sub.assignment?.lesson?.title?.toLowerCase() || "";
        return (
          studentName.includes(query) ||
          studentEmail.includes(query) ||
          assignmentTitle.includes(query) ||
          moduleTitle.includes(query) ||
          lessonTitle.includes(query)
        );
      }
      return true;
    });
  }, [submissions, statusFilter, searchQuery]);

  // Overall metric counts
  const totalSubmissions = submissions.length;
  const pendingCount = submissions.filter((s) => s.status === "PENDING").length;
  const gradedCount = submissions.filter((s) => s.status === "GRADED").length;

  // Compute calculated grade from rubric
  const totalRubricScore =
    (rubricScores.functionality || 0) +
    (rubricScores.quality || 0) +
    (rubricScores.insights || 0) +
    (rubricScores.documentation || 0);

  const getLetterGrade = (score: number) => {
    if (score >= 90) return "A (Exemplary)";
    if (score >= 80) return "B (Proficient)";
    if (score >= 70) return "C (Satisfactory)";
    return "Needs Revision";
  };

  const finalComputedGrade = customGradeOverride.trim()
    ? customGradeOverride.trim()
    : reviewDecision === "REVISION"
    ? `${totalRubricScore}/100 (Needs Revision)`
    : `${totalRubricScore}/100 (${getLetterGrade(totalRubricScore)})`;

  // Quick preset rubric buttons
  const applyPreset = (preset: "exemplary" | "standards" | "revision") => {
    if (preset === "exemplary") {
      setRubricScores({ functionality: 38, quality: 24, insights: 19, documentation: 14 });
      setReviewDecision("APPROVED");
    } else if (preset === "standards") {
      setRubricScores({ functionality: 34, quality: 21, insights: 17, documentation: 13 });
      setReviewDecision("APPROVED");
    } else {
      setRubricScores({ functionality: 25, quality: 16, insights: 14, documentation: 10 });
      setReviewDecision("REVISION");
    }
  };

  // Open review modal and populate fields
  const handleOpenReview = (sub: any) => {
    setActiveSubmission(sub);
    setCustomGradeOverride("");
    setActiveLeftTab("rendered");
    setReviewDecision("APPROVED");

    if (sub.grade && !sub.grade.toLowerCase().includes("needs revision")) {
      setCustomGradeOverride(sub.grade);
    } else {
      setCustomGradeOverride("");
      setRubricScores(DEFAULT_RUBRIC);
    }

    if (sub.feedback?.includes("Changes Requested") || sub.grade?.includes("Needs Revision")) {
      setFeedbackPraise("Great job implementing the requested improvements and finalizing your solution.");
      setFeedbackPrompt("Reflect on how your functions scale on larger datasets.");
      setFeedbackPolish("Ensure code formatting remains consistent across all cells.");
    } else {
      setFeedbackPraise("Great job implementing the core requirements and organizing your solution.");
      setFeedbackPrompt("Consider how your solution handles edge cases or missing values in production data.");
      setFeedbackPolish("Check function modularity and try replacing loops with vectorized operations where applicable.");
    }
  };

  const handleAppendChip = (
    setter: React.Dispatch<React.SetStateAction<string>>,
    chipText: string
  ) => {
    setter((prev) => (prev ? `${prev} ${chipText}` : chipText));
  };

  const handleSaveGrade = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSubmission) return;

    setIsSubmitting(true);

    // Assemble rich industry rubric feedback report
    const feedbackReport = `### 📋 Mentor Evaluation & Rubric Breakdown
* **Functionality & Logic**: ${rubricScores.functionality} / 40 pts
* **Code Quality & PEP 8**: ${rubricScores.quality} / 25 pts
* **Insights & Interpretation**: ${rubricScores.insights} / 20 pts
* **Documentation & Structure**: ${rubricScores.documentation} / 15 pts
**Total Score**: ${totalRubricScore}/100 (${getLetterGrade(totalRubricScore)})
**Status**: ${reviewDecision === "APPROVED" ? "✅ Approved & Passed" : "🔄 Changes Requested (Needs Revision)"}

---

#### 🌟 What Went Well (Praise)
${feedbackPraise.trim() || "Good implementation of the required assignment criteria."}

#### 💡 Socratic Question (Prompt)
${feedbackPrompt.trim() || "Reflect on how your functions scale on larger datasets."}

#### 🎯 Actionable Next Step (Polish)
${feedbackPolish.trim() || "Keep refining your code clarity and variable naming."}`;

    let computedGrade = customGradeOverride.trim();
    let gradeToSave = "";
    if (reviewDecision === "APPROVED") {
      if (computedGrade.toLowerCase().includes("needs revision")) {
        computedGrade = "";
      }
      gradeToSave = computedGrade || `${totalRubricScore}/100 (${getLetterGrade(totalRubricScore)})`;
    } else {
      gradeToSave = computedGrade || `${totalRubricScore}/100 (Needs Revision)`;
    }

    const submissionPayload = {
      grade: gradeToSave,
      feedback: feedbackReport,
    };

    const result = await gradeSubmission(
      activeSubmission.id,
      submissionPayload,
      courseId
    );
    if (result.success) {
      setIsReloading(true);
      toast.success(
        reviewDecision === "REVISION"
          ? "Revision requested! Updating submissions..."
          : "Evaluation saved! Updating submissions..."
      );
      setActiveSubmission(null);
      setTimeout(() => {
        window.location.reload();
      }, 350);
    } else {
      setIsSubmitting(false);
      toast.error(result.error || "Failed to save evaluation");
    }
  };

  // Parsed content for active review
  const parsedContent = useMemo(() => {
    if (!activeSubmission?.content) return null;
    return parseSubmissionContent(activeSubmission.content);
  }, [activeSubmission]);

  // Export full student submission as a standard Jupyter Notebook (.ipynb)
  const handleExportNotebook = () => {
    if (!parsedContent) return;
    const notebookObj = {
      nbformat: 4,
      nbformat_minor: 5,
      metadata: {
        kernelspec: {
          display_name: "Python 3 (TechStorm)",
          language: "python",
          name: "python3",
        },
        language_info: {
          name: "python",
          version: "3.11",
        },
      },
      cells: parsedContent.cells.map((c) => ({
        cell_type: c.type === "markdown" ? "markdown" : "code",
        metadata: {},
        source: (c.type === "markdown" ? c.content || "" : c.code || "")
          .split("\n")
          .map((line: string, idx: number, arr: string[]) =>
            idx < arr.length - 1 ? line + "\n" : line
          ),
        execution_count: c.type === "code" ? Number(c.cellNum) || 1 : null,
        outputs:
          c.type === "code"
            ? [
                ...(c.output
                  ? [
                      {
                        output_type: "stream",
                        name: "stdout",
                        text: c.output
                          .split("\n")
                          .map((l: string, i: number, a: string[]) =>
                            i < a.length - 1 ? l + "\n" : l
                          ),
                      },
                    ]
                  : []),
                ...(c.images && c.images.length > 0
                  ? c.images.map((img: string) => ({
                      output_type: "display_data",
                      data: {
                        "image/png": img.replace(/^data:image\/png;base64,/, ""),
                      },
                      metadata: {},
                    }))
                  : []),
              ]
            : [],
      })),
    };

    const blob = new Blob([JSON.stringify(notebookObj, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const sanitizedStudentName = (activeSubmission?.user?.name || "student")
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, "_");
    a.download = `${sanitizedStudentName}_${parsedContent.notebookFilename || "notebook.ipynb"}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast.success("Downloaded student Jupyter notebook (.ipynb)");
  };

  return (
    <div className="space-y-5 relative">
      {/* Visual Updating Overlay when reloading */}
      {isReloading && typeof document !== "undefined" && createPortal(
        <div className="fixed inset-0 z-[9999] bg-slate-950/50 backdrop-blur-sm flex items-center justify-center w-screen h-screen">
          <div className="bg-white p-5 rounded-2xl shadow-2xl border border-slate-200 flex items-center gap-3 text-sm font-semibold text-brand-dark animate-pulse">
            <i className="fas fa-circle-notch fa-spin text-brand-teal text-lg"></i>
            <span>Updating submissions list...</span>
          </div>
        </div>,
        document.body
      )}

      {/* Top Header Metrics Row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white p-4 rounded-xl border border-slate-200/90 shadow-2xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-mono uppercase tracking-wider font-bold text-slate-400">
              Total Submissions
            </p>
            <p className="text-2xl font-bold text-brand-dark mt-0.5">
              {totalSubmissions}
            </p>
          </div>
          <div className="w-10 h-10 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center text-sm font-bold">
            <i className="fas fa-inbox"></i>
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200/90 shadow-2xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-mono uppercase tracking-wider font-bold text-amber-600">
              Pending Review
            </p>
            <p className="text-2xl font-bold text-amber-600 mt-0.5">
              {pendingCount}
            </p>
          </div>
          <div className="w-10 h-10 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center text-sm font-bold">
            <i className="fas fa-clock"></i>
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200/90 shadow-2xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-mono uppercase tracking-wider font-bold text-emerald-600">
              Evaluated & Graded
            </p>
            <p className="text-2xl font-bold text-emerald-600 mt-0.5">
              {gradedCount}
            </p>
          </div>
          <div className="w-10 h-10 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center text-sm font-bold">
            <i className="fas fa-check-circle"></i>
          </div>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="bg-white p-4 rounded-xl border border-slate-200/90 shadow-2xs flex flex-wrap items-center justify-between gap-3">
        {/* Status Filter Tabs */}
        <div className="inline-flex items-center bg-slate-100 p-1 rounded-lg">
          <button
            type="button"
            onClick={() => setStatusFilter("ALL")}
            className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
              statusFilter === "ALL"
                ? "bg-white text-brand-dark shadow-2xs font-bold"
                : "text-slate-600 hover:text-brand-dark"
            }`}
          >
            All ({totalSubmissions})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter("PENDING")}
            className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors flex items-center gap-1.5 ${
              statusFilter === "PENDING"
                ? "bg-white text-amber-600 shadow-2xs font-bold"
                : "text-slate-600 hover:text-amber-600"
            }`}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
            Pending ({pendingCount})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter("GRADED")}
            className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors flex items-center gap-1.5 ${
              statusFilter === "GRADED"
                ? "bg-white text-emerald-600 shadow-2xs font-bold"
                : "text-slate-600 hover:text-emerald-600"
            }`}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
            Graded ({gradedCount})
          </button>
        </div>

        {/* Search & Refresh Actions */}
        <div className="flex items-center gap-2 flex-1 max-w-md">
          <div className="relative flex-1">
            <i className="fas fa-search absolute left-3 top-2.5 text-xs text-slate-400"></i>
            <input
              type="text"
              placeholder="Search student, email, module, or lab..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 outline-none focus:bg-white focus:border-brand-teal transition-all"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery("")}
                className="absolute right-2.5 top-2 text-xs text-slate-400 hover:text-slate-600"
              >
                <i className="fas fa-times"></i>
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              setIsReloading(true);
              window.location.reload();
            }}
            disabled={isReloading}
            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 hover:text-brand-dark transition-colors flex items-center gap-1.5 shrink-0 shadow-2xs"
            title="Reload Submissions"
          >
            <i className={`fas fa-sync-alt ${isReloading ? "fa-spin text-brand-teal" : "text-slate-400"} text-xs`}></i>
            <span className="hidden sm:inline">Refresh</span>
          </button>
        </div>
      </div>

      {/* Submissions Table */}
      <div className="bg-white border border-slate-200/90 rounded-xl shadow-2xs overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-slate-500 font-bold uppercase text-[11px] font-mono border-b border-slate-200">
            <tr>
              <th className="p-4">Student</th>
              <th className="p-4">Assignment / Lab</th>
              <th className="p-4">Submitted</th>
              <th className="p-4">Autograder Snapshot</th>
              <th className="p-4">Review Status</th>
              <th className="p-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filteredSubmissions.map((sub) => {
              const subParsed = parseSubmissionContent(sub.content || "");
              return (
                <tr
                  key={sub.id}
                  className="hover:bg-slate-50/70 transition-colors group"
                >
                  <td className="p-4">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-full bg-brand-teal/10 text-brand-teal flex items-center justify-center font-bold text-xs uppercase">
                        {sub.user?.name ? sub.user.name.charAt(0) : "S"}
                      </div>
                      <div>
                        <div className="font-bold text-sm text-brand-dark">
                          {sub.user?.name || "Student"}
                        </div>
                        <div className="text-xs text-slate-400 font-mono">
                          {sub.user?.email || "No email"}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="p-4">
                    {(sub.assignment?.lesson?.module?.title || sub.assignment?.lesson?.title) && (
                      <div className="text-[10px] text-slate-400 font-medium mb-0.5">
                        {sub.assignment?.lesson?.module?.title ? `${sub.assignment.lesson.module.title} • ` : ""}
                        {sub.assignment?.lesson?.title || ""}
                      </div>
                    )}
                    <div className="font-semibold text-xs text-slate-800">
                      {sub.assignment?.title || "Course Lab / Project"}
                    </div>
                    {subParsed.isJupyter && (
                      <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-sky-50 text-sky-700 font-mono text-[9px] font-bold border border-sky-200/70">
                        Jupyter Lab .ipynb
                      </span>
                    )}
                  </td>
                  <td className="p-4 text-xs font-mono text-slate-500">
                    {new Date(sub.submittedAt).toLocaleDateString(undefined, {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                    })}
                  </td>
                  <td className="p-4">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {subParsed.autograderBadge ? (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-mono text-[11px] font-bold border border-emerald-200 inline-flex items-center gap-1">
                          <i className="fas fa-robot text-[10px]"></i>
                          {subParsed.autograderBadge}
                        </span>
                      ) : (
                        <span className="text-slate-400 text-xs italic">
                          Manual Review
                        </span>
                      )}
                      {subParsed.totalFigures > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-mono text-[10px] font-bold border border-indigo-200 inline-flex items-center gap-1">
                          <i className="fas fa-chart-line text-[9px]"></i>
                          {subParsed.totalFigures}{" "}
                          {subParsed.totalFigures === 1 ? "plot" : "plots"}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="p-4">
                    <div className="flex items-center gap-1.5">
                      {sub.status === "PENDING" ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase inline-flex items-center gap-1 bg-amber-50 text-amber-700 border border-amber-200">
                          <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
                          {sub.feedback ? "Needs Review (Revised)" : "Needs Review"}
                        </span>
                      ) : sub.feedback?.includes("Approved & Passed") || (sub.status === "GRADED" && !sub.grade?.toLowerCase().includes("needs revision") && !sub.feedback?.includes("Changes Requested (Needs Revision)")) ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase inline-flex items-center gap-1 bg-emerald-50 text-emerald-700 border border-emerald-200">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                          Graded
                        </span>
                      ) : sub.feedback?.includes("Changes Requested") || sub.grade?.toLowerCase().includes("needs revision") ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase inline-flex items-center gap-1 bg-amber-50 text-amber-800 border border-amber-300">
                          <i className="fas fa-undo text-[9px] text-amber-600"></i>
                          Revision Requested
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase inline-flex items-center gap-1 bg-emerald-50 text-emerald-700 border border-emerald-200">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                          Graded
                        </span>
                      )}
                      {sub.grade && (
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[10px] font-bold">
                          {sub.grade}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="p-4 text-right">
                    <button
                      onClick={() => handleOpenReview(sub)}
                      className="px-3 py-1.5 rounded-lg bg-brand-teal hover:bg-[#006066] text-white font-bold text-xs shadow-2xs transition-colors inline-flex items-center gap-1.5"
                    >
                      <i
                        className={`fas ${
                          sub.status === "GRADED" ? "fa-edit" : "fa-feather"
                        } text-[10px]`}
                      ></i>
                      <span>
                        {sub.status === "GRADED" ? "Edit Grade" : "Review & Grade"}
                      </span>
                    </button>
                  </td>
                </tr>
              );
            })}
            {filteredSubmissions.length === 0 && (
              <tr>
                <td
                  colSpan={6}
                  className="p-16 text-center text-slate-400 space-y-2"
                >
                  <i className="fas fa-folder-open text-3xl text-slate-300"></i>
                  <p className="text-sm font-medium">No matching submissions found</p>
                  <p className="text-xs text-slate-400">
                    Try adjusting your status filter or search keywords.
                  </p>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Side-by-Side Industry Grading Station Modal */}
      {activeSubmission && (
        <Modal
          isOpen={!!activeSubmission}
          onClose={() => setActiveSubmission(null)}
          title={`Evaluating Submission: ${activeSubmission.user?.name || "Student"}`}
          maxWidth="max-w-6xl"
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 -mt-1">
            {/* LEFT COLUMN: Student Work Inspector (7 Cols) */}
            <div className="lg:col-span-7 space-y-4">
              {/* Submission Header Card */}
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h4 className="font-bold text-sm text-brand-dark">
                    {activeSubmission.assignment?.title || "Lab Submission"}
                  </h4>
                  <p className="text-xs text-slate-500 font-mono mt-0.5">
                    Submitted:{" "}
                    {new Date(activeSubmission.submittedAt).toLocaleString()}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {parsedContent?.autograderBadge && (
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 font-mono text-xs font-bold flex items-center gap-1.5 border border-emerald-300/80">
                      <i className="fas fa-robot text-xs"></i>
                      {parsedContent.autograderBadge}
                    </span>
                  )}

                  {parsedContent && parsedContent.totalFigures > 0 && (
                    <span className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 font-mono text-xs font-bold flex items-center gap-1.5 border border-indigo-200">
                      <i className="fas fa-chart-line text-xs"></i>
                      {parsedContent.totalFigures}{" "}
                      {parsedContent.totalFigures === 1 ? "Plot" : "Plots"}
                    </span>
                  )}

                  {parsedContent?.isJupyter && (
                    <button
                      type="button"
                      onClick={handleExportNotebook}
                      className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:border-slate-300 text-slate-700 hover:text-slate-900 text-xs font-bold inline-flex items-center gap-1.5 transition-colors shadow-2xs"
                      title="Download complete student notebook as standard .ipynb"
                    >
                      <i className="fas fa-book text-amber-600 text-[11px]"></i>
                      <span>Export .ipynb</span>
                    </button>
                  )}

                  {(activeSubmission.fileUrl || parsedContent?.attachedFileUrl) && (
                    <a
                      href={activeSubmission.fileUrl || parsedContent?.attachedFileUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-2.5 py-1 rounded-lg bg-sky-50 border border-sky-200 text-sky-700 hover:bg-sky-100 text-xs font-bold inline-flex items-center gap-1.5 transition-colors shadow-2xs"
                    >
                      <i className="fas fa-paperclip text-[10px]"></i>
                      <span>Attached File</span>
                    </a>
                  )}
                </div>
              </div>

              {/* Supplementary File Attachment Banner (if present) */}
              {(activeSubmission.fileUrl || parsedContent?.attachedFileUrl) && (
                <div className="p-3 rounded-xl border border-sky-200 bg-sky-50/70 flex items-center justify-between gap-3 shadow-2xs">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-sky-600 text-white flex items-center justify-center text-xs shrink-0 shadow-2xs">
                      <i className="fas fa-paperclip"></i>
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-800">
                        Supplementary File Attachment
                      </p>
                      <p className="text-[11px] text-slate-500 font-mono truncate max-w-sm">
                        {(activeSubmission.fileUrl || parsedContent?.attachedFileUrl)?.split("/").pop()}
                      </p>
                    </div>
                  </div>
                  <a
                    href={activeSubmission.fileUrl || parsedContent?.attachedFileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-1.5 rounded-lg bg-white border border-sky-300 text-sky-800 hover:bg-sky-100 text-xs font-bold inline-flex items-center gap-1.5 shadow-2xs transition-colors shrink-0"
                  >
                    <i className="fas fa-external-link-alt text-[10px]"></i>
                    <span>Open Attachment</span>
                  </a>
                </div>
              )}

              {/* View Switcher Tabs */}
              <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveLeftTab("rendered")}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors ${
                      activeLeftTab === "rendered"
                        ? "bg-brand-teal/10 text-brand-teal border border-brand-teal/30"
                        : "text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    <i className="fas fa-book-open mr-1.5 text-[10px]"></i>
                    Interactive Cell Inspector
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveLeftTab("raw")}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors ${
                      activeLeftTab === "raw"
                        ? "bg-brand-teal/10 text-brand-teal border border-brand-teal/30"
                        : "text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    <i className="fas fa-code mr-1.5 text-[10px]"></i>
                    Raw Code View
                  </button>
                </div>
                <span className="text-[11px] font-mono text-slate-400">
                  {parsedContent?.isJupyter
                    ? "Parsed Jupyter Notebook (.ipynb)"
                    : "Plaintext / Code Submission"}
                </span>
              </div>

              {/* Rendered Cell Inspector */}
              {activeLeftTab === "rendered" ? (
                <div className="space-y-3.5 max-h-[520px] overflow-y-auto pr-1">
                  {parsedContent?.isJupyter && parsedContent.cells.length > 0 ? (
                    parsedContent.cells.map((cell: any, cIdx: number) => {
                      if (cell.type === "markdown") {
                        return (
                          <div
                            key={cIdx}
                            className="p-3.5 bg-amber-50/60 rounded-xl border border-amber-200/80 text-xs text-slate-800 font-medium space-y-1.5"
                          >
                            <span className="font-mono text-[10px] font-bold uppercase text-amber-800 flex items-center gap-1.5">
                              <i className="fas fa-paragraph text-amber-600"></i>
                              Markdown Documentation
                            </span>
                            <div className="leading-relaxed">
                              <RichMarkdownContent content={cell.content || ""} />
                            </div>
                          </div>
                        );
                      }

                      if (cell.type === "code") {
                        return (
                          <div
                            key={cIdx}
                            className="rounded-xl border border-slate-800 bg-[#1e1e1e] overflow-hidden shadow-xs"
                          >
                            {/* Code Cell Header */}
                            <div className="px-3 py-1.5 bg-[#2d2d2d] border-b border-slate-700/80 flex items-center justify-between text-slate-400 font-mono text-[11px]">
                              <span className="text-sky-400 font-bold">
                                In [{cell.cellNum}]:
                              </span>
                              <div className="flex items-center gap-2">
                                {cell.images && cell.images.length > 0 && (
                                  <span className="text-[10px] font-semibold text-emerald-400 flex items-center gap-1">
                                    <i className="fas fa-chart-line text-[9px]"></i>
                                    {cell.images.length === 1
                                      ? "1 plot"
                                      : `${cell.images.length} plots`}
                                  </span>
                                )}
                                <span className="text-[10px] text-slate-400">
                                  Python 3
                                </span>
                              </div>
                            </div>

                            {/* Code Cell Body */}
                            <pre className="p-3 font-mono text-xs text-slate-200 overflow-x-auto whitespace-pre-wrap leading-relaxed">
                              {cell.code}
                            </pre>

                            {/* Captured Cell Output (Stdout / Result) */}
                            {cell.output && (
                              <div className="bg-[#252526] border-t border-slate-700/80 p-3 font-mono text-xs text-emerald-400/90 whitespace-pre-wrap overflow-x-auto">
                                <span className="text-[10px] font-bold text-slate-400 uppercase block mb-1 select-none">
                                  Out [{cell.cellNum}]:
                                </span>
                                {cell.output}
                              </div>
                            )}

                            {/* Stderr / Warnings */}
                            {cell.stderr && (
                              <div className="bg-[#2a241e] border-t border-amber-900/60 p-3 font-mono text-xs text-amber-300/90 whitespace-pre-wrap overflow-x-auto">
                                <span className="text-[10px] font-bold text-amber-500 uppercase block mb-1 select-none">
                                  Stderr:
                                </span>
                                {cell.stderr}
                              </div>
                            )}

                            {/* Python Error Traceback */}
                            {cell.error && (
                              <div className="bg-[#2a1b1e] border-t border-rose-950 p-3 font-mono text-xs text-rose-300 whitespace-pre-wrap overflow-x-auto">
                                <span className="text-[10px] font-bold text-rose-500 uppercase block mb-1 select-none">
                                  Python Exception Traceback:
                                </span>
                                {cell.error === "PythonError"
                                  ? "PythonError: An error occurred during student execution."
                                  : cell.error}
                              </div>
                            )}

                            {/* Captured DataFrame HTML Table */}
                            {cell.html && (
                              <div className="bg-white border-t border-slate-200 p-3 overflow-x-auto text-slate-900">
                                <span className="text-[10px] font-bold font-mono text-slate-600 uppercase block mb-1.5 select-none flex items-center gap-1">
                                  <i className="fas fa-table text-brand-teal"></i>
                                  DataFrame Output
                                </span>
                                <div
                                  className="ts-dataframe-container text-xs overflow-x-auto"
                                  dangerouslySetInnerHTML={{ __html: sanitizeNotebookHtml(cell.html) }}
                                />
                              </div>
                            )}

                            {/* Matplotlib / Seaborn Rendered Inline Figures */}
                            {cell.images && cell.images.length > 0 && (
                              <div className="bg-[#18181b] border-t border-slate-700/90 p-3.5 space-y-3">
                                <div className="flex items-center justify-between text-xs font-mono text-slate-300">
                                  <span className="flex items-center gap-1.5 font-bold text-emerald-400">
                                    <i className="fas fa-chart-line"></i>
                                    {cell.images.length === 1
                                      ? "1 Rendered Plot"
                                      : `${cell.images.length} Rendered Plots`}
                                  </span>
                                  <span className="text-[10px] text-slate-400 font-sans">
                                    Matplotlib / Seaborn
                                  </span>
                                </div>
                                <div className="space-y-3">
                                  {cell.images.map((b64: string, imgIdx: number) => {
                                    const imgSrc = b64.startsWith("data:")
                                      ? b64
                                      : `data:image/png;base64,${b64}`;
                                    return (
                                      <div
                                        key={imgIdx}
                                        className="p-3 bg-white rounded-xl border border-slate-200 shadow-2xs space-y-2"
                                      >
                                        <div className="flex items-center justify-between">
                                          <span className="text-[11px] font-semibold text-slate-700 font-mono flex items-center gap-1.5">
                                            <i className="fas fa-image text-brand-teal"></i>
                                            Figure [{imgIdx + 1}]
                                          </span>
                                          <div className="flex items-center gap-2">
                                            <a
                                              href={imgSrc}
                                              target="_blank"
                                              rel="noopener noreferrer"
                                              className="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors inline-flex items-center gap-1"
                                              title="Open full size in new tab"
                                            >
                                              <i className="fas fa-external-link-alt text-[9px]"></i>
                                              <span>View Full</span>
                                            </a>
                                            <a
                                              href={imgSrc}
                                              download={`submission_cell_${cell.cellNum}_fig_${imgIdx + 1}.png`}
                                              className="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors inline-flex items-center gap-1"
                                              title="Download figure PNG"
                                            >
                                              <i className="fas fa-download text-[9px]"></i>
                                              <span>Save</span>
                                            </a>
                                          </div>
                                        </div>
                                        <div className="bg-slate-50/60 rounded-lg p-2.5 flex items-center justify-center overflow-hidden border border-slate-100">
                                          <img
                                            src={imgSrc}
                                            alt={`Figure ${imgIdx + 1} from Cell ${cell.cellNum}`}
                                            className="max-h-96 w-auto object-contain rounded select-text"
                                          />
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      }

                      return (
                        <div
                          key={cIdx}
                          className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs font-mono text-slate-700 whitespace-pre-wrap"
                        >
                          {cell.content}
                        </div>
                      );
                    })
                  ) : (
                    <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 font-mono text-xs text-slate-800 whitespace-pre-line leading-relaxed max-h-[460px] overflow-y-auto">
                      {activeSubmission.content || "(No text content submitted)"}
                    </div>
                  )}
                </div>
              ) : (
                /* Raw View */
                <pre className="p-4 bg-[#1e1e1e] text-slate-200 rounded-xl border border-slate-800 font-mono text-xs whitespace-pre-wrap overflow-x-auto max-h-[500px]">
                  {parsedContent?.structuredData
                    ? JSON.stringify(parsedContent.structuredData, null, 2)
                    : activeSubmission.content}
                </pre>
              )}
            </div>

            {/* RIGHT COLUMN: Rubric & Feedback Station (5 Cols) */}
            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-4 space-y-4 shadow-xs">
              <form onSubmit={handleSaveGrade} className="space-y-4">
                {/* Rubric Header with Presets */}
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <h4 className="font-bold text-xs uppercase font-mono tracking-wider text-slate-600 flex items-center gap-1.5">
                    <i className="fas fa-sliders text-brand-teal"></i>
                    <span>Industry 4-Part Rubric</span>
                  </h4>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => applyPreset("exemplary")}
                      className="px-2 py-0.5 rounded bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-[10px] font-bold font-mono transition-colors"
                      title="Set scores to Exemplary (~95%)"
                    >
                      🌟 95%
                    </button>
                    <button
                      type="button"
                      onClick={() => applyPreset("standards")}
                      className="px-2 py-0.5 rounded bg-sky-50 hover:bg-sky-100 text-sky-700 text-[10px] font-bold font-mono transition-colors"
                      title="Set scores to Meets Expectations (~85%)"
                    >
                      ✅ 85%
                    </button>
                    <button
                      type="button"
                      onClick={() => applyPreset("revision")}
                      className="px-2 py-0.5 rounded bg-amber-50 hover:bg-amber-100 text-amber-700 text-[10px] font-bold font-mono transition-colors"
                      title="Set scores to Needs Revision (~65%)"
                    >
                      🔄 65%
                    </button>
                  </div>
                </div>

                {/* Rubric Sliders / Counters */}
                <div className="space-y-3 bg-slate-50/70 p-3 rounded-xl border border-slate-200/80 text-xs">
                  {/* Dimension 1: Functionality */}
                  <div>
                    <div className="flex justify-between items-center mb-1">
                      <span className="font-bold text-slate-700">
                        1. Functionality & Logic
                      </span>
                      <span className="font-mono font-bold text-brand-teal">
                        {rubricScores.functionality} / 40 pts
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={40}
                      value={rubricScores.functionality}
                      onChange={(e) =>
                        setRubricScores({
                          ...rubricScores,
                          functionality: parseInt(e.target.value) || 0,
                        })
                      }
                      className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-brand-teal"
                    />
                  </div>

                  {/* Dimension 2: Code Quality */}
                  <div>
                    <div className="flex justify-between items-center mb-1">
                      <span className="font-bold text-slate-700">
                        2. Code Quality & Standards
                      </span>
                      <span className="font-mono font-bold text-brand-teal">
                        {rubricScores.quality} / 25 pts
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={25}
                      value={rubricScores.quality}
                      onChange={(e) =>
                        setRubricScores({
                          ...rubricScores,
                          quality: parseInt(e.target.value) || 0,
                        })
                      }
                      className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-brand-teal"
                    />
                  </div>

                  {/* Dimension 3: Insights & Interpretation */}
                  <div>
                    <div className="flex justify-between items-center mb-1">
                      <span className="font-bold text-slate-700">
                        3. Data Insights & Charts
                      </span>
                      <span className="font-mono font-bold text-brand-teal">
                        {rubricScores.insights} / 20 pts
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={20}
                      value={rubricScores.insights}
                      onChange={(e) =>
                        setRubricScores({
                          ...rubricScores,
                          insights: parseInt(e.target.value) || 0,
                        })
                      }
                      className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-brand-teal"
                    />
                  </div>

                  {/* Dimension 4: Documentation & Structure */}
                  <div>
                    <div className="flex justify-between items-center mb-1">
                      <span className="font-bold text-slate-700">
                        4. Documentation & PEP 8
                      </span>
                      <span className="font-mono font-bold text-brand-teal">
                        {rubricScores.documentation} / 15 pts
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={15}
                      value={rubricScores.documentation}
                      onChange={(e) =>
                        setRubricScores({
                          ...rubricScores,
                          documentation: parseInt(e.target.value) || 0,
                        })
                      }
                      className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-brand-teal"
                    />
                  </div>

                  {/* Total Rubric Summary Banner */}
                  <div className="pt-2 border-t border-slate-200 flex items-center justify-between">
                    <span className="font-bold text-slate-800 text-xs">
                      Calculated Grade:
                    </span>
                    <span className="font-mono text-sm font-bold text-brand-dark bg-white px-2 py-0.5 rounded border border-slate-200">
                      {totalRubricScore}/100 • {getLetterGrade(totalRubricScore)}
                    </span>
                  </div>
                </div>

                {/* Review Decision Pills */}
                <div>
                  <label className="block text-[11px] font-mono font-bold uppercase text-slate-500 mb-1.5">
                    Review Status Outcome
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setReviewDecision("APPROVED")}
                      className={`py-1.5 px-3 rounded-lg text-xs font-semibold border flex items-center justify-center gap-1.5 transition-all ${
                        reviewDecision === "APPROVED"
                          ? "bg-emerald-50 border-emerald-500 text-emerald-800 ring-2 ring-emerald-500/20 font-bold"
                          : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50"
                      }`}
                    >
                      <i className="fas fa-check-circle text-emerald-600"></i>
                      <span>Approve & Pass</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setReviewDecision("REVISION")}
                      className={`py-1.5 px-3 rounded-lg text-xs font-semibold border flex items-center justify-center gap-1.5 transition-all ${
                        reviewDecision === "REVISION"
                          ? "bg-amber-50 border-amber-500 text-amber-800 ring-2 ring-amber-500/20 font-bold"
                          : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50"
                      }`}
                    >
                      <i className="fas fa-undo text-amber-600"></i>
                      <span>Request Revision</span>
                    </button>
                  </div>
                </div>

                {/* Praise, Prompt, Polish Feedback Framework */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="block text-[11px] font-mono font-bold uppercase text-slate-500">
                      Socratic Feedback (Praise, Prompt, Polish)
                    </label>
                  </div>

                  {/* 1. Praise */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-bold text-slate-700 flex items-center gap-1">
                        <span>🌟 Praise</span>
                        <span className="text-[10px] text-slate-400 font-normal">
                          (What was done well)
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          handleAppendChip(
                            setFeedbackPraise,
                            "Excellent clean implementation of the core Pandas pipeline!"
                          )
                        }
                        className="text-[10px] font-mono text-brand-teal hover:underline"
                      >
                        + Quick praise
                      </button>
                    </div>
                    <textarea
                      rows={2}
                      value={feedbackPraise}
                      onChange={(e) => setFeedbackPraise(e.target.value)}
                      placeholder="e.g. Great work loading the dataset and creating clean Seaborn plots..."
                      className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-xs outline-none focus:bg-white focus:border-brand-teal resize-none text-slate-800"
                    />
                  </div>

                  {/* 2. Prompt */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-bold text-slate-700 flex items-center gap-1">
                        <span>💡 Prompt</span>
                        <span className="text-[10px] text-slate-400 font-normal">
                          (Socratic inquiry)
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          handleAppendChip(
                            setFeedbackPrompt,
                            "How would your function handle unexpected NaN or infinite values?"
                          )
                        }
                        className="text-[10px] font-mono text-brand-teal hover:underline"
                      >
                        + Edge case check
                      </button>
                    </div>
                    <textarea
                      rows={2}
                      value={feedbackPrompt}
                      onChange={(e) => setFeedbackPrompt(e.target.value)}
                      placeholder="e.g. Notice how row 14 had null values. How would you handle outliers?"
                      className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-xs outline-none focus:bg-white focus:border-brand-teal resize-none text-slate-800"
                    />
                  </div>

                  {/* 3. Polish */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-bold text-slate-700 flex items-center gap-1">
                        <span>🎯 Polish</span>
                        <span className="text-[10px] text-slate-400 font-normal">
                          (Actionable next step)
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          handleAppendChip(
                            setFeedbackPolish,
                            "Try replacing row-by-row iteration with vectorized Pandas operations."
                          )
                        }
                        className="text-[10px] font-mono text-brand-teal hover:underline"
                      >
                        + Vectorization tip
                      </button>
                    </div>
                    <textarea
                      rows={2}
                      value={feedbackPolish}
                      onChange={(e) => setFeedbackPolish(e.target.value)}
                      placeholder="e.g. Refactor this block to use .apply() for 10x faster execution."
                      className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-xs outline-none focus:bg-white focus:border-brand-teal resize-none text-slate-800"
                    />
                  </div>
                </div>

                {/* Final Submission Buttons */}
                <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setActiveSubmission(null)}
                    className="flex-1 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg border border-slate-200 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="flex-1 py-2 bg-brand-teal hover:bg-[#006066] text-white text-xs font-bold rounded-lg shadow-sm transition-all disabled:opacity-50 flex items-center justify-center gap-1.5"
                  >
                    <i
                      className={`fas ${
                        isSubmitting ? "fa-circle-notch fa-spin" : "fa-check"
                      } text-xs`}
                    ></i>
                    <span>
                      {isSubmitting ? "Saving..." : "Submit Evaluation"}
                    </span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        </Modal>
      )}

      {/* Scoped CSS for Pandas DataFrame tables in the inspector */}
      <style jsx global>{`
        .ts-dataframe-container table {
          width: 100%;
          border-collapse: collapse;
          font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
          font-size: 11px;
        }
        .ts-dataframe-container th {
          background-color: #f8fafc;
          color: #1e293b;
          font-weight: 700;
          padding: 6px 10px;
          border: 1px solid #e2e8f0;
          text-align: left;
          white-space: nowrap;
        }
        .ts-dataframe-container td {
          padding: 5px 10px;
          border: 1px solid #e2e8f0;
          color: #334155;
          white-space: nowrap;
        }
        .ts-dataframe-container tr:nth-child(even) {
          background-color: #f8fafc;
        }
      `}</style>
    </div>
  );
}

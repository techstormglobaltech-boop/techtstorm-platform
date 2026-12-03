"use client";
import { useState, useMemo, useRef, useEffect, useCallback } from "react";
import Image from "next/image";
import Link from "next/link";
import { updateCourseDetails, updateLesson } from "@/app/actions/course-edit";
import { useRouter } from "next/navigation";
import CurriculumEditor from "@/components/mentor/CurriculumEditor";
import CourseEditorTourOverlay, {
  MENTOR_TOUR_STORAGE_KEY,
  CourseTourStep,
} from "./CourseEditorTourOverlay";
import {
  isJupyterLabLesson,
  parseJupyterLabConfig,
  JupyterLabConfig,
  JupyterMountedFile,
  getMountedFilesList,
  getFileVirtualPath,
  getPythonLoadSnippet,
} from "@/lib/jupyter-types";
import toast from "react-hot-toast";

interface CourseEditorProps {
  course: any;
}

type StudioTab =
  | "details"
  | "curriculum"
  | "datasets"
  | "grading"
  | "settings";

export default function CourseEditor({ course }: CourseEditorProps) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<StudioTab>("curriculum");
  const [jumpToLessonId, setJumpToLessonId] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [isRightSidebarOpen, setIsRightSidebarOpen] = useState(false);
  const [isTourOpen, setIsTourOpen] = useState(false);
  const [collapsedCards, setCollapsedCards] = useState<{
    thumbnail?: boolean;
    infra?: boolean;
    readiness?: boolean;
  }>({});
  const csvUploadRef = useRef<HTMLInputElement | null>(null);

  // Auto-launch the mentor studio walkthrough on first visit
  useEffect(() => {
    try {
      const seen = localStorage.getItem(MENTOR_TOUR_STORAGE_KEY);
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

  const handlePrepareTourStep = useCallback((step: CourseTourStep) => {
    if (step.prepareState?.activeTab) {
      setActiveTab(step.prepareState.activeTab);
    }
    if (typeof step.prepareState?.isRightSidebarOpen === "boolean") {
      setIsRightSidebarOpen(step.prepareState.isRightSidebarOpen);
    }
  }, []);

  // Core Course Form State
  const [formData, setFormData] = useState({
    title: course.title || "",
    description: course.description || "",
    price: course.price ?? 0,
    category: course.category || "Data Science",
    image: course.image || "",
    status: course.status || "DRAFT",
  });

  // Studio Pedagogical Metadata
  const [difficulty, setDifficulty] = useState<
    "Beginner" | "Intermediate" | "Advanced" | "All Levels"
  >("Beginner");
  const [tagline, setTagline] = useState("");
  const [outcomes, setOutcomes] = useState<string[]>([]);
  const [newOutcome, setNewOutcome] = useState("");

  // Extract all lessons & Jupyter labs across modules
  const allLessons = useMemo(() => {
    const list: any[] = [];
    (course.modules || []).forEach((mod: any, mIdx: number) => {
      (mod.lessons || []).forEach((les: any, lIdx: number) => {
        list.push({
          ...les,
          moduleTitle: mod.title,
          moduleIndex: mIdx + 1,
          lessonIndex: lIdx + 1,
        });
      });
    });
    return list;
  }, [course.modules]);

  const labLessons = useMemo(
    () => allLessons.filter((l) => isJupyterLabLesson(l)),
    [allLessons]
  );

  const [selectedLabId, setSelectedLabId] = useState<string>(
    () => labLessons[0]?.id || allLessons[0]?.id || ""
  );

  const selectedLabLesson = useMemo(
    () =>
      labLessons.find((l) => l.id === selectedLabId) ||
      labLessons[0] ||
      allLessons[0] ||
      null,
    [labLessons, allLessons, selectedLabId]
  );

  const selectedLabConfig: JupyterLabConfig | null = useMemo(
    () => (selectedLabLesson ? parseJupyterLabConfig(selectedLabLesson) : null),
    [selectedLabLesson]
  );

  // Readiness Checklist Calculation
  const readinessChecks = useMemo(() => {
    const checks = [
      {
        label: "Course title & overview authored",
        done: Boolean(formData.title?.trim() && formData.description?.trim()),
      },
      {
        label: "Thumbnail uploaded (16:9 HD)",
        done: Boolean(formData.image),
      },
      {
        label: "Primary category & difficulty tagged",
        done: Boolean(formData.category),
      },
      {
        label: `Curriculum & ${labLessons.length} Jupyter Lab(s) configured`,
        done: (course.modules?.length || 0) > 0 && allLessons.length > 0,
      },
      {
        label: "Course pricing & access rules finalized",
        done: formData.price !== "" && formData.price !== null,
      },
    ];
    const completed = checks.filter((c) => c.done).length;
    const pct = Math.round((completed / checks.length) * 100);
    return { checks, pct };
  }, [formData, course.modules, allLessons.length, labLessons.length]);

  const totalAutograderChecks = useMemo(() => {
    return labLessons.reduce((sum, l) => {
      const cfg = parseJupyterLabConfig(l);
      return sum + (cfg.autograderTests?.length || 0);
    }, 0);
  }, [labLessons]);

  const handleSave = async (e?: React.FormEvent, overrideStatus?: string) => {
    if (e) e.preventDefault();
    setIsSaving(true);
    const payload = {
      ...formData,
      price: Number(formData.price) || 0,
      ...(overrideStatus ? { status: overrideStatus } : {}),
    };
    const result = await updateCourseDetails(course.id, payload);
    setIsSaving(false);

    if (result.success) {
      if (overrideStatus) {
        setFormData((prev) => ({ ...prev, status: overrideStatus }));
      }
      toast.success(
        overrideStatus === "PUBLISHED"
          ? "Course published to catalog!"
          : "Course changes saved!"
      );
      router.refresh();
    } else {
      toast.error("Failed to save changes.");
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files?.[0]) return;

    setUploading(true);
    const file = e.target.files[0];
    const uploadData = new FormData();
    uploadData.append("file", file);

    try {
      const res = await fetch("/api/upload", {
        method: "POST",
        body: uploadData,
      });
      const data = await res.json();
      if (data.success) {
        setFormData((prev) => ({ ...prev, image: data.url }));
        toast.success("Thumbnail uploaded!");
      } else {
        toast.error("Upload failed");
      }
    } catch (err) {
      toast.error("Error uploading image");
    } finally {
      setUploading(false);
    }
  };

  const handleSaveLabConfig = async (
    lesson: any,
    updatedConfig: JupyterLabConfig,
    successMsg = "Lab configuration synced with Learn Experience!"
  ) => {
    setIsSaving(true);
    const res = await updateLesson(
      lesson.id,
      {
        title: lesson.title,
        description: lesson.description || "",
        textContent: JSON.stringify(updatedConfig),
      },
      course.id
    );
    setIsSaving(false);
    if (res.success) {
      toast.success(successMsg);
      router.refresh();
    } else {
      toast.error("Failed to update lab configuration");
    }
  };

  // Parse CSV rows for Dataset Preview Table in Tab 3
  const parsedDatasetPreview = useMemo(() => {
    const csv = selectedLabConfig?.dataset?.csvContent || "";
    const lines = csv
      .trim()
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return { headers: [], rows: [], dtypes: [] };
    const headers = lines[0].split(",").map((h) => h.trim());
    const rows = lines
      .slice(1, 9)
      .map((line) => line.split(",").map((c) => c.trim()));
    const sampleRow = rows[0] || [];
    const dtypes = headers.map((_, idx) => {
      const val = sampleRow[idx] || "";
      if (val === "" || val.toLowerCase() === "nan") return "object / null";
      if (/^-?\d+$/.test(val)) return "int64";
      if (/^-?\d+\.\d+$/.test(val)) return "float64";
      return "object (str)";
    });
    return { headers, rows, dtypes, totalRows: Math.max(0, lines.length - 1) };
  }, [selectedLabConfig]);

  return (
    <div className="space-y-6">
      {/* TOP COURSE STUDIO HEADER & 5-TAB NAVIGATION CARD */}
      <div
        data-tour="studio-header-card"
        className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden"
      >
        {/* Row 1: Course Breadcrumb, Title, Status & Actions */}
        <div className="px-6 py-4 flex flex-wrap items-center justify-between gap-4 border-b border-slate-100">
          <div className="flex items-center gap-3 min-w-0 flex-wrap">
            <Link
              href="/mentor/courses"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-brand-teal transition-colors shrink-0"
            >
              <i className="fas fa-arrow-left text-[11px]"></i>
              <span>My Courses</span>
            </Link>
            <span className="text-slate-300">/</span>
            <h1 className="font-bold text-lg text-brand-dark truncate max-w-[260px] sm:max-w-md">
              {formData.title || "Untitled Course"}
            </h1>
            <span className="hidden sm:inline-flex px-2.5 py-0.5 rounded-md text-[11px] font-mono font-medium bg-slate-100 text-slate-600 border border-slate-200/70">
              ID: {course.id?.slice(0, 6).toUpperCase()}
            </span>
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                formData.status === "PUBLISHED"
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                  : "bg-slate-100 text-slate-600 border-slate-200"
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  formData.status === "PUBLISHED"
                    ? "bg-emerald-600"
                    : "bg-slate-400"
                }`}
              ></span>
              <span>
                {formData.status === "PUBLISHED" ? "Published" : "Draft"}
              </span>
            </span>
          </div>

          {/* Right: Actions */}
          <div
            data-tour="studio-top-actions"
            className="flex items-center gap-2.5 shrink-0"
          >
            {/* Interactive Mentor Studio Walkthrough Button */}
            <button
              type="button"
              onClick={() => setIsTourOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-brand-teal text-xs font-semibold transition-colors"
              title="Launch Mentor Studio Interactive Walkthrough"
            >
              <i className="fas fa-compass text-brand-teal text-xs"></i>
              <span className="hidden md:inline">Studio Tour</span>
            </button>

            <Link
              href={`/learn/${course.id}`}
              target="_blank"
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-brand-teal text-xs font-semibold transition-colors"
            >
              <i className="fas fa-eye text-xs text-slate-400"></i>
              <span>Preview as Learner</span>
            </Link>

            <button
              type="button"
              onClick={() => {
                setFormData({
                  title: course.title || "",
                  description: course.description || "",
                  price: course.price ?? 0,
                  category: course.category || "Data Science",
                  image: course.image || "",
                  status: course.status || "DRAFT",
                });
                toast.success("Reverted unsaved changes");
              }}
              className="hidden sm:inline-flex items-center px-3 py-2 rounded-lg text-xs font-semibold text-slate-500 hover:text-brand-dark hover:bg-slate-100 transition-colors"
            >
              Discard
            </button>

            <button
              type="button"
              onClick={() => handleSave()}
              disabled={isSaving}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-brand-teal hover:bg-[#006066] text-white text-xs font-semibold shadow-xs transition-all disabled:opacity-50"
            >
              <i
                className={`fas ${
                  isSaving ? "fa-spinner fa-spin" : "fa-check"
                } text-xs`}
              ></i>
              <span>{isSaving ? "Saving..." : "Save Changes"}</span>
            </button>
          </div>
        </div>

        {/* Row 2: 5-Tab Sub-Navigation Rail */}
        <div className="px-6 bg-slate-50/60 flex items-center justify-between gap-4 overflow-x-auto">
          <nav
            data-tour="studio-tabs-nav"
            aria-label="Course Studio Sections"
            className="flex items-center gap-6 shrink-0"
          >
            {[
              { id: "details", label: "General Details", icon: "fa-sliders" },
              {
                id: "curriculum",
                label: "Curriculum & Labs",
                badge: allLessons.length,
                icon: "fa-layer-group",
              },
              {
                id: "datasets",
                label: "Datasets & Environments",
                icon: "fa-database",
              },
              {
                id: "grading",
                label: "Grading & Rubrics",
                icon: "fa-clipboard-check",
              },
              { id: "settings", label: "Settings", icon: "fa-cog" },
            ].map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id as StudioTab)}
                  className={`py-3.5 px-1 border-b-2 text-xs md:text-sm font-semibold flex items-center gap-2 transition-colors whitespace-nowrap ${
                    isActive
                      ? "border-brand-teal text-brand-teal"
                      : "border-transparent text-slate-500 hover:text-brand-dark hover:border-slate-300"
                  }`}
                >
                  <i
                    className={`fas ${tab.icon} text-xs ${
                      isActive ? "text-brand-teal" : "text-slate-400"
                    }`}
                  ></i>
                  <span>{tab.label}</span>
                  {tab.badge !== undefined && (
                    <span
                      className={`px-1.5 py-0.5 rounded-md font-mono text-[10px] font-bold ${
                        isActive
                          ? "bg-brand-teal/10 text-brand-teal"
                          : "bg-slate-200/70 text-slate-600"
                      }`}
                    >
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Right Quick Link to Submissions & Side Panel Collapse Toggle */}
          <div className="flex items-center gap-3 text-xs text-slate-500 shrink-0 py-2">
            <Link
              href={`/mentor/courses/${course.id}/submissions`}
              className="hidden sm:inline-flex items-center gap-1.5 text-brand-teal hover:underline font-semibold"
            >
              <i className="fas fa-inbox text-xs"></i>
              <span>Student Submissions</span>
            </Link>
            <span className="hidden sm:inline text-slate-300">|</span>
            <button
              data-tour="side-panel-toggle"
              type="button"
              onClick={() => setIsRightSidebarOpen((prev) => !prev)}
              className={`px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-all ${
                isRightSidebarOpen
                  ? "bg-brand-teal/10 text-brand-teal border-brand-teal/20"
                  : "bg-white text-slate-700 border-slate-200 hover:border-brand-teal hover:text-brand-teal"
              }`}
              title="Toggle Course Thumbnail, Lab Infrastructure & Publishing Readiness side panel"
            >
              <i
                className={`fas ${
                  isRightSidebarOpen
                    ? "fa-panel-right-close fa-columns"
                    : "fa-sliders-h"
                } text-[11px]`}
              ></i>
              <span>
                {isRightSidebarOpen
                  ? "Hide Info Panel"
                  : `Course Info & Readiness (${readinessChecks.pct}%)`}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* MAIN STUDIO WORKSPACE (Full 12 Cols when side panel is collapsed, 8/4 when expanded) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT MAIN COLUMN */}
        <div
          data-tour="studio-main-col"
          className={`${
            isRightSidebarOpen ? "lg:col-span-8" : "lg:col-span-12"
          } space-y-6 transition-all`}
        >
          {/* =========================================================
              TAB 1: GENERAL DETAILS
             ========================================================= */}
          {activeTab === "details" && (
            <form onSubmit={handleSave} className="space-y-6">
              {/* Card 1: Course Identity & Nomenclature */}
              <div
                data-tour="details-identity-card"
                className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-5"
              >
                <div className="flex items-center justify-between pb-4 border-b border-slate-100">
                  <div>
                    <h2 className="text-base font-bold text-brand-dark flex items-center gap-2">
                      <i className="fas fa-pen-to-square text-brand-teal"></i>
                      <span>Course Identity &amp; Details</span>
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Primary descriptors displayed across the course catalog and learner workbench.
                    </p>
                  </div>
                </div>

                <div className="space-y-4">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-bold text-brand-dark">
                        Course Title <span className="text-red-500">*</span>
                      </label>
                      <span className="font-mono text-[10px] text-slate-400">
                        {formData.title.length}/100
                      </span>
                    </div>
                    <input
                      type="text"
                      required
                      value={formData.title}
                      onChange={(e) =>
                        setFormData({ ...formData, title: e.target.value })
                      }
                      className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-lg text-sm text-brand-dark focus:border-brand-teal focus:ring-2 focus:ring-brand-teal/10 outline-none"
                      placeholder="e.g. Data Analytics with Python"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-bold text-brand-dark">
                        Course Subtitle / Tagline
                      </label>
                      <span className="font-mono text-[10px] text-slate-400">
                        {tagline.length}/160
                      </span>
                    </div>
                    <input
                      type="text"
                      value={tagline}
                      onChange={(e) => setTagline(e.target.value)}
                      className="w-full px-3.5 py-2 bg-white border border-slate-200 rounded-lg text-xs text-brand-dark focus:border-brand-teal outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-brand-dark mb-1">
                        Primary Category
                      </label>
                      <select
                        value={formData.category}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            category: e.target.value,
                          })
                        }
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-medium text-brand-dark focus:border-brand-teal outline-none"
                      >
                        <option value="Data Science">
                          Data Science &amp; Analytics
                        </option>
                        <option value="Programming">
                          Programming &amp; Software Engineering
                        </option>
                        <option value="AI & ML">
                          Machine Learning &amp; AI
                        </option>
                        <option value="Design">Product Design</option>
                        <option value="Marketing">Digital Growth</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-brand-dark mb-1">
                        Difficulty Level
                      </label>
                      <div className="inline-flex p-1 bg-slate-100 rounded-lg border border-slate-200 gap-1 w-full">
                        {(
                          [
                            "Beginner",
                            "Intermediate",
                            "Advanced",
                            "All Levels",
                          ] as const
                        ).map((lvl) => (
                          <button
                            key={lvl}
                            type="button"
                            onClick={() => setDifficulty(lvl)}
                            className={`flex-1 py-1.5 rounded-md text-[11px] font-semibold transition-all ${
                              difficulty === lvl
                                ? "bg-white text-brand-teal shadow-2xs"
                                : "text-slate-500 hover:text-brand-dark"
                            }`}
                          >
                            {lvl}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Card 2: Curriculum Overview & Learning Objectives */}
              <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-5">
                <div className="flex items-center justify-between pb-4 border-b border-slate-100">
                  <div>
                    <h2 className="text-base font-bold text-brand-dark flex items-center gap-2">
                      <i className="fas fa-file-lines text-brand-teal"></i>
                      <span>Curriculum Overview &amp; Learning Outcomes</span>
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Rendered in the public course page and learner syllabus overview.
                    </p>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-brand-dark mb-1.5">
                    Course Description
                  </label>
                  <textarea
                    rows={5}
                    value={formData.description}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        description: e.target.value,
                      })
                    }
                    className="w-full p-3.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-brand-dark focus:bg-white focus:border-brand-teal outline-none leading-relaxed"
                    placeholder="Provide a detailed overview of what students will learn..."
                  />
                </div>

                {/* Key Learning Outcomes Builder */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-brand-dark flex items-center gap-1.5">
                      <i className="fas fa-list-check text-brand-teal"></i>
                      <span>What Learners Will Build &amp; Master</span>
                    </label>
                    <span className="font-mono text-[10px] text-slate-400">
                      {outcomes.length} outcomes
                    </span>
                  </div>

                  {outcomes.map((item, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <div className="w-7 h-7 rounded-md bg-brand-teal/10 text-brand-teal flex items-center justify-center font-mono text-xs font-bold shrink-0">
                        {String(idx + 1).padStart(2, "0")}
                      </div>
                      <input
                        type="text"
                        value={item}
                        onChange={(e) => {
                          const next = [...outcomes];
                          next[idx] = e.target.value;
                          setOutcomes(next);
                        }}
                        className="flex-1 px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-brand-dark focus:border-brand-teal outline-none"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setOutcomes(outcomes.filter((_, i) => i !== idx))
                        }
                        className="p-1.5 text-slate-400 hover:text-red-500"
                      >
                        <i className="fas fa-trash-alt text-xs"></i>
                      </button>
                    </div>
                  ))}

                  <div className="flex gap-2 pt-1">
                    <input
                      type="text"
                      value={newOutcome}
                      onChange={(e) => setNewOutcome(e.target.value)}
                      placeholder="Add a concrete learning outcome..."
                      className="flex-1 px-3 py-1.5 bg-slate-50 border border-dashed border-slate-300 rounded-lg text-xs outline-none focus:border-brand-teal"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!newOutcome.trim()) return;
                        setOutcomes([...outcomes, newOutcome.trim()]);
                        setNewOutcome("");
                      }}
                      className="px-3.5 py-1.5 rounded-lg bg-brand-teal/10 text-brand-teal text-xs font-semibold hover:bg-brand-teal hover:text-white transition-colors"
                    >
                      + Add Outcome
                    </button>
                  </div>
                </div>
              </div>

              {/* Card 3: Access & Tuition Pricing */}
              <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-5">
                <div className="flex items-center justify-between pb-4 border-b border-slate-100">
                  <div>
                    <h2 className="text-base font-bold text-brand-dark flex items-center gap-2">
                      <i className="fas fa-tag text-brand-teal"></i>
                      <span>Access Model &amp; Tuition</span>
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Configure free enrollment or paid tuition with payment reference verification.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div
                    onClick={() => setFormData({ ...formData, price: 0 })}
                    className={`p-4 rounded-xl border-2 cursor-pointer transition-all ${
                      Number(formData.price) === 0
                        ? "border-brand-teal bg-brand-teal/5"
                        : "border-slate-200 hover:border-slate-300"
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="px-2 py-0.5 bg-brand-teal text-white font-mono text-[10px] rounded font-bold">
                        FREE ACCESS
                      </span>
                      {Number(formData.price) === 0 && (
                        <i className="fas fa-check-circle text-brand-teal"></i>
                      )}
                    </div>
                    <h3 className="text-sm font-bold text-brand-dark mt-1">
                      Free / Open Academic Tier
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Instant 1-click enrollment with full access to in-browser Python 3.11 Jupyter Labs.
                    </p>
                  </div>

                  <div
                    onClick={() =>
                      setFormData({
                        ...formData,
                        price:
                          Number(formData.price) > 0 ? formData.price : 250,
                      })
                    }
                    className={`p-4 rounded-xl border-2 cursor-pointer transition-all ${
                      Number(formData.price) > 0
                        ? "border-brand-teal bg-brand-teal/5"
                        : "border-slate-200 hover:border-slate-300"
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="px-2 py-0.5 bg-amber-500/20 text-amber-800 font-mono text-[10px] rounded font-bold">
                        PAID TUITION
                      </span>
                      {Number(formData.price) > 0 && (
                        <i className="fas fa-check-circle text-brand-teal"></i>
                      )}
                    </div>
                    <h3 className="text-sm font-bold text-brand-dark mt-1">
                      Paid / Verified Cohort Access
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Requires payment reference submission and mentor approval before unlocking.
                    </p>
                  </div>
                </div>

                <div className="max-w-xs">
                  <label className="block text-xs font-bold text-brand-dark mb-1">
                    Course Price (GH₵)
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-2 text-xs font-mono text-slate-500">
                      GH₵
                    </span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={formData.price}
                      onChange={(e) =>
                        setFormData({ ...formData, price: e.target.value })
                      }
                      className="w-full pl-11 pr-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-mono font-bold text-brand-dark focus:border-brand-teal outline-none"
                    />
                  </div>
                </div>
              </div>
            </form>
          )}

          {/* =========================================================
              TAB 2: CURRICULUM & LABS
             ========================================================= */}
          {activeTab === "curriculum" && (
            <div data-tour="curriculum-builder-section" className="space-y-6">
              <CurriculumEditor
                course={course}
                initialEditingLessonId={jumpToLessonId}
              />
            </div>
          )}

          {/* =========================================================
              TAB 3: DATASETS & ENVIRONMENTS
             ========================================================= */}
          {activeTab === "datasets" && (
            <div data-tour="datasets-workspace-section" className="space-y-6">
              <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <span className="px-2 py-0.5 rounded bg-brand-teal/10 text-brand-teal font-mono text-[10px] font-bold">
                      VIRTUAL FS: /workspace/data/
                    </span>
                    <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-mono text-[10px] font-bold">
                      AUTO-MOUNTED IN PYODIDE
                    </span>
                  </div>
                  <h2 className="text-lg font-bold text-brand-dark">
                    Course Datasets &amp; Python 3.11 Runtime Environment
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Manage CSV datasets mounted into your interactive Jupyter Labs and inspect live DataFrame schemas.
                  </p>
                </div>

                {selectedLabLesson && selectedLabConfig && (
                  <div>
                    <input
                      ref={csvUploadRef}
                      type="file"
                      multiple
                      accept=".csv,.tsv,.json,.txt,.py,.sql,text/csv,application/json,text/plain"
                      className="hidden"
                      onChange={async (e) => {
                        const fileList = e.target.files;
                        if (!fileList || fileList.length === 0) return;

                        const existingFiles =
                          getMountedFilesList(selectedLabConfig);
                        const addedFiles: JupyterMountedFile[] = [];

                        for (let i = 0; i < fileList.length; i++) {
                          const file = fileList[i];
                          const content = await file.text();
                          const lines = content.trim().split("\n");
                          const isCsv =
                            file.name.endsWith(".csv") ||
                            file.name.endsWith(".tsv");
                          const cols = isCsv
                            ? lines[0]?.split(",").length || 1
                            : 1;
                          const sizeKb = Math.max(
                            0.1,
                            new Blob([content]).size / 1024
                          ).toFixed(1);

                          addedFiles.push({
                            id: `file-${Date.now()}-${i}`,
                            folderPath: file.name.endsWith(".py")
                              ? "helpers"
                              : "data",
                            filename: file.name,
                            sizeLabel: `${sizeKb} KB`,
                            rowCountLabel: isCsv
                              ? `${Math.max(
                                  0,
                                  lines.length - 1
                                )} rows • ${cols} columns`
                              : `${lines.length} lines`,
                            csvContent: content,
                          });
                        }

                        const combined = [...existingFiles, ...addedFiles];
                        const updated: JupyterLabConfig = {
                          ...selectedLabConfig,
                          datasets: combined,
                          dataset: combined[0],
                        };
                        handleSaveLabConfig(
                          selectedLabLesson,
                          updated,
                          `Mounted ${addedFiles.length} file(s) into ${selectedLabLesson.title}!`
                        );
                        e.target.value = "";
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => csvUploadRef.current?.click()}
                      className="px-4 py-2 rounded-lg bg-brand-teal hover:bg-[#006066] text-white text-xs font-semibold flex items-center gap-2 shadow-xs transition-colors"
                    >
                      <i className="fas fa-cloud-upload-alt text-[11px]"></i>
                      <span>Upload Files to Selected Lab (Multi-Select)</span>
                    </button>
                  </div>
                )}
              </div>

              {allLessons.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-3">
                  <p className="text-sm font-bold text-brand-dark">
                    No lessons or labs found in this course yet.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab("curriculum")}
                    className="px-4 py-2 rounded-lg bg-brand-teal text-white text-xs font-semibold"
                  >
                    Go to Curriculum &amp; Labs
                  </button>
                </div>
              ) : (
                <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
                    <div>
                      <label className="block text-[10px] font-mono font-bold uppercase text-slate-500 mb-1">
                        Select Lesson / Jupyter Lab to Inspect Dataset
                      </label>
                      <select
                        value={selectedLabLesson?.id || ""}
                        onChange={(e) => setSelectedLabId(e.target.value)}
                        className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-brand-dark min-w-[300px] outline-none focus:border-brand-teal"
                      >
                        {(labLessons.length > 0 ? labLessons : allLessons).map(
                          (l: any) => (
                            <option key={l.id} value={l.id}>
                              Module {l.moduleIndex}.{l.lessonIndex}: {l.title}
                            </option>
                          )
                        )}
                      </select>
                    </div>

                    {selectedLabLesson && (
                      <button
                        type="button"
                        onClick={() => {
                          setJumpToLessonId(selectedLabLesson.id);
                          setActiveTab("curriculum");
                        }}
                        className="px-3.5 py-1.5 rounded-lg bg-brand-teal/10 hover:bg-brand-teal hover:text-white text-brand-teal text-xs font-semibold transition-colors"
                      >
                        Open in Curriculum Editor →
                      </button>
                    )}
                  </div>

                  {getMountedFilesList(selectedLabConfig).length === 0 ? (
                    <div className="p-8 rounded-xl bg-slate-50 border border-dashed border-slate-200 text-center space-y-2">
                      <p className="text-xs font-bold text-brand-dark">
                        No workspace files mounted in this lesson yet
                      </p>
                      <p className="text-xs text-slate-500">
                        Click <strong>Upload Files to Selected Lab</strong> above or configure folders in the Curriculum &amp; Labs tab.
                      </p>
                    </div>
                  ) : (
                    <>
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-brand-dark flex items-center gap-1.5">
                            <i className="fas fa-folder-tree text-brand-teal"></i>
                            <span>
                              Mounted Workspace Files (
                              {getMountedFilesList(selectedLabConfig).length})
                            </span>
                          </span>
                          <span className="font-mono text-[10px] text-slate-500">
                            Virtual Root: /workspace/
                          </span>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          {getMountedFilesList(selectedLabConfig).map(
                            (mFile, mIdx) => {
                              const vPath = getFileVirtualPath(mFile);
                              const snippet = getPythonLoadSnippet(mFile);
                              return (
                                <div
                                  key={mFile.id || mIdx}
                                  className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200"
                                >
                                  <div className="flex items-center gap-3 min-w-0">
                                    <div className="w-9 h-9 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center font-mono font-bold text-[10px] shrink-0">
                                      {mFile.filename
                                        .split(".")
                                        .pop()
                                        ?.toUpperCase() || "DATA"}
                                    </div>
                                    <div className="truncate">
                                      <div className="flex items-center gap-2">
                                        <span className="font-mono text-xs font-bold text-brand-dark truncate">
                                          ./{vPath}
                                        </span>
                                        <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-mono text-[10px] font-semibold">
                                          {mFile.sizeLabel}
                                        </span>
                                      </div>
                                      <p className="text-[11px] text-slate-500 truncate">
                                        {mFile.rowCountLabel} •{" "}
                                        <code className="font-mono text-brand-teal">
                                          {snippet}
                                        </code>
                                      </p>
                                    </div>
                                  </div>
                                </div>
                              );
                            }
                          )}
                        </div>
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-2">
                          <span className="text-xs font-bold text-brand-dark flex items-center gap-1.5">
                            <i className="fas fa-table text-brand-teal"></i>
                            <span>
                              Live DataFrame Schema &amp; Sample Rows (First{" "}
                              {parsedDatasetPreview.rows.length} of{" "}
                              {parsedDatasetPreview.totalRows} rows)
                            </span>
                          </span>
                          <span className="font-mono text-[10px] text-slate-400">
                            df.head()
                          </span>
                        </div>

                        <div className="overflow-x-auto border border-slate-200 rounded-xl">
                          <table className="w-full text-left border-collapse">
                            <thead>
                              <tr className="bg-slate-50 border-b border-slate-200">
                                <th className="py-2 px-3 font-mono text-[10px] text-slate-500">
                                  #
                                </th>
                                {parsedDatasetPreview.headers.map((h, i) => (
                                  <th
                                    key={i}
                                    className="py-2 px-3 font-mono text-xs font-bold text-brand-dark"
                                  >
                                    <div>{h}</div>
                                    <div className="text-[10px] font-normal text-brand-teal">
                                      {parsedDatasetPreview.dtypes[i]}
                                    </div>
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 font-mono text-xs bg-white">
                              {parsedDatasetPreview.rows.map((r, rIdx) => (
                                <tr
                                  key={rIdx}
                                  className="hover:bg-slate-50/80"
                                >
                                  <td className="py-2 px-3 text-slate-400 bg-slate-50/40">
                                    {rIdx}
                                  </td>
                                  {r.map((cell, cIdx) => (
                                    <td
                                      key={cIdx}
                                      className={`py-2 px-3 ${
                                        cell === "" ||
                                        cell.toLowerCase() === "nan"
                                          ? "text-amber-600 italic bg-amber-50/40"
                                          : "text-brand-dark"
                                      }`}
                                    >
                                      {cell === "" ? "NaN" : cell}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          {/* =========================================================
              TAB 4: GRADING & RUBRICS
             ========================================================= */}
          {activeTab === "grading" && (
            <div data-tour="grading-rubrics-section" className="space-y-6">
              <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-4">
                <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                  <div>
                    <h2 className="text-base font-bold text-brand-dark flex items-center gap-2">
                      <i className="fas fa-scale-balanced text-brand-teal"></i>
                      <span>
                        Automated Grader Test Suites &amp; Evaluation Rubrics
                      </span>
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Configure Python <code className="font-mono">assert</code> checkpoints that run in the learner&apos;s bottom Automated Grader bar.
                    </p>
                  </div>
                  <span className="px-2.5 py-1 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-mono text-[10px] font-bold">
                    {totalAutograderChecks} ACTIVE CHECKPOINTS
                  </span>
                </div>

                {selectedLabLesson && selectedLabConfig ? (
                  <div className="space-y-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <label className="block text-[10px] font-mono font-bold uppercase text-slate-500 mb-1">
                          Active Lab Test Suite
                        </label>
                        <select
                          value={selectedLabLesson.id}
                          onChange={(e) => setSelectedLabId(e.target.value)}
                          className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-brand-dark min-w-[280px] outline-none focus:border-brand-teal"
                        >
                          {(labLessons.length > 0
                            ? labLessons
                            : allLessons
                          ).map((l: any) => (
                            <option key={l.id} value={l.id}>
                              Module {l.moduleIndex}.{l.lessonIndex}: {l.title}
                            </option>
                          ))}
                        </select>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          const nextNum =
                            selectedLabConfig.autograderTests.length + 1;
                          const updated: JupyterLabConfig = {
                            ...selectedLabConfig,
                            autograderTests: [
                              ...selectedLabConfig.autograderTests,
                              {
                                id: `test-${Date.now()}`,
                                label: `Test 1.${nextNum}: Validate Output`,
                                points: 25,
                                assertionCode: `assert 'df_clean' in globals(), "Define df_clean in your notebook"`,
                                hint: "Make sure df_clean is defined.",
                              },
                            ],
                          };
                          handleSaveLabConfig(
                            selectedLabLesson,
                            updated,
                            "Added new autograder test checkpoint!"
                          );
                        }}
                        className="px-3.5 py-2 rounded-lg bg-brand-teal hover:bg-[#006066] text-white text-xs font-semibold transition-colors"
                      >
                        + Add Assertion Checkpoint
                      </button>
                    </div>

                    <div className="space-y-3">
                      {selectedLabConfig.autograderTests.length === 0 ? (
                        <div className="p-6 rounded-xl bg-slate-50 border border-dashed border-slate-200 text-center text-xs text-slate-500">
                          No autograder assertion checkpoints configured for this lesson yet.
                        </div>
                      ) : (
                        selectedLabConfig.autograderTests.map((test, idx) => (
                          <div
                            key={test.id}
                            className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className="px-2 py-0.5 rounded bg-brand-teal/10 text-brand-teal font-mono text-[10px] font-bold">
                                  CHECK #{idx + 1}
                                </span>
                                <span className="font-bold text-xs text-brand-dark">
                                  {test.label}
                                </span>
                              </div>
                              <span className="font-mono text-xs font-bold text-brand-teal">
                                {test.points} pts
                              </span>
                            </div>
                            <pre className="p-3 rounded-lg bg-slate-900 text-emerald-300 font-mono text-xs overflow-x-auto">
                              {test.assertionCode}
                            </pre>
                          </div>
                        ))
                      )}
                    </div>

                    <div className="pt-4 border-t border-slate-100">
                      <h3 className="text-xs font-bold uppercase font-mono text-slate-500 mb-3">
                        Evaluation Rubric Criteria (Displayed in Learner Rubric Tab)
                      </h3>
                      {(selectedLabConfig.rubric || []).length === 0 ? (
                        <div className="p-6 rounded-xl bg-slate-50 border border-dashed border-slate-200 text-center text-xs text-slate-500">
                          No rubric criteria configured for this lesson yet.
                        </div>
                      ) : (
                        <div className="overflow-x-auto border border-slate-200 rounded-xl">
                          <table className="w-full text-left border-collapse text-xs">
                            <thead>
                              <tr className="bg-slate-50 border-b border-slate-200">
                                <th className="p-3 font-bold text-brand-dark">
                                  Criterion
                                </th>
                                <th className="p-3 font-bold text-brand-dark">
                                  Description
                                </th>
                                <th className="p-3 font-bold text-brand-teal text-right">
                                  Points
                                </th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 bg-white">
                              {(selectedLabConfig.rubric || []).map(
                                (r, rIdx) => (
                                  <tr key={r.id || rIdx}>
                                    <td className="p-3 font-semibold text-brand-dark">
                                      {r.criterion}
                                    </td>
                                    <td className="p-3 text-slate-600">
                                      {r.description}
                                    </td>
                                    <td className="p-3 font-mono text-xs font-bold text-brand-teal text-right">
                                      {r.points} pts
                                    </td>
                                  </tr>
                                )
                              )}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          )}

          {/* =========================================================
              TAB 5: SETTINGS
             ========================================================= */}
          {activeTab === "settings" && (
            <div data-tour="settings-access-card" className="space-y-6">
              <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-5">
                <div className="flex items-center justify-between pb-4 border-b border-slate-100">
                  <div>
                    <h2 className="text-base font-bold text-brand-dark">
                      Enrollment &amp; Catalog Visibility
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Control whether learners can discover and enroll in this course on the public catalog.
                    </p>
                  </div>
                  <span
                    className={`px-3 py-1 rounded-full font-mono text-[10px] font-bold uppercase ${
                      formData.status === "PUBLISHED"
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-slate-100 text-slate-700"
                    }`}
                  >
                    {formData.status}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <button
                    type="button"
                    onClick={() => handleSave(undefined, "DRAFT")}
                    className={`p-4 rounded-xl border-2 text-left transition-all ${
                      formData.status === "DRAFT"
                        ? "border-brand-amber bg-brand-amber/5"
                        : "border-slate-200 hover:border-slate-300"
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-bold text-sm text-brand-dark flex items-center gap-2">
                        <i className="fas fa-lock text-amber-600"></i>
                        <span>Draft Mode</span>
                      </span>
                      {formData.status === "DRAFT" && (
                        <i className="fas fa-check-circle text-amber-600"></i>
                      )}
                    </div>
                    <p className="text-xs text-slate-500">
                      Hidden from the public marketplace. Only you can preview and test labs.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSave(undefined, "PUBLISHED")}
                    className={`p-4 rounded-xl border-2 text-left transition-all ${
                      formData.status === "PUBLISHED"
                        ? "border-brand-teal bg-brand-teal/5"
                        : "border-slate-200 hover:border-slate-300"
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-bold text-sm text-brand-dark flex items-center gap-2">
                        <i className="fas fa-globe text-brand-teal"></i>
                        <span>Published on Marketplace</span>
                      </span>
                      {formData.status === "PUBLISHED" && (
                        <i className="fas fa-check-circle text-brand-teal"></i>
                      )}
                    </div>
                    <p className="text-xs text-slate-500">
                      Discoverable by all learners globally and open for enrollment.
                    </p>
                  </button>
                </div>
              </div>

              <div className="bg-white border border-red-200 rounded-xl p-6 shadow-xs space-y-4">
                <div className="flex items-center gap-2 text-red-600 font-bold text-sm">
                  <i className="fas fa-triangle-exclamation"></i>
                  <span>Danger Zone</span>
                </div>
                <p className="text-xs text-slate-500">
                  Archiving removes the course from the catalog while preserving existing student submissions.
                </p>
                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={() => handleSave(undefined, "ARCHIVED")}
                    className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Archive Course
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* RIGHT SIDEBAR COLUMN (4 Cols — Collapsible) */}
        {isRightSidebarOpen && (
          <aside
            data-tour="readiness-side-panel"
            className="lg:col-span-4 space-y-4"
          >
            {/* CARD 1: Course Thumbnail Uploader */}
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
              <button
                type="button"
                onClick={() =>
                  setCollapsedCards((prev) => ({
                    ...prev,
                    thumbnail: !prev.thumbnail,
                  }))
                }
                className="w-full px-5 py-3.5 flex items-center justify-between hover:bg-slate-50 transition-colors"
              >
                <h3 className="text-sm font-bold text-brand-dark flex items-center gap-1.5">
                  <i className="fas fa-image text-brand-teal"></i>
                  <span>Course Thumbnail</span>
                </h3>
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded bg-slate-100 font-mono text-[10px] text-slate-500 font-semibold">
                    16:9 RATIO
                  </span>
                  <i
                    className={`fas fa-chevron-${
                      collapsedCards.thumbnail ? "down" : "up"
                    } text-xs text-slate-400`}
                  ></i>
                </div>
              </button>

              {!collapsedCards.thumbnail && (
                <div className="px-5 pb-5 pt-1">
                  <label className="aspect-video bg-slate-50 rounded-lg border-2 border-dashed border-slate-200 flex flex-col items-center justify-center relative overflow-hidden group hover:border-brand-teal transition-colors cursor-pointer">
                    {uploading ? (
                      <div className="flex flex-col items-center text-brand-teal">
                        <i className="fas fa-spinner fa-spin text-2xl mb-1"></i>
                        <span className="text-xs font-medium">Uploading...</span>
                      </div>
                    ) : formData.image ? (
                      <>
                        <Image
                          src={formData.image}
                          alt="Thumbnail"
                          fill
                          className="object-cover"
                        />
                        <div className="absolute inset-0 bg-slate-900/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                          <span className="px-3 py-1.5 bg-white text-brand-dark rounded text-xs font-semibold shadow">
                            Replace Image
                          </span>
                        </div>
                      </>
                    ) : (
                      <div className="text-slate-500 flex flex-col items-center p-4 text-center">
                        <i className="fas fa-cloud-arrow-up text-2xl mb-1.5 text-brand-teal"></i>
                        <span className="text-xs font-semibold text-brand-dark">
                          Click to upload 16:9 banner
                        </span>
                        <span className="text-[11px] text-slate-400 mt-0.5">
                          PNG, JPG, WEBP (Max 5MB)
                        </span>
                      </div>
                    )}
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={handleImageUpload}
                      disabled={uploading}
                    />
                  </label>
                </div>
              )}
            </div>

            {/* CARD 2: Lab Infrastructure Summary */}
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
              <button
                type="button"
                onClick={() =>
                  setCollapsedCards((prev) => ({
                    ...prev,
                    infra: !prev.infra,
                  }))
                }
                className="w-full px-5 py-3.5 flex items-center justify-between hover:bg-slate-50 transition-colors"
              >
                <h3 className="text-sm font-bold text-brand-dark flex items-center gap-1.5">
                  <i className="fas fa-microchip text-brand-teal"></i>
                  <span>Lab Infrastructure</span>
                </h3>
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-mono text-[10px] font-bold">
                    READY
                  </span>
                  <i
                    className={`fas fa-chevron-${
                      collapsedCards.infra ? "down" : "up"
                    } text-xs text-slate-400`}
                  ></i>
                </div>
              </button>

              {!collapsedCards.infra && (
                <div className="px-5 pb-5 pt-1 space-y-2 text-xs">
                  <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
                    <span className="text-slate-500">Execution Engine</span>
                    <span className="font-mono font-semibold text-brand-dark">
                      Pyodide Python 3.11
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
                    <span className="text-slate-500">Interactive Labs</span>
                    <span className="font-mono font-semibold text-brand-teal">
                      {labLessons.length} Configured
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
                    <span className="text-slate-500">Autograder Assertions</span>
                    <span className="font-mono font-semibold text-emerald-700">
                      {totalAutograderChecks} Active Checks
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-1">
                    <span className="text-slate-500">Pre-loaded Stack</span>
                    <span className="font-mono text-[11px] text-brand-dark">
                      NumPy • Pandas • Matplotlib
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* CARD 3: Publishing Readiness Checklist */}
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
              <button
                type="button"
                onClick={() =>
                  setCollapsedCards((prev) => ({
                    ...prev,
                    readiness: !prev.readiness,
                  }))
                }
                className="w-full px-5 py-3.5 flex items-center justify-between hover:bg-slate-50 transition-colors"
              >
                <h3 className="text-sm font-bold text-brand-dark flex items-center gap-1.5">
                  <i className="fas fa-circle-check text-brand-teal"></i>
                  <span>Publishing Readiness</span>
                </h3>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-bold text-brand-teal">
                    {readinessChecks.pct}% READY
                  </span>
                  <i
                    className={`fas fa-chevron-${
                      collapsedCards.readiness ? "down" : "up"
                    } text-xs text-slate-400`}
                  ></i>
                </div>
              </button>

              {!collapsedCards.readiness && (
                <div className="px-5 pb-5 pt-1 space-y-4">
                  <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
                    <div
                      className="bg-brand-teal h-2 rounded-full transition-all duration-500"
                      style={{ width: `${readinessChecks.pct}%` }}
                    />
                  </div>

                  <div className="space-y-2 text-xs">
                    {readinessChecks.checks.map((item, idx) => (
                      <div
                        key={idx}
                        className="flex items-center gap-2 text-brand-dark"
                      >
                        <i
                          className={`fas ${
                            item.done
                              ? "fa-check-circle text-brand-teal"
                              : "fa-circle text-slate-300"
                          } text-xs shrink-0`}
                        ></i>
                        <span
                          className={
                            item.done
                              ? "line-through text-slate-400"
                              : "font-medium text-brand-dark"
                          }
                        >
                          {item.label}
                        </span>
                      </div>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      handleSave(
                        undefined,
                        formData.status === "PUBLISHED" ? "DRAFT" : "PUBLISHED"
                      )
                    }
                    disabled={isSaving}
                    className={`w-full py-2.5 px-4 rounded-lg text-xs font-bold text-white flex items-center justify-center gap-2 shadow-xs transition-all ${
                      formData.status === "PUBLISHED"
                        ? "bg-slate-700 hover:bg-slate-800"
                        : "bg-brand-teal hover:bg-[#006066]"
                    }`}
                  >
                    <i
                      className={`fas ${
                        formData.status === "PUBLISHED"
                          ? "fa-eye-slash"
                          : "fa-rocket"
                      }`}
                    ></i>
                    <span>
                      {formData.status === "PUBLISHED"
                        ? "Switch Back to Draft"
                        : "Publish Course to Catalog"}
                    </span>
                  </button>
                </div>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Mentor Studio Interactive Walkthrough Tour */}
      <CourseEditorTourOverlay
        isOpen={isTourOpen}
        onClose={() => setIsTourOpen(false)}
        onPrepareStep={handlePrepareTourStep}
      />
    </div>
  );
}

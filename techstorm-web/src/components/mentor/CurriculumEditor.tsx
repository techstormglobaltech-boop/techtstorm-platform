"use client";
import { useState, useTransition, useEffect } from "react";
import {
  createModule,
  deleteModule,
  createLesson,
  updateLesson,
  deleteLesson,
  saveQuiz,
  addQuestion,
  deleteQuestion,
  saveAssignment,
  generateQuizFromAI,
  addLessonAttachment,
  deleteLessonAttachment,
  reorderModules,
} from "@/app/actions/course-edit";
import { Reorder, useDragControls } from "framer-motion";
import { useRouter } from "next/navigation";
import Modal from "@/components/ui/Modal";
import ConfirmModal from "@/components/ui/ConfirmModal";
import FileUploader from "@/components/ui/FileUploader";
import JupyterLabEditor from "./JupyterLabEditor";
import MarkdownStudioEditor from "./MarkdownStudioEditor";
import {
  isJupyterLabLesson,
  getDefaultJupyterLabConfig,
  parseJupyterLabConfig,
  getMountedFilesList,
} from "@/lib/jupyter-types";
import toast from "react-hot-toast";

interface ModuleReorderItemProps {
  module: any;
  mIdx: number;
  isCollapsed: boolean;
  moduleLabCount: number;
  onToggleCollapse: () => void;
  onDeleteModule: (id: string) => void;
  children: React.ReactNode;
}

function ModuleReorderItem({
  module,
  mIdx,
  isCollapsed,
  moduleLabCount,
  onToggleCollapse,
  onDeleteModule,
  children,
}: ModuleReorderItemProps) {
  const dragControls = useDragControls();

  return (
    <Reorder.Item
      key={module.id}
      value={module}
      dragListener={false}
      dragControls={dragControls}
      className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden"
    >
      {/* Module Header Bar */}
      <div className="bg-slate-50 px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onPointerDown={(e) => dragControls.start(e)}
            className="p-1 -ml-1 text-slate-400 hover:text-brand-dark cursor-grab active:cursor-grabbing touch-none select-none rounded hover:bg-slate-200/60 transition-colors focus:outline-none flex items-center justify-center"
            title="Drag to reorder module"
            aria-label="Drag to reorder module"
          >
            <i className="fas fa-grip-vertical text-sm"></i>
          </button>
          <span className="px-2.5 py-0.5 rounded-md bg-brand-teal/10 text-brand-teal font-mono text-[11px] font-bold">
            MODULE {String(mIdx + 1).padStart(2, "0")}
          </span>
          <h3 className="font-bold text-sm text-brand-dark">
            {module.title}
          </h3>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-[11px] font-mono text-slate-500 bg-white px-2.5 py-0.5 rounded-md border border-slate-200">
            {module.lessons?.length || 0} Lessons
            {moduleLabCount > 0 ? ` • ${moduleLabCount} Lab` : ""}
          </span>
          <button
            type="button"
            onClick={onToggleCollapse}
            className="p-1.5 text-slate-500 hover:text-brand-dark rounded hover:bg-white transition-colors"
            title={isCollapsed ? "Expand Module" : "Collapse Module"}
          >
            <i
              className={`fas fa-chevron-${
                isCollapsed ? "down" : "up"
              } text-xs`}
            ></i>
          </button>
          <button
            type="button"
            onClick={() => onDeleteModule(module.id)}
            className="p-1.5 text-slate-400 hover:text-red-600 rounded hover:bg-red-50 transition-colors"
            title="Delete Module"
          >
            <i className="fas fa-trash-alt text-xs"></i>
          </button>
        </div>
      </div>

      {/* Module Body: Lessons & Quick Add Content Bar */}
      {!isCollapsed && children}
    </Reorder.Item>
  );
}

interface CurriculumEditorProps {
  course: any;
  initialEditingLessonId?: string | null;
}

export default function CurriculumEditor({
  course,
  initialEditingLessonId,
}: CurriculumEditorProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [editingLessonId, setEditingLessonId] = useState<string | null>(
    initialEditingLessonId || null
  );
  const [lessonForm, setLessonForm] = useState<any>(() => {
    if (initialEditingLessonId) {
      for (const mod of course.modules || []) {
        const found = (mod.lessons || []).find(
          (l: any) => l.id === initialEditingLessonId
        );
        if (found) {
          return {
            title: found.title || "",
            description: found.description || "",
            videoType: found.videoType || "YOUTUBE",
            videoUrl: found.videoUrl || "",
            textContent: found.textContent || "",
            duration: found.duration ?? "",
            isFree: Boolean(found.isFree),
          };
        }
      }
    }
    return {
      title: "",
      description: "",
      videoType: "YOUTUBE",
      videoUrl: "",
      textContent: "",
      duration: "",
      isFree: false,
    };
  });
  const [collapsedModules, setCollapsedModules] = useState<Record<string, boolean>>({});
  const [modules, setModules] = useState(course.modules || []);

  useEffect(() => {
    setModules(course.modules || []);
  }, [course.modules]);

  useEffect(() => {
    if (initialEditingLessonId) {
      for (const mod of course.modules || []) {
        const found = (mod.lessons || []).find(
          (l: any) => l.id === initialEditingLessonId
        );
        if (found) {
          startEditLesson(found);
          break;
        }
      }
    }
  }, [initialEditingLessonId, course.modules]);

  const handleReorder = async (newOrder: any[]) => {
    setModules(newOrder);
    const orderedIds = newOrder.map((m: any) => m.id);
    await reorderModules(course.id, orderedIds);
  };

  // Modal states
  const [moduleModal, setModuleModal] = useState({ isOpen: false, title: "" });
  const [lessonModal, setLessonModal] = useState({
    isOpen: false,
    title: "",
    moduleId: "",
    type: "JUPYTER_LAB",
  });
  const [quizModal, setQuizModal] = useState({
    isOpen: false,
    title: "",
    lessonId: "",
    quizId: "",
  });
  const [assignmentModal, setAssignmentModal] = useState({
    isOpen: false,
    title: "",
    description: "",
    lessonId: "",
    assignmentId: "",
  });
  const [confirmModal, setConfirmModal] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
  }>({ isOpen: false, title: "", message: "", onConfirm: () => {} });

  const [isSubmitting, setIsSubmitting] = useState(false);

  // Quiz State
  const [newQuestion, setNewQuestion] = useState({
    text: "",
    options: ["", "", "", ""],
    correctAnswer: "",
  });

  // Compute totals for header telemetry
  const totalLessons = modules.reduce(
    (acc: number, m: any) => acc + (m.lessons?.length || 0),
    0
  );
  const totalLabs = modules.reduce(
    (acc: number, m: any) =>
      acc +
      (m.lessons || []).filter((l: any) => isJupyterLabLesson(l)).length,
    0
  );

  const toggleAllModules = () => {
    const allCollapsed = modules.every((m: any) => collapsedModules[m.id]);
    if (allCollapsed) {
      setCollapsedModules({});
    } else {
      const next: Record<string, boolean> = {};
      modules.forEach((m: any) => {
        next[m.id] = true;
      });
      setCollapsedModules(next);
    }
  };

  const handleAiGenerateQuiz = async (lesson: any) => {
    setIsSubmitting(true);
    const toastId = toast.loading("AI is crafting your quiz...");

    try {
      const result = await generateQuizFromAI(
        lesson.id,
        lesson.title,
        course.id
      );
      if (result.success) {
        toast.success("AI Quiz generated!", { id: toastId });
        router.refresh();
      } else {
        toast.error(result.error || "Failed to generate AI quiz", {
          id: toastId,
        });
      }
    } catch (error) {
      toast.error("An error occurred", { id: toastId });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleOpenQuizModal = (lessonId: string, currentQuiz: any) => {
    setQuizModal({
      isOpen: true,
      lessonId,
      quizId: currentQuiz?.id || "",
      title: currentQuiz?.title || "Lesson Quiz",
    });
  };

  const submitQuizTitle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quizModal.title) return;

    setIsSubmitting(true);
    await saveQuiz(
      quizModal.lessonId,
      { title: quizModal.title, id: quizModal.quizId },
      course.id
    );
    setIsSubmitting(false);

    setQuizModal({ isOpen: false, title: "", lessonId: "", quizId: "" });
    router.refresh();
  };

  const handleAddQuestion = async (quizId: string) => {
    if (!newQuestion.text || !newQuestion.correctAnswer) {
      toast.error("Please fill in question and correct answer");
      return;
    }
    const result = await addQuestion(quizId, newQuestion, course.id);
    if (result.success) {
      toast.success("Question added!");
      setNewQuestion({
        text: "",
        options: ["", "", "", ""],
        correctAnswer: "",
      });
      router.refresh();
    }
  };

  const handleDeleteQuestion = (id: string) => {
    setConfirmModal({
      isOpen: true,
      title: "Delete Question?",
      message: "Are you sure you want to delete this question?",
      onConfirm: async () => {
        await deleteQuestion(id, course.id);
        router.refresh();
        setConfirmModal((prev) => ({ ...prev, isOpen: false }));
      },
    });
  };

  const handleSaveAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignmentModal.title || !assignmentModal.description) return;

    setIsSubmitting(true);
    await saveAssignment(
      assignmentModal.lessonId,
      {
        title: assignmentModal.title,
        description: assignmentModal.description,
        id: assignmentModal.assignmentId,
      },
      course.id
    );
    setIsSubmitting(false);

    toast.success("Assignment saved!");
    setAssignmentModal({ ...assignmentModal, isOpen: false });
    router.refresh();
  };

  const openAssignmentModal = (lessonId: string, assignment: any) => {
    setAssignmentModal({
      isOpen: true,
      lessonId,
      assignmentId: assignment?.id || "",
      title: assignment?.title || "Practical Task",
      description: assignment?.description || "",
    });
  };

  const handleAddModule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!moduleModal.title) return;

    setIsSubmitting(true);
    const result = await createModule(course.id, moduleModal.title);
    setIsSubmitting(false);

    if (result.success) {
      toast.success("Module added!");
      setModuleModal({ isOpen: false, title: "" });
      startTransition(() => {
        router.refresh();
      });
    } else {
      toast.error("Failed to add module");
    }
  };

  const handleAddLesson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lessonModal.title) return;

    setIsSubmitting(true);
    const initialTextContent =
      lessonModal.type === "JUPYTER_LAB"
        ? JSON.stringify(getDefaultJupyterLabConfig(lessonModal.title))
        : undefined;
    const result = await createLesson(
      lessonModal.moduleId,
      lessonModal.title,
      course.id,
      lessonModal.type,
      initialTextContent
    );
    setIsSubmitting(false);

    if (result.success) {
      toast.success(
        lessonModal.type === "JUPYTER_LAB"
          ? "Interactive Jupyter Lab created!"
          : "Lesson added!"
      );
      setLessonModal({
        isOpen: false,
        title: "",
        moduleId: "",
        type: "JUPYTER_LAB",
      });
      startTransition(() => {
        router.refresh();
      });
    } else {
      toast.error("Failed to add lesson");
    }
  };

  const handleDeleteModule = (moduleId: string) => {
    setConfirmModal({
      isOpen: true,
      title: "Delete Module?",
      message:
        "This will delete the module and all lessons within it. This action cannot be undone.",
      onConfirm: async () => {
        await deleteModule(moduleId, course.id);
        router.refresh();
        setConfirmModal((prev) => ({ ...prev, isOpen: false }));
      },
    });
  };

  const handleDeleteLesson = (lessonId: string) => {
    setConfirmModal({
      isOpen: true,
      title: "Delete Lesson?",
      message:
        "Are you sure you want to delete this lesson? All associated quizzes and assignments will also be removed.",
      onConfirm: async () => {
        await deleteLesson(lessonId, course.id);
        router.refresh();
        setConfirmModal((prev) => ({ ...prev, isOpen: false }));
      },
    });
  };

  const startEditLesson = (lesson: any) => {
    setEditingLessonId(lesson.id);
    setLessonForm({
      title: lesson.title,
      description: lesson.description || "",
      videoType: lesson.videoType || "YOUTUBE",
      videoUrl: lesson.videoUrl || "",
      textContent: lesson.textContent || "",
      duration: lesson.duration || "",
      isFree: lesson.isFree || false,
    });
  };

  const saveLesson = async () => {
    if (!editingLessonId) return;
    setIsSubmitting(true);
    try {
      await updateLesson(editingLessonId, lessonForm, course.id);
      setEditingLessonId(null);
      router.refresh();
      toast.success("Lesson configuration saved!");
    } catch (error) {
      console.error(error);
      toast.error("Failed to update lesson.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAttachmentUpload = async (url: string, fileData: any) => {
    if (!editingLessonId) return;
    await addLessonAttachment(editingLessonId, { url, ...fileData }, course.id);
    router.refresh();
  };

  const handleVideoUpload = (url: string) => {
    setLessonForm((prev: any) => ({ ...prev, videoUrl: url }));
  };

  const renderLessonTypeBadge = (lesson: any) => {
    if (isJupyterLabLesson(lesson)) {
      const cfg = parseJupyterLabConfig(lesson);
      const mountedCount = getMountedFilesList(cfg).length;
      return (
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="px-2 py-0.5 rounded bg-brand-teal text-white font-mono text-[10px] font-bold uppercase tracking-wider">
            JUPYTER LAB
          </span>
          <span className="px-2 py-0.5 rounded bg-brand-teal/10 text-brand-teal border border-brand-teal/20 font-mono text-[10px]">
            {cfg.notebookFilename}
          </span>
          {mountedCount > 0 && (
            <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 font-mono text-[10px] flex items-center gap-1">
              <i className="fas fa-folder-open text-[9px]"></i>
              {mountedCount} {mountedCount === 1 ? "File" : "Files"}
            </span>
          )}
          <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-mono text-[10px] flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
            {cfg.autograderTests?.length || 0} Autograder Checks
          </span>
        </div>
      );
    }
    switch (lesson.type) {
      case "READING":
        return (
          <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 font-mono text-[10px] font-semibold">
            READING
          </span>
        );
      case "QUIZ":
        return (
          <span className="px-2 py-0.5 rounded bg-purple-50 text-purple-700 border border-purple-200 font-mono text-[10px] font-semibold">
            QUIZ ({lesson.quizzes?.[0]?.questions?.length || 0} Qs)
          </span>
        );
      case "ASSIGNMENT":
        return (
          <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 font-mono text-[10px] font-semibold">
            ASSIGNMENT
          </span>
        );
      default:
        return (
          <span className="px-2 py-0.5 rounded bg-[#eff4ff] text-[#565e74] border border-[#bfc7d2]/40 font-mono text-[10px] font-semibold">
            VIDEO
          </span>
        );
    }
  };

  return (
    <div className="space-y-6">
      {/* Section Header & Quick Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
        <div>
          <h2 className="text-lg font-bold text-brand-dark tracking-tight">
            Curriculum &amp; Interactive Labs
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {modules.length} Modules • {totalLessons} Lessons •{" "}
            <span className="text-brand-teal font-semibold">
              {totalLabs} Interactive Jupyter Labs
            </span>{" "}
            • Drag to reorder modules
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={toggleAllModules}
            className="px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 transition-colors"
          >
            <i className="fas fa-compress-alt text-[11px] text-slate-400"></i>
            <span>
              {modules.every((m: any) => collapsedModules[m.id])
                ? "Expand All"
                : "Collapse All"}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setModuleModal({ isOpen: true, title: "" })}
            className="px-4 py-2 rounded-lg bg-brand-teal hover:bg-[#006066] text-white text-xs font-semibold flex items-center gap-1.5 shadow-xs transition-all"
          >
            <i className="fas fa-plus text-[11px]"></i>
            <span>Add Module</span>
          </button>
        </div>
      </div>

      {/* Modules Stack */}
      <Reorder.Group
        axis="y"
        values={modules}
        onReorder={handleReorder}
        className={`space-y-5 transition-opacity ${
          isPending ? "opacity-50" : ""
        }`}
      >
        {modules.map((module: any, mIdx: number) => {
          const isCollapsed = !!collapsedModules[module.id];
          const moduleLabCount = (module.lessons || []).filter((l: any) =>
            isJupyterLabLesson(l)
          ).length;

          return (
            <ModuleReorderItem
              key={module.id}
              module={module}
              mIdx={mIdx}
              isCollapsed={isCollapsed}
              moduleLabCount={moduleLabCount}
              onToggleCollapse={() =>
                setCollapsedModules((prev) => ({
                  ...prev,
                  [module.id]: !prev[module.id],
                }))
              }
              onDeleteModule={handleDeleteModule}
            >
              {/* Module Body: Lessons & Quick Add Content Bar */}
              <div className="p-4 space-y-3 bg-white">
                  {(module.lessons || []).map((lesson: any, lIdx: number) => {
                    const isEditing = editingLessonId === lesson.id;
                    const isLab = isJupyterLabLesson(lesson);

                    return (
                      <div key={lesson.id}>
                        {isEditing ? (
                          /* ACTIVE EXPANDED LESSON / LAB CONFIGURATION WORKSPACE */
                          <div className="rounded-xl border-2 border-brand-teal bg-slate-50/70 overflow-hidden shadow-sm">
                            {/* Active Configuration Header */}
                            <div className="px-4 py-3 bg-brand-teal/5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                              <div className="flex items-center gap-2.5">
                                <div className="w-7 h-7 rounded-md bg-brand-teal text-white flex items-center justify-center">
                                  <i
                                    className={`fas ${
                                      isLab
                                        ? "fa-terminal"
                                        : lesson.type === "QUIZ"
                                        ? "fa-check-double"
                                        : lesson.type === "READING"
                                        ? "fa-book-open"
                                        : "fa-play"
                                    } text-xs`}
                                  ></i>
                                </div>
                                <div>
                                  <div className="flex items-center gap-2">
                                    <span className="font-bold text-sm text-brand-dark">
                                      {lessonForm.title || lesson.title}
                                    </span>
                                    <span className="px-2 py-0.5 rounded bg-brand-teal text-white font-mono text-[10px] font-bold">
                                      EDITING
                                    </span>
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => setEditingLessonId(null)}
                                  className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-600 hover:text-brand-dark"
                                >
                                  Collapse
                                </button>
                                <button
                                  type="button"
                                  onClick={saveLesson}
                                  disabled={isSubmitting}
                                  className="px-4 py-1.5 rounded-lg bg-brand-teal hover:bg-[#006066] text-white text-xs font-semibold flex items-center gap-1.5 shadow-xs disabled:opacity-50"
                                >
                                  <i
                                    className={`fas ${
                                      isSubmitting
                                        ? "fa-spinner fa-spin"
                                        : "fa-check"
                                    } text-[11px]`}
                                  ></i>
                                  <span>
                                    {isSubmitting
                                      ? "Saving..."
                                      : "Save Lesson"}
                                  </span>
                                </button>
                              </div>
                            </div>

                            {/* Active Configuration Body */}
                            <div className="p-4 space-y-4">
                                {/* Core Metadata Row */}
                                <div className="grid grid-cols-1 md:grid-cols-4 gap-3 bg-white p-3.5 rounded-xl border border-slate-200">
                                  <div className="md:col-span-2">
                                    <label className="block text-[10px] font-mono font-bold uppercase text-slate-500 mb-1">
                                      Lesson / Lab Title
                                    </label>
                                    <input
                                      type="text"
                                      className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-brand-dark focus:bg-white focus:border-brand-teal outline-none"
                                      value={lessonForm.title ?? ""}
                                      onChange={(e) =>
                                        setLessonForm({
                                          ...lessonForm,
                                          title: e.target.value,
                                        })
                                      }
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[10px] font-mono font-bold uppercase text-slate-500 mb-1">
                                      Duration (Seconds)
                                    </label>
                                    <input
                                      type="number"
                                      placeholder="900"
                                      className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono text-brand-dark focus:bg-white focus:border-brand-teal outline-none"
                                      value={lessonForm.duration ?? ""}
                                      onChange={(e) =>
                                        setLessonForm({
                                          ...lessonForm,
                                          duration: e.target.value,
                                        })
                                      }
                                    />
                                  </div>
                                  <div className="flex items-end">
                                    <label className="w-full flex items-center gap-2 px-3 py-1.5 border border-slate-200 rounded-lg bg-slate-50 text-xs font-medium text-brand-dark cursor-pointer">
                                      <input
                                        type="checkbox"
                                        checked={Boolean(lessonForm.isFree)}
                                        onChange={(e) =>
                                          setLessonForm({
                                            ...lessonForm,
                                            isFree: e.target.checked,
                                          })
                                        }
                                        className="rounded text-brand-teal"
                                      />
                                      <span>Free Preview</span>
                                    </label>
                                  </div>
                                  <div className="md:col-span-4">
                                    <label className="block text-[10px] font-mono font-bold uppercase text-slate-500 mb-1">
                                      Summary / Subtitle
                                    </label>
                                    <input
                                      type="text"
                                      placeholder="Concise summary of what learners will accomplish in this lesson..."
                                      className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-brand-dark focus:bg-white focus:border-brand-teal outline-none"
                                      value={lessonForm.description ?? ""}
                                      onChange={(e) =>
                                        setLessonForm({
                                          ...lessonForm,
                                          description: e.target.value,
                                        })
                                      }
                                    />
                                  </div>
                                </div>

                                {/* Optional Video Walkthrough URL */}
                                {(lesson.type === "VIDEO" ||
                                  lesson.type === "JUPYTER_LAB" ||
                                  isLab ||
                                  !lesson.type) && (
                                  <div className="bg-white p-4 rounded-xl border border-slate-200 space-y-3">
                                    <div className="flex items-center justify-between">
                                      <span className="text-xs font-bold text-brand-dark flex items-center gap-1.5">
                                        <i className="fas fa-video text-brand-teal"></i>
                                        Video Walkthrough (Powers Learner Video Recap Tab)
                                      </span>
                                      <div className="flex items-center gap-3 text-xs">
                                        <label className="flex items-center gap-1.5 cursor-pointer">
                                          <input
                                            type="radio"
                                            name={`videoType-${lesson.id}`}
                                            value="YOUTUBE"
                                            checked={
                                              (lessonForm.videoType || "YOUTUBE") === "YOUTUBE"
                                            }
                                            onChange={() =>
                                              setLessonForm({
                                                ...lessonForm,
                                                videoType: "YOUTUBE",
                                              })
                                            }
                                          />
                                          <span>YouTube / URL</span>
                                        </label>
                                        <label className="flex items-center gap-1.5 cursor-pointer">
                                          <input
                                            type="radio"
                                            name={`videoType-${lesson.id}`}
                                            value="UPLOAD"
                                            checked={
                                              lessonForm.videoType === "UPLOAD"
                                            }
                                            onChange={() =>
                                              setLessonForm({
                                                ...lessonForm,
                                                videoType: "UPLOAD",
                                              })
                                            }
                                          />
                                          <span>Upload MP4</span>
                                        </label>
                                      </div>
                                    </div>

                                    {(lessonForm.videoType || "YOUTUBE") === "YOUTUBE" ? (
                                      <input
                                        type="text"
                                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono text-brand-dark outline-none focus:bg-white focus:border-brand-teal"
                                        placeholder="https://www.youtube.com/watch?v=..."
                                        value={lessonForm.videoUrl ?? ""}
                                        onChange={(e) =>
                                          setLessonForm({
                                            ...lessonForm,
                                            videoUrl: e.target.value,
                                          })
                                        }
                                      />
                                  ) : (
                                    <FileUploader
                                      label=""
                                      bucket="course-content"
                                      accept="video/*"
                                      defaultValue={lessonForm.videoUrl}
                                      onUploadComplete={handleVideoUpload}
                                    />
                                  )}
                                </div>
                              )}

                              {/* READING MARKDOWN EDITOR */}
                              {lesson.type === "READING" && !isLab && (
                                <div className="bg-white p-4 rounded-xl border border-slate-200 space-y-2">
                                  <MarkdownStudioEditor
                                    label="Reading Material (Markdown Studio)"
                                    value={lessonForm.textContent || ""}
                                    onChange={(newVal) =>
                                      setLessonForm({
                                        ...lessonForm,
                                        textContent: newVal,
                                      })
                                    }
                                    placeholder="# Lesson Heading\n\nWrite your structured lesson content here using Markdown..."
                                    minRows={10}
                                  />
                                </div>
                              )}

                              {/* INTERACTIVE JUPYTER LAB WORKSPACE */}
                              {(lesson.type === "JUPYTER_LAB" ||
                                lesson.type === "ASSIGNMENT" ||
                                isLab) && (
                                <div className="space-y-3">
                                  {!isJupyterLabLesson({
                                    ...lesson,
                                    textContent: lessonForm.textContent,
                                  }) ? (
                                    <div className="flex items-center justify-between bg-white border border-slate-200 p-4 rounded-xl">
                                      <div>
                                        <p className="text-xs font-bold text-brand-dark">
                                          Enable Interactive JupyterLab Notebook (`.ipynb`)
                                        </p>
                                        <p className="text-[11px] text-slate-500">
                                          Give learners an in-browser Python 3.11 kernel with Pandas, Matplotlib &amp; automated grading.
                                        </p>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setLessonForm({
                                            ...lessonForm,
                                            textContent: JSON.stringify(
                                              getDefaultJupyterLabConfig(
                                                lessonForm.title || lesson.title,
                                                lessonForm.description ||
                                                  lesson.description
                                              )
                                            ),
                                          })
                                        }
                                        className="px-3.5 py-1.5 rounded-lg bg-brand-teal hover:bg-[#006066] text-white text-xs font-semibold"
                                      >
                                        Enable Jupyter Lab
                                      </button>
                                    </div>
                                  ) : (
                                    <JupyterLabEditor
                                      lesson={lesson}
                                      textContent={lessonForm.textContent}
                                      onChangeTextContent={(newJson) =>
                                        setLessonForm((prev: any) => ({
                                          ...prev,
                                          textContent: newJson,
                                        }))
                                      }
                                    />
                                  )}
                                </div>
                              )}

                              {/* QUIZ BUILDER */}
                              {lesson.type === "QUIZ" && (
                                <div className="bg-white p-4 rounded-xl border border-slate-200 space-y-4">
                                  {!lesson.quizzes?.[0] ? (
                                    <div className="text-center py-8 border border-dashed border-slate-200 rounded-xl space-y-3">
                                      <p className="text-xs text-slate-500">
                                        No quiz configured for this lesson yet.
                                      </p>
                                      <div className="flex justify-center gap-2.5">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleOpenQuizModal(lesson.id, null)
                                          }
                                          className="px-3.5 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-brand-dark hover:bg-slate-50"
                                        >
                                          Create Manually
                                        </button>
                                        <button
                                          type="button"
                                          disabled={isSubmitting}
                                          onClick={() =>
                                            handleAiGenerateQuiz(lesson)
                                          }
                                          className="px-3.5 py-1.5 rounded-lg bg-brand-teal text-white text-xs font-semibold hover:bg-[#006066] flex items-center gap-1.5"
                                        >
                                          <i
                                            className={`fas ${
                                              isSubmitting
                                                ? "fa-spinner fa-spin"
                                                : "fa-wand-magic-sparkles"
                                            }`}
                                          ></i>
                                          <span>Generate with AI</span>
                                        </button>
                                      </div>
                                    </div>
                                  ) : (
                                    <div className="space-y-4">
                                      <div className="flex justify-between items-center">
                                        <h4 className="font-bold text-xs text-brand-dark">
                                          {lesson.quizzes[0].title}
                                        </h4>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleOpenQuizModal(
                                              lesson.id,
                                              lesson.quizzes[0]
                                            )
                                          }
                                          className="text-xs text-brand-teal hover:underline font-medium"
                                        >
                                          Rename Quiz
                                        </button>
                                      </div>

                                      <div className="space-y-2.5">
                                        {lesson.quizzes[0].questions.map(
                                          (q: any, i: number) => (
                                            <div
                                              key={i}
                                              className="p-3 bg-slate-50 border border-slate-200 rounded-lg relative group"
                                            >
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  handleDeleteQuestion(q.id)
                                                }
                                                className="absolute top-2 right-2 text-slate-400 hover:text-red-500 text-xs"
                                              >
                                                <i className="fas fa-trash-alt"></i>
                                              </button>
                                              <p className="font-semibold text-xs text-brand-dark mb-2">
                                                {i + 1}. {q.text}
                                              </p>
                                              <div className="grid grid-cols-2 gap-1.5">
                                                {q.options.map(
                                                  (opt: any, oi: number) => (
                                                    <div
                                                      key={oi}
                                                      className={`px-2.5 py-1 rounded text-[11px] border ${
                                                        opt.text ===
                                                        q.correctAnswer
                                                          ? "bg-emerald-50 text-emerald-700 border-emerald-200 font-semibold"
                                                          : "bg-white text-slate-500 border-slate-200"
                                                      }`}
                                                    >
                                                      {opt.text}
                                                    </div>
                                                  )
                                                )}
                                              </div>
                                            </div>
                                          )
                                        )}
                                      </div>

                                      {/* Add Question */}
                                      <div className="p-3.5 bg-brand-teal/5 border border-brand-teal/15 rounded-xl space-y-2.5">
                                        <p className="text-[10px] font-mono font-bold text-brand-teal uppercase">
                                          + Add Question
                                        </p>
                                        <input
                                          type="text"
                                          placeholder="Question prompt..."
                                          className="w-full p-2 bg-white border border-slate-200 rounded text-xs outline-none focus:border-brand-teal"
                                          value={newQuestion.text}
                                          onChange={(e) =>
                                            setNewQuestion({
                                              ...newQuestion,
                                              text: e.target.value,
                                            })
                                          }
                                        />
                                        <div className="grid grid-cols-2 gap-2">
                                          {newQuestion.options.map((opt, i) => (
                                            <input
                                              key={i}
                                              type="text"
                                              placeholder={`Option ${i + 1}`}
                                              className="p-1.5 bg-white border border-slate-200 rounded text-xs outline-none focus:border-brand-teal"
                                              value={opt}
                                              onChange={(e) => {
                                                const opts = [
                                                  ...newQuestion.options,
                                                ];
                                                opts[i] = e.target.value;
                                                setNewQuestion({
                                                  ...newQuestion,
                                                  options: opts,
                                                });
                                              }}
                                            />
                                          ))}
                                        </div>
                                        <div className="flex gap-2">
                                          <select
                                            className="flex-1 p-1.5 bg-white border border-slate-200 rounded text-xs outline-none focus:border-brand-teal"
                                            value={newQuestion.correctAnswer}
                                            onChange={(e) =>
                                              setNewQuestion({
                                                ...newQuestion,
                                                correctAnswer: e.target.value,
                                              })
                                            }
                                          >
                                            <option value="">
                                              Select Correct Answer
                                            </option>
                                            {newQuestion.options
                                              .filter((o) => o)
                                              .map((opt, i) => (
                                                <option key={i} value={opt}>
                                                  {opt}
                                                </option>
                                              ))}
                                          </select>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              handleAddQuestion(
                                                lesson.quizzes[0].id
                                              )
                                            }
                                            className="px-4 py-1.5 bg-brand-teal hover:bg-[#006066] text-white rounded text-xs font-semibold"
                                          >
                                            Add Question
                                          </button>
                                        </div>
                                      </div>
                                    </div>
                                  )}
                                </div>
                              )}

                              {/* Attachments */}
                              <div className="bg-white p-3.5 rounded-xl border border-slate-200">
                                <p className="text-[10px] font-mono font-bold text-slate-500 uppercase mb-2">
                                  Supplementary Lesson Attachments
                                </p>
                                {lesson.attachments &&
                                  lesson.attachments.length > 0 && (
                                    <div className="space-y-1.5 mb-3">
                                      {lesson.attachments.map((file: any) => (
                                        <div
                                          key={file.id}
                                          className="flex justify-between items-center bg-slate-50 px-3 py-1.5 rounded text-xs border border-slate-200"
                                        >
                                          <a
                                            href={file.url}
                                            target="_blank"
                                            className="text-brand-teal hover:underline truncate max-w-[260px] font-medium"
                                          >
                                            {file.name}
                                          </a>
                                          <button
                                            type="button"
                                            onClick={async () => {
                                              await deleteLessonAttachment(
                                                file.id,
                                                course.id
                                              );
                                              router.refresh();
                                            }}
                                            className="text-red-500 hover:text-red-700 px-1.5"
                                          >
                                            <i className="fas fa-times"></i>
                                          </button>
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                <FileUploader
                                  label="Upload Resource File"
                                  bucket="course-content"
                                  accept="*"
                                  onUploadComplete={handleAttachmentUpload}
                                />
                              </div>
                            </div>
                          </div>
                        ) : (
                          /* COMPACT LESSON ROW */
                          <div
                            onClick={() => startEditLesson(lesson)}
                            className={`flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-lg border transition-all cursor-pointer group ${
                              isLab
                                ? "bg-slate-50/70 border-brand-teal/25 hover:border-brand-teal"
                                : "bg-white border-slate-200 hover:border-brand-teal/50 hover:bg-slate-50/60"
                            }`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div
                                className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                                  isLab
                                    ? "bg-brand-teal text-white"
                                    : "bg-brand-teal/10 text-brand-teal"
                                }`}
                              >
                                <i
                                  className={`fas ${
                                    isLab
                                      ? "fa-terminal"
                                      : lesson.type === "QUIZ"
                                      ? "fa-check-double"
                                      : lesson.type === "READING"
                                      ? "fa-file-lines"
                                      : "fa-play"
                                  } text-xs`}
                                ></i>
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="font-semibold text-sm text-brand-dark group-hover:text-brand-teal transition-colors">
                                    {mIdx + 1}.{lIdx + 1} {lesson.title}
                                  </span>
                                  {renderLessonTypeBadge(lesson)}
                                  {lesson.isFree && (
                                    <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 font-mono text-[10px] font-semibold">
                                      FREE PREVIEW
                                    </span>
                                  )}
                                </div>
                                {lesson.description && (
                                  <p className="text-xs text-slate-500 truncate max-w-xl mt-0.5">
                                    {lesson.description}
                                  </p>
                                )}
                              </div>
                            </div>

                            <div
                              className="flex items-center gap-1.5"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                onClick={() => startEditLesson(lesson)}
                                className="px-3 py-1 rounded-md bg-brand-teal/10 hover:bg-brand-teal hover:text-white text-brand-teal text-xs font-semibold transition-colors"
                              >
                                Configure
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteLesson(lesson.id)}
                                className="p-1.5 text-slate-400 hover:text-red-600 rounded hover:bg-red-50 transition-colors"
                                title="Delete Lesson"
                              >
                                <i className="fas fa-trash-alt text-xs"></i>
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {/* Quick Add Content Bar inside each Module */}
                  <div className="pt-2 flex flex-wrap items-center justify-between gap-2 border-t border-dashed border-slate-200">
                    <span className="text-[11px] font-mono text-slate-400 uppercase tracking-wider">
                      + Add Content to Module {String(mIdx + 1).padStart(2, "0")}:
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setLessonModal({
                            isOpen: true,
                            title: "",
                            moduleId: module.id,
                            type: "JUPYTER_LAB",
                          })
                        }
                        className="px-3 py-1.5 rounded-md bg-brand-teal hover:bg-[#006066] text-white text-xs font-semibold flex items-center gap-1.5 shadow-2xs transition-colors"
                      >
                        <i className="fas fa-terminal text-[10px]"></i>
                        <span>+ Interactive Jupyter Lab</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setLessonModal({
                            isOpen: true,
                            title: "",
                            moduleId: module.id,
                            type: "VIDEO",
                          })
                        }
                        className="px-2.5 py-1.5 rounded-md bg-slate-100 hover:bg-slate-200 text-brand-dark text-xs font-medium flex items-center gap-1 transition-colors"
                      >
                        <i className="fas fa-play text-[10px] text-brand-teal"></i>
                        <span>+ Video</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setLessonModal({
                            isOpen: true,
                            title: "",
                            moduleId: module.id,
                            type: "READING",
                          })
                        }
                        className="px-2.5 py-1.5 rounded-md bg-slate-100 hover:bg-slate-200 text-brand-dark text-xs font-medium flex items-center gap-1 transition-colors"
                      >
                        <i className="fas fa-file-lines text-[10px] text-brand-teal"></i>
                        <span>+ Reading</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setLessonModal({
                            isOpen: true,
                            title: "",
                            moduleId: module.id,
                            type: "QUIZ",
                          })
                        }
                        className="px-2.5 py-1.5 rounded-md bg-slate-100 hover:bg-slate-200 text-brand-dark text-xs font-medium flex items-center gap-1 transition-colors"
                      >
                        <i className="fas fa-check-double text-[10px] text-brand-teal"></i>
                        <span>+ Quiz</span>
                      </button>
                    </div>
                  </div>
                </div>
            </ModuleReorderItem>
          );
        })}

        {modules.length === 0 && (
          <div className="text-center py-12 bg-white border-2 border-dashed border-slate-200 rounded-xl space-y-3">
            <div className="w-12 h-12 rounded-full bg-brand-teal/10 text-brand-teal flex items-center justify-center mx-auto">
              <i className="fas fa-layer-group text-lg"></i>
            </div>
            <div>
              <p className="text-sm font-bold text-brand-dark">
                No curriculum modules yet
              </p>
              <p className="text-xs text-slate-500 mt-0.5">
                Start by creating Module 01 and adding your first Interactive Jupyter Lab or Video lesson.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setModuleModal({ isOpen: true, title: "" })}
              className="px-4 py-2 rounded-lg bg-brand-teal text-white text-xs font-semibold hover:bg-[#006066]"
            >
              + Create First Module
            </button>
          </div>
        )}
      </Reorder.Group>

      {/* Add Module Modal */}
      <Modal
        isOpen={moduleModal.isOpen}
        onClose={() => setModuleModal({ ...moduleModal, isOpen: false })}
        title="Add Curriculum Module"
      >
        <form onSubmit={handleAddModule} className="space-y-4">
          <div>
            <label className="block text-xs font-bold uppercase text-slate-500 mb-1">
              Module Title
            </label>
            <input
              type="text"
              required
              autoFocus
              className="w-full px-3.5 py-2 border border-slate-200 rounded-lg text-sm focus:border-brand-teal outline-none"
              placeholder="e.g. Module 1: Data Wrangling & Cleaning with Pandas"
              value={moduleModal.title}
              onChange={(e) =>
                setModuleModal({ ...moduleModal, title: e.target.value })
              }
            />
          </div>
          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={() => setModuleModal({ ...moduleModal, isOpen: false })}
              className="flex-1 px-4 py-2 border border-slate-200 text-slate-600 rounded-lg text-xs font-semibold hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="flex-1 px-4 py-2 bg-brand-teal text-white rounded-lg text-xs font-semibold hover:bg-[#006066] disabled:opacity-50"
            >
              {isSubmitting ? "Creating..." : "Create Module"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Add Lesson Modal */}
      <Modal
        isOpen={lessonModal.isOpen}
        onClose={() => setLessonModal({ ...lessonModal, isOpen: false })}
        title="Add Curriculum Content"
      >
        <form onSubmit={handleAddLesson} className="space-y-4">
          <div>
            <label className="block text-xs font-bold uppercase text-slate-500 mb-1">
              Content Type
            </label>
            <select
              className="w-full px-3.5 py-2 border border-slate-200 rounded-lg text-sm focus:border-brand-teal outline-none bg-white"
              value={lessonModal.type}
              onChange={(e) =>
                setLessonModal({ ...lessonModal, type: e.target.value })
              }
            >
              <option value="JUPYTER_LAB">
                Interactive Jupyter Lab (Python 3.11 .ipynb + Autograder)
              </option>
              <option value="VIDEO">Video Walkthrough Lesson</option>
              <option value="READING">Technical Reading (Markdown)</option>
              <option value="QUIZ">Knowledge Check Quiz</option>
              <option value="ASSIGNMENT">Standard Project / Assignment</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold uppercase text-slate-500 mb-1">
              Title
            </label>
            <input
              type="text"
              required
              autoFocus
              className="w-full px-3.5 py-2 border border-slate-200 rounded-lg text-sm focus:border-brand-teal outline-none"
              placeholder={
                lessonModal.type === "JUPYTER_LAB"
                  ? "e.g. Lab: Handling Missing Data & Outliers in Pandas"
                  : "e.g. Vectorized Operations in NumPy"
              }
              value={lessonModal.title}
              onChange={(e) =>
                setLessonModal({ ...lessonModal, title: e.target.value })
              }
            />
          </div>
          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={() => setLessonModal({ ...lessonModal, isOpen: false })}
              className="flex-1 px-4 py-2 border border-slate-200 text-slate-600 rounded-lg text-xs font-semibold hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="flex-1 px-4 py-2 bg-brand-teal text-white rounded-lg text-xs font-semibold hover:bg-[#006066] disabled:opacity-50"
            >
              {isSubmitting ? "Adding..." : "Create & Configure"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Quiz Title Modal */}
      <Modal
        isOpen={quizModal.isOpen}
        onClose={() => setQuizModal({ ...quizModal, isOpen: false })}
        title={quizModal.quizId ? "Rename Quiz" : "Create Quiz"}
      >
        <form onSubmit={submitQuizTitle} className="space-y-4">
          <div>
            <label className="block text-xs font-bold uppercase text-slate-500 mb-1">
              Quiz Title
            </label>
            <input
              type="text"
              required
              autoFocus
              className="w-full px-3.5 py-2 border border-slate-200 rounded-lg text-sm outline-none"
              value={quizModal.title}
              onChange={(e) =>
                setQuizModal({ ...quizModal, title: e.target.value })
              }
            />
          </div>
          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={() => setQuizModal({ ...quizModal, isOpen: false })}
              className="flex-1 px-4 py-2 border border-slate-200 text-slate-600 rounded-lg text-xs font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="flex-1 px-4 py-2 bg-brand-teal text-white rounded-lg text-xs font-semibold"
            >
              {isSubmitting ? "Saving..." : "Save Quiz"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Assignment Modal */}
      <Modal
        isOpen={assignmentModal.isOpen}
        onClose={() =>
          setAssignmentModal({ ...assignmentModal, isOpen: false })
        }
        title="Configure Assignment"
      >
        <form onSubmit={handleSaveAssignment} className="space-y-4">
          <div>
            <label className="block text-xs font-bold uppercase text-slate-500 mb-1">
              Assignment Title
            </label>
            <input
              type="text"
              required
              className="w-full px-3.5 py-2 border border-slate-200 rounded-lg text-sm outline-none"
              value={assignmentModal.title}
              onChange={(e) =>
                setAssignmentModal({
                  ...assignmentModal,
                  title: e.target.value,
                })
              }
            />
          </div>
          <div>
            <label className="block text-xs font-bold uppercase text-slate-500 mb-1">
              Instructions
            </label>
            <textarea
              rows={4}
              required
              className="w-full px-3.5 py-2 border border-slate-200 rounded-lg text-sm outline-none"
              value={assignmentModal.description}
              onChange={(e) =>
                setAssignmentModal({
                  ...assignmentModal,
                  description: e.target.value,
                })
              }
            />
          </div>
          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={() =>
                setAssignmentModal({ ...assignmentModal, isOpen: false })
              }
              className="flex-1 px-4 py-2 border border-slate-200 text-slate-600 rounded-lg text-xs font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="flex-1 px-4 py-2 bg-brand-teal text-white rounded-lg text-xs font-semibold"
            >
              {isSubmitting ? "Saving..." : "Save Assignment"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Confirm Delete Modal */}
      <ConfirmModal
        isOpen={confirmModal.isOpen}
        onClose={() => setConfirmModal({ ...confirmModal, isOpen: false })}
        onConfirm={confirmModal.onConfirm}
        title={confirmModal.title}
        message={confirmModal.message}
      />
    </div>
  );
}

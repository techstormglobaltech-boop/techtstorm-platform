"use client";
import { useState, useEffect, useMemo } from "react";
import { markLessonComplete, saveLessonNotebook } from "@/app/actions/lesson";
import { useRouter, useSearchParams } from "next/navigation";
import JupyterLabWorkbench from "./JupyterLabWorkbench";
import { submitAssignment } from "@/app/actions/submissions";
import toast from "react-hot-toast";

interface LessonPlayerProps {
  course: any;
}

export default function LessonPlayer({ course }: LessonPlayerProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [activeLesson, setActiveLesson] = useState<any>(null);
  const [isCompleting, setIsCompleting] = useState(false);
  const [isSubmittingAssignment, setIsSubmittingAssignment] = useState(false);

  const allLessons = useMemo(() => {
    if (!course?.modules?.length) return [];
    const list: any[] = [];
    for (const mod of course.modules) {
      for (const lesson of mod.lessons || []) {
        list.push(lesson);
      }
    }
    return list;
  }, [course]);

  const findInitialLesson = () => {
    if (!course?.modules?.length) return null;

    const requestedLessonId = searchParams.get("lessonId");
    if (requestedLessonId) {
      for (const mod of course.modules) {
        const found = mod.lessons?.find((l: any) => l.id === requestedLessonId);
        if (found) return found;
      }
    }

    for (const mod of course.modules) {
      for (const lesson of mod.lessons || []) {
        if (!lesson.userProgress?.[0]?.isCompleted) return lesson;
      }
    }
    return course.modules[0]?.lessons?.[0] || null;
  };

  useEffect(() => {
    if (course && !activeLesson) {
      const lesson = findInitialLesson();
      if (lesson) {
        setActiveLesson(lesson);
      }
    } else if (course && activeLesson) {
      for (const mod of course.modules || []) {
        const updated = mod.lessons?.find((l: any) => l.id === activeLesson.id);
        if (updated) {
          setActiveLesson(updated);
          break;
        }
      }
    }
  }, [course]);

  const handleAssignmentSubmit = async (
    assignmentId: string,
    customContent: string,
    fileUrl?: string | null
  ) => {
    if (!customContent && !fileUrl) {
      throw new Error("Please provide code or attach a file.");
    }
    setIsSubmittingAssignment(true);

    const result = await submitAssignment(assignmentId, customContent, fileUrl);
    setIsSubmittingAssignment(false);

    if (!result.success) {
      throw new Error(result.error || "Failed to sync notebook to cloud");
    }

    let isDraft = false;
    try {
      const parsed = JSON.parse(customContent);
      if (parsed?.isDraft) {
        isDraft = true;
      }
    } catch {}

    if (!isDraft) {
      toast.success("Lab submitted to your mentor!");
    }

    const nowIso = new Date().toISOString();
    setActiveLesson((prev: any) => {
      if (!prev) return prev;
      const currentAssignment = prev.assignments?.[0];
      if (!currentAssignment) return prev;
      return {
        ...prev,
        assignments: [
          {
            ...currentAssignment,
            submissions: [
              {
                ...(currentAssignment.submissions?.[0] || {}),
                status: isDraft
                  ? currentAssignment.submissions?.[0]?.status || "PENDING"
                  : "PENDING",
                content: customContent,
                fileUrl: fileUrl || null,
                grade: isDraft
                  ? currentAssignment.submissions?.[0]?.grade ?? null
                  : null,
                updatedAt: nowIso,
                submittedAt:
                  isDraft && currentAssignment.submissions?.[0]?.submittedAt
                    ? currentAssignment.submissions[0].submittedAt
                    : nowIso,
              },
            ],
          },
        ],
      };
    });
    router.refresh();
  };

  const handleNotebookCloudSave = async (lessonId: string, content: string) => {
    const result = await saveLessonNotebook(lessonId, content);
    if (!result.success) {
      throw new Error(result.error || "Failed to sync notebook to cloud");
    }

    const updatedAt = result.updatedAt || new Date().toISOString();
    setActiveLesson((prev: any) => {
      if (!prev || prev.id !== lessonId) return prev;
      const existingProgress = prev.userProgress?.[0] || { isCompleted: false };
      return {
        ...prev,
        userProgress: [
          {
            ...existingProgress,
            notebookState: content,
            updatedAt,
          },
        ],
      };
    });
  };

  const handleComplete = async () => {
    if (!activeLesson) return;
    setIsCompleting(true);
    const isCurrentlyCompleted = activeLesson.userProgress?.[0]?.isCompleted;
    const newStatus = !isCurrentlyCompleted;

    await markLessonComplete(activeLesson.id, newStatus);

    setActiveLesson((prev: any) => {
      if (!prev) return null;
      const existingProgress = prev.userProgress?.[0] || {};
      return {
        ...prev,
        userProgress: [{ ...existingProgress, isCompleted: newStatus }],
      };
    });
    setIsCompleting(false);

    if (newStatus) {
      toast.success("Lesson completed!");
    }
    router.refresh();
  };

  if (!activeLesson) {
    return (
      <div className="flex items-center justify-center h-screen bg-slate-50 text-slate-500 font-sans text-sm">
        <i className="fas fa-circle-notch fa-spin text-sky-600 mr-2.5"></i>
        Loading interactive workbench...
      </div>
    );
  }

  return (
    <JupyterLabWorkbench
      course={course}
      activeLesson={activeLesson}
      allLessons={allLessons}
      onSelectLesson={(lesson) => setActiveLesson(lesson)}
      onMarkComplete={handleComplete}
      isCompleting={isCompleting}
      onSubmitLab={handleAssignmentSubmit}
      onSaveNotebook={handleNotebookCloudSave}
      isSubmittingLab={isSubmittingAssignment}
    />
  );
}

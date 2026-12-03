"use client";
import { useState, useEffect, useMemo } from "react";
import { markLessonComplete } from "@/app/actions/lesson";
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

  // Flatten all lessons in curriculum order for Prev / Next navigation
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

  // Find requested lesson via ?lessonId=, or first uncompleted lesson, or first lesson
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
      // Sync updated activeLesson data when course refreshes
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
      toast.error("Please provide code or attach a file.");
      return;
    }
    setIsSubmittingAssignment(true);

    const result = await submitAssignment(assignmentId, customContent, fileUrl);
    setIsSubmittingAssignment(false);

    if (result.success) {
      let isDraft = false;
      try {
        const parsed = JSON.parse(customContent);
        if (parsed?.isDraft) {
          isDraft = true;
        }
      } catch {}

      if (isDraft) {
        toast.success("Progress saved to cloud account!");
      } else {
        toast.success("Lab submitted to your mentor!");
      }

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
                  submittedAt:
                    isDraft && currentAssignment.submissions?.[0]?.submittedAt
                      ? currentAssignment.submissions[0].submittedAt
                      : new Date().toISOString(),
                },
              ],
            },
          ],
        };
      });
      router.refresh();
    } else {
      toast.error("Failed to submit lab");
    }
  };

  const handleComplete = async () => {
    if (!activeLesson) return;
    setIsCompleting(true);
    const isCurrentlyCompleted = activeLesson.userProgress?.[0]?.isCompleted;
    const newStatus = !isCurrentlyCompleted;

    await markLessonComplete(activeLesson.id, newStatus);

    setActiveLesson((prev: any) => {
      if (!prev) return null;
      return {
        ...prev,
        userProgress: [{ isCompleted: newStatus }],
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
      isSubmittingLab={isSubmittingAssignment}
    />
  );
}

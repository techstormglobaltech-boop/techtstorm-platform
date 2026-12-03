"use server";

import { fetchApi } from "@/lib/api-client";
import { revalidatePath } from "next/cache";

export interface QuizSubmissionResult {
  success?: boolean;
  error?: string;
  score?: number;
  totalQuestions?: number;
  percentage?: number;
  passed?: boolean;
}

// SERVER-GRADED QUIZ SUBMISSION
export async function submitQuizResult(
  quizId: string,
  answers: Record<string, string>
): Promise<QuizSubmissionResult> {
  try {
    const attempt: any = await fetchApi(`/students/quizzes/${quizId}/submit`, {
      method: "POST",
      body: JSON.stringify({ answers }),
    });
    revalidatePath("/mentee/grades");
    return {
      success: true,
      score: attempt?.score ?? 0,
      totalQuestions: attempt?.totalQuestions ?? 0,
      percentage: attempt?.percentage ?? 0,
      passed: Boolean(attempt?.passed),
    };
  } catch (error) {
    console.error("Quiz submission error:", error);
    return { error: "Failed to grade quiz submission" };
  }
}

// ASSIGNMENT SUBMISSION
export async function submitAssignment(
  assignmentId: string,
  content: string,
  fileUrl?: string | null
) {
  try {
    await fetchApi(`/students/assignments/${assignmentId}/submit`, {
      method: "POST",
      body: JSON.stringify({ content, fileUrl: fileUrl || null }),
    });
    return { success: true };
  } catch (error) {
    console.error("Assignment submission error:", error);
    return { error: "Failed to submit assignment" };
  }
}

// MENTOR: FETCH SUBMISSIONS
export async function getSubmissionsForMentor(courseId: string) {
  try {
    const list: any = await fetchApi(`/courses/${courseId}/submissions`, {
      cache: "no-store",
    });
    if (!Array.isArray(list)) return [];
    return list.filter((sub: any) => {
      try {
        const parsed = JSON.parse(sub.content);
        if (parsed?.isDraft === true) return false;
      } catch {}
      return true;
    });
  } catch (error) {
    console.error("Failed to fetch submissions:", error);
    return [];
  }
}

// MENTOR: GRADE SUBMISSION
export async function gradeSubmission(
  submissionId: string,
  data: { grade: string; feedback: string },
  courseId: string
) {
  try {
    await fetchApi(`/courses/submissions/${submissionId}/grade`, {
      method: "POST",
      body: JSON.stringify(data),
    });
    revalidatePath(`/mentor/courses/${courseId}/submissions`);
    return { success: true };
  } catch (error) {
    console.error("Grading error:", error);
    return { error: "Failed to grade submission" };
  }
}

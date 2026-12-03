"use server";

import { fetchApi } from "@/lib/api-client";

export async function askAiTutor(code: string, assignmentDescription: string) {
  try {
    const response = await fetchApi("/ai/code-review", {
      method: "POST",
      body: JSON.stringify({ code, assignmentDescription }),
    });
    return { success: true, feedback: response.feedback };
  } catch (error) {
    console.error("AI Tutor error:", error);
    return { success: false, error: "Failed to connect to AI Tutor" };
  }
}

export async function generateAiJupyterLab(
  title: string,
  description?: string,
  difficulty?: string
) {
  try {
    const config = await fetchApi("/ai/generate-lab", {
      method: "POST",
      body: JSON.stringify({ title, description, difficulty }),
    });
    return { success: true, config };
  } catch (error) {
    console.warn("AI Lab Generation error:", error);
    return { success: false, error: "Failed to generate lab configuration" };
  }
}

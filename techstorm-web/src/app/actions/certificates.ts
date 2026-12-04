"use server";

import { fetchApi } from "@/lib/api-client";

export async function issueCourseCertificate(courseId: string) {
  try {
    const cert = await fetchApi(`/certificates/courses/${courseId}/issue`, {
      method: "POST",
    });
    return { success: true, certificate: cert };
  } catch (error: any) {
    console.error("Certificate issuance error:", error);
    return { error: error?.message || "Failed to issue certificate" };
  }
}

export async function getMyCertificates() {
  try {
    return await fetchApi("/certificates/my", { cache: "no-store" });
  } catch (error) {
    console.error("Failed to fetch certificates:", error);
    return [];
  }
}

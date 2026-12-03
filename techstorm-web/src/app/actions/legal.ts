"use server";

import { fetchApi } from "@/lib/api-client";
import { revalidatePath } from "next/cache";

export type LegalDocType = "PRIVACY_POLICY" | "TERMS_OF_SERVICE";

export async function getLegalDocument(type: LegalDocType) {
  try {
    return await fetchApi(`/legal/${type}`, { cache: "no-store" });
  } catch (error) {
    console.error("Failed to fetch legal document:", error);
    return null;
  }
}

export async function updateLegalDocument(
  type: LegalDocType,
  data: { title: string; content: string }
) {
  try {
    const updated = await fetchApi(`/legal/${type}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
    revalidatePath("/privacy");
    revalidatePath("/terms");
    return { success: true, document: updated };
  } catch (error: any) {
    console.error("Failed to update legal document:", error);
    return { error: error?.message || "Failed to save document" };
  }
}

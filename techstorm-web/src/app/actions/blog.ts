"use server";

import { fetchApi } from "@/lib/api-client";
import { revalidatePath } from "next/cache";

export async function getAllAdminBlogPosts() {
  try {
    return await fetchApi("/blog/admin/all", { cache: "no-store" });
  } catch (error) {
    console.error("Failed to fetch admin blog posts:", error);
    return [];
  }
}

export async function saveBlogPost(
  id: string | null,
  data: {
    title: string;
    excerpt: string;
    content: string;
    coverImage: string;
    tags: string[];
    isPublished: boolean;
  }
) {
  try {
    const endpoint = id ? `/blog/${id}` : "/blog";
    const method = id ? "PATCH" : "POST";
    const post = await fetchApi(endpoint, {
      method,
      body: JSON.stringify(data),
    });
    revalidatePath("/blog");
    revalidatePath("/admin/blog");
    return { success: true, post };
  } catch (error: any) {
    console.error("Failed to save blog post:", error);
    return { error: error?.message || "Failed to save blog post" };
  }
}

export async function deleteBlogPost(id: string) {
  try {
    await fetchApi(`/blog/${id}`, { method: "DELETE" });
    revalidatePath("/blog");
    revalidatePath("/admin/blog");
    return { success: true };
  } catch (error: any) {
    console.error("Failed to delete blog post:", error);
    return { error: error?.message || "Failed to delete blog post" };
  }
}

export async function enhanceBlogWithAi(outline: string) {
  try {
    const data = await fetchApi("/blog/ai/enhance", {
      method: "POST",
      body: JSON.stringify({ outline }),
    });
    return { success: true, data };
  } catch (error: any) {
    console.error("AI blog enhancement failed:", error);
    return { error: error?.message || "AI drafting failed" };
  }
}

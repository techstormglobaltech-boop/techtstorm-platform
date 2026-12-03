"use server";

import { fetchApi } from "@/lib/api-client";

export async function getHomeData() {
  try {
    return await fetchApi("/public/home");
  } catch (error: any) {
    console.warn("Home data fetch warning:", error?.message || "API unreachable");
    return null;
  }
}

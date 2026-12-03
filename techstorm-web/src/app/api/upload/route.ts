import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { supabaseAdmin } from "@/lib/supabase";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

const ALLOWED_BUCKETS = new Set(["course-content", "submissions"]);
const MAX_AUTHENTICATED_BYTES = 25 * 1024 * 1024; // 25 MB
const MAX_INVITE_AVATAR_BYTES = 5 * 1024 * 1024; // 5 MB

const BLOCKED_EXTENSIONS = new Set([
  ".html",
  ".htm",
  ".xhtml",
  ".svg",
  ".svgz",
  ".js",
  ".mjs",
  ".cjs",
  ".jsx",
  ".php",
  ".phtml",
  ".exe",
  ".dll",
  ".bat",
  ".cmd",
  ".sh",
  ".ps1",
  ".vbs",
]);

const BLOCKED_MIME_TYPES = new Set([
  "text/html",
  "application/xhtml+xml",
  "image/svg+xml",
  "text/javascript",
  "application/javascript",
  "application/x-javascript",
  "application/x-httpd-php",
  "application/x-msdownload",
]);

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
]);

async function verifyInviteToken(inviteToken: string): Promise<boolean> {
  if (!inviteToken || inviteToken.length > 2048) return false;
  try {
    const res = await fetch(`${API_URL}/auth/verify-invite`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: inviteToken }),
      cache: "no-store",
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const file = formData.get("file");
    const requestedBucket = (formData.get("bucket")?.toString() || "course-content").trim();
    const inviteToken = formData.get("inviteToken")?.toString()?.trim() || "";

    const session = await auth();
    const isAuthenticated = Boolean(session?.user && session.error !== "SessionExpired");
    let isInviteUpload = false;

    if (!isAuthenticated) {
      if (inviteToken && (await verifyInviteToken(inviteToken))) {
        isInviteUpload = true;
      } else {
        return NextResponse.json({ error: "Authentication required to upload files." }, { status: 401 });
      }
    }

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "No file uploaded." }, { status: 400 });
    }

    if (!ALLOWED_BUCKETS.has(requestedBucket)) {
      return NextResponse.json({ error: "Invalid storage bucket." }, { status: 400 });
    }

    if (isInviteUpload && requestedBucket !== "course-content") {
      return NextResponse.json({ error: "Invalid bucket for onboarding upload." }, { status: 403 });
    }

    const maxBytes = isInviteUpload ? MAX_INVITE_AVATAR_BYTES : MAX_AUTHENTICATED_BYTES;
    if (file.size <= 0 || file.size > maxBytes) {
      return NextResponse.json(
        { error: `File size exceeds the ${Math.round(maxBytes / (1024 * 1024))}MB limit.` },
        { status: 413 }
      );
    }

    const lowerName = file.name.toLowerCase();
    const dotIndex = lowerName.lastIndexOf(".");
    const ext = dotIndex !== -1 ? lowerName.slice(dotIndex) : "";
    const mimeType = (file.type || "").toLowerCase();

    if (BLOCKED_EXTENSIONS.has(ext) || BLOCKED_MIME_TYPES.has(mimeType)) {
      return NextResponse.json({ error: "This file type is not permitted." }, { status: 400 });
    }

    if (isInviteUpload && !ALLOWED_IMAGE_MIME_TYPES.has(mimeType)) {
      return NextResponse.json(
        { error: "Only JPG, PNG, WebP, GIF, or AVIF images are allowed for profile photos." },
        { status: 400 }
      );
    }

    const safeName = file.name.replace(/[^a-zA-Z0-9.-]/g, "_").slice(-80);
    const fileName = `${Date.now()}_${crypto.randomUUID()}_${safeName}`;

    const { error } = await supabaseAdmin.storage
      .from(requestedBucket)
      .upload(fileName, file, {
        cacheControl: "3600",
        upsert: false,
        contentType: file.type || "application/octet-stream",
      });

    if (error) {
      console.error("Supabase Upload Error:", error);
      return NextResponse.json({ error: "Upload failed." }, { status: 500 });
    }

    const { data: publicUrlData } = supabaseAdmin.storage
      .from(requestedBucket)
      .getPublicUrl(fileName);

    return NextResponse.json({
      success: true,
      url: publicUrlData.publicUrl,
      name: file.name,
      type: file.type,
      size: file.size,
    });
  } catch (error) {
    console.error("Upload Handler Error:", error);
    return NextResponse.json({ error: "Server error during upload." }, { status: 500 });
  }
}

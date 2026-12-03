import Link from "next/link";
import type { Metadata } from "next";
import { auth } from "@/auth";
import { redirect } from "next/navigation";
import AcceptInviteClient from "./AcceptInviteClient";

export const metadata: Metadata = {
  title: "Invite - Accept",
};

export default async function AcceptInvitePage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;

  if (!token) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 text-center">
        <div className="bg-white p-10 rounded-3xl shadow-xl border border-slate-100 max-w-md">
          <h1 className="text-2xl font-bold text-red-500 mb-4">Invalid Link</h1>
          <p className="text-slate-500">The invitation link is missing or malformed.</p>
          <Link href="/" className="mt-6 inline-block text-brand-teal font-bold hover:underline">
            Return Home
          </Link>
        </div>
      </div>
    );
  }

  const session = await auth();
  if (!session?.user || session.error === "SessionExpired") {
    redirect(`/login?callbackUrl=${encodeURIComponent(`/invite/accept?token=${token}`)}`);
  }

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6 text-center">
      <AcceptInviteClient token={token} />
    </div>
  );
}

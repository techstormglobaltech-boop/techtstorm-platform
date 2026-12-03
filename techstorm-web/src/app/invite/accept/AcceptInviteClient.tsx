"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { acceptInvitation } from "@/app/actions/invitations";

interface AcceptInviteClientProps {
  token: string;
}

export default function AcceptInviteClient({ token }: AcceptInviteClientProps) {
  const [isPending, startTransition] = useTransition();
  const [courseId, setCourseId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleAccept = () => {
    setError(null);
    startTransition(async () => {
      const result = await acceptInvitation(token);
      if (result.error) {
        setError(result.error);
      } else if (result.courseId) {
        setCourseId(result.courseId);
      }
    });
  };

  if (courseId) {
    return (
      <div className="max-w-md bg-white p-10 rounded-3xl shadow-xl border border-slate-100">
        <div className="w-20 h-20 bg-green-100 text-green-600 rounded-full flex items-center justify-center mx-auto mb-6 text-3xl">
          <i className="fas fa-check-circle"></i>
        </div>
        <h1 className="text-3xl font-bold text-brand-dark mb-4">Welcome Aboard!</h1>
        <p className="text-slate-500 mb-8">
          Your invitation has been accepted. You are now enrolled in your new course.
        </p>
        <Link
          href={`/learn/${courseId}`}
          className="block w-full bg-brand-teal text-white font-bold py-4 rounded-xl hover:bg-[#006066] transition-all shadow-lg shadow-brand-teal/20"
        >
          Go to My Course
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-md bg-white p-10 rounded-3xl shadow-xl border border-slate-100">
      <div className="w-20 h-20 bg-brand-teal/10 text-brand-teal rounded-full flex items-center justify-center mx-auto mb-6 text-3xl">
        <i className="fas fa-envelope-open-text"></i>
      </div>
      <h1 className="text-3xl font-bold text-brand-dark mb-3">Course Invitation</h1>
      <p className="text-slate-500 mb-6">
        You&apos;ve been invited to enroll in a TechStorm Global course. Click below to confirm your
        enrollment.
      </p>

      {error && (
        <div className="mb-6 rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-sm text-amber-800">
          {error}
        </div>
      )}

      <button
        type="button"
        onClick={handleAccept}
        disabled={isPending}
        className="w-full bg-brand-teal text-white font-bold py-4 rounded-xl hover:bg-[#006066] transition-all shadow-lg shadow-brand-teal/20 disabled:opacity-50"
      >
        {isPending ? "Enrolling..." : "Accept Invitation"}
      </button>

      <Link
        href="/"
        className="mt-5 inline-block text-sm text-slate-500 font-medium hover:text-brand-teal"
      >
        Return Home
      </Link>
    </div>
  );
}

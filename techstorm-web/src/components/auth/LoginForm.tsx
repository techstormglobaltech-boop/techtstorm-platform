"use client";

import { useActionState } from "react";
import { authenticate } from "@/app/actions/auth";
import Link from "next/link";

interface LoginFormProps {
  callbackUrl?: string;
  reason?: string;
  verified?: boolean;
  setupSuccess?: boolean;
}

export default function LoginForm({
  callbackUrl,
  reason,
  verified,
  setupSuccess,
}: LoginFormProps) {
  const [errorMessage, dispatch, isPending] = useActionState(authenticate, undefined);

  return (
    <div className="w-full max-w-md p-8 space-y-6 bg-white rounded-xl shadow-lg border border-slate-100">
      <div className="text-center">
        <h2 className="mt-2 text-3xl font-extrabold text-brand-dark">Welcome Back</h2>
        <p className="mt-2 text-sm text-text-gray">Sign in to your account</p>
      </div>

      {reason === "session_expired" && (
        <div className="rounded-lg bg-amber-50 border border-amber-200 px-4 py-3 text-sm text-amber-800">
          Your session has expired. Please sign in again to continue.
        </div>
      )}
      {verified && (
        <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-4 py-3 text-sm text-emerald-800">
          Email verified! You can now sign in to your account.
        </div>
      )}
      {setupSuccess && (
        <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-4 py-3 text-sm text-emerald-800">
          Account setup complete! Sign in with your new password.
        </div>
      )}

      <form action={dispatch} className="space-y-5">
        {callbackUrl && <input type="hidden" name="callbackUrl" value={callbackUrl} />}
        <div className="rounded-md shadow-sm space-y-4">
          <div>
            <label htmlFor="email" className="sr-only">
              Email address
            </label>
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
              className="appearance-none rounded-lg relative block w-full px-3 py-3 border border-gray-300 placeholder-gray-500 text-gray-900 focus:outline-none focus:ring-brand-teal focus:border-brand-teal focus:z-10 sm:text-sm"
              placeholder="Email address"
            />
          </div>
          <div>
            <label htmlFor="password" className="sr-only">
              Password
            </label>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              minLength={6}
              className="appearance-none rounded-lg relative block w-full px-3 py-3 border border-gray-300 placeholder-gray-500 text-gray-900 focus:outline-none focus:ring-brand-teal focus:border-brand-teal focus:z-10 sm:text-sm"
              placeholder="Password"
            />
          </div>
        </div>

        <div className="flex items-center justify-end">
          <div className="text-sm">
            <Link
              href="/forgot-password"
              className="font-medium text-brand-teal hover:text-[#006066]"
            >
              Forgot your password?
            </Link>
          </div>
        </div>

        <div>
          <button
            type="submit"
            disabled={isPending}
            className="group relative w-full flex justify-center py-3 px-4 border border-transparent text-sm font-medium rounded-lg text-white bg-brand-teal hover:bg-[#006066] focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-brand-teal disabled:opacity-50 transition-colors"
          >
            {isPending ? "Signing in..." : "Sign in"}
          </button>
        </div>

        <div className="min-h-6 flex items-center" aria-live="polite" aria-atomic="true">
          {errorMessage && <p className="text-sm text-red-500">{errorMessage}</p>}
        </div>
      </form>

      <div className="text-center text-sm">
        <p className="text-text-gray">
          Don&apos;t have an account?{" "}
          <Link href="/register" className="font-medium text-brand-teal hover:text-[#006066]">
            Sign up
          </Link>
        </p>
      </div>
    </div>
  );
}

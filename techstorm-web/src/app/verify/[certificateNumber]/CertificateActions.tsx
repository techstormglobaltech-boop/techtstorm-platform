"use client";

import toast from "react-hot-toast";

export default function CertificateActions() {
  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      toast.success("Verification link copied!");
    } catch {
      toast.error("Failed to copy link.");
    }
  };

  return (
    <div className="flex flex-wrap items-center justify-center gap-3 print:hidden">
      <button
        type="button"
        onClick={handleCopyLink}
        className="px-5 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-700 font-semibold text-sm hover:bg-slate-50 transition-colors flex items-center gap-2 shadow-xs"
      >
        <i className="fas fa-link text-brand-teal"></i>
        Copy Verification Link
      </button>
      <button
        type="button"
        onClick={() => window.print()}
        className="px-5 py-2.5 rounded-xl bg-brand-teal text-white font-semibold text-sm hover:bg-[#006066] transition-colors flex items-center gap-2 shadow-sm"
      >
        <i className="fas fa-print"></i>
        Print / Save PDF
      </button>
    </div>
  );
}

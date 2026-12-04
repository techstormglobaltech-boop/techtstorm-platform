import Link from "next/link";
import type { Metadata } from "next";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import CertificateActions from "./CertificateActions";

export const metadata: Metadata = {
  title: "Verify Post-Quantum Certificate | TechStorm Global",
  description:
    "Live cryptographic verification of TechStorm Global course certificates signed with NIST FIPS 204 (ML-DSA-65) and Ed25519.",
};

async function fetchVerification(certificateNumber: string) {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";
  try {
    const res = await fetch(
      `${apiUrl}/certificates/verify/${encodeURIComponent(certificateNumber)}`,
      { cache: "no-store" }
    );
    if (!res.ok) return null;
    return res.json();
  } catch {
    return null;
  }
}

export default async function VerifyCertificatePage({
  params,
}: {
  params: Promise<{ certificateNumber: string }>;
}) {
  const { certificateNumber } = await params;
  const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";
  const result = await fetchVerification(certificateNumber);

  if (!result || !result.certificate) {
    return (
      <>
        <Navbar />
        <main className="min-h-screen pt-32 pb-20 bg-slate-50 px-4 flex items-center justify-center">
          <div className="max-w-md w-full bg-white p-10 rounded-3xl border border-slate-200 shadow-sm text-center">
            <div className="w-16 h-16 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center mx-auto mb-5 text-2xl">
              <i className="fas fa-shield-alt"></i>
            </div>
            <h1 className="text-2xl font-bold text-brand-dark mb-2">Certificate Not Found</h1>
            <p className="text-slate-500 text-sm mb-6">
              No TechStorm Global credential matches ID{" "}
              <span className="font-mono font-semibold text-slate-700">{certificateNumber}</span>.
            </p>
            <Link
              href="/"
              className="inline-block px-6 py-3 bg-brand-teal text-white font-semibold rounded-xl hover:bg-[#006066] transition-colors"
            >
              Return Home
            </Link>
          </div>
        </main>
        <Footer />
      </>
    );
  }

  const { valid, certificate, cryptography } = result;
  const issuedDate = new Date(certificate.issuedAt).toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  return (
    <>
      <div className="print:hidden">
        <Navbar />
      </div>
      <main className="min-h-screen pt-28 pb-20 bg-slate-50 px-4">
        <div className="max-w-4xl mx-auto space-y-6">
          {/* Live Cryptographic Verification Status */}
          <div
            className={`rounded-2xl border p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
              valid
                ? "bg-emerald-50/90 border-emerald-200 text-emerald-950"
                : "bg-rose-50 border-rose-200 text-rose-950"
            }`}
          >
            <div className="flex items-center gap-3.5">
              <div
                className={`w-11 h-11 rounded-xl flex items-center justify-center text-lg shrink-0 ${
                  valid ? "bg-emerald-600 text-white" : "bg-rose-600 text-white"
                }`}
              >
                <i className={`fas ${valid ? "fa-check-double" : "fa-exclamation-triangle"}`}></i>
              </div>
              <div>
                <p className="font-bold text-sm sm:text-base">
                  {valid
                    ? "Cryptographically Verified (Post-Quantum Safe)"
                    : "Signature Verification Failed"}
                </p>
                <p className="text-xs opacity-80">
                  Signed with {cryptography.standard} • Key ID:{" "}
                  <span className="font-mono">{cryptography.keyId}</span>
                </p>
              </div>
            </div>
            <span
              className={`px-3 py-1 rounded-full text-xs font-mono font-bold self-start sm:self-center ${
                valid
                  ? "bg-emerald-600/15 text-emerald-800 border border-emerald-300"
                  : "bg-rose-600/15 text-rose-800 border border-rose-300"
              }`}
            >
              {certificate.certificateNumber}
            </span>
          </div>

          {/* Printable Certificate Card */}
          <div className="bg-white rounded-3xl border-2 border-slate-200 shadow-lg overflow-hidden relative">
            <div className="h-2.5 bg-gradient-to-r from-brand-teal via-sky-500 to-brand-amber"></div>
            <div className="p-8 sm:p-14 text-center space-y-6">
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-brand-teal/10 text-brand-teal text-xs font-bold uppercase tracking-widest">
                <i className="fas fa-award"></i>
                Certificate of Completion
              </div>

              <div className="space-y-2">
                <p className="text-sm uppercase tracking-widest text-slate-400 font-semibold">
                  This certifies that
                </p>
                <h1 className="text-3xl sm:text-5xl font-extrabold text-brand-dark tracking-tight">
                  {certificate.recipientName}
                </h1>
              </div>

              <div className="space-y-2 max-w-2xl mx-auto">
                <p className="text-sm text-slate-500">has successfully completed all requirements for</p>
                <h2 className="text-xl sm:text-2xl font-bold text-brand-teal">
                  {certificate.courseTitle}
                </h2>
              </div>

              <div className="pt-6 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-3 gap-6 text-left max-w-2xl mx-auto">
                <div>
                  <p className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
                    Issuer
                  </p>
                  <p className="font-bold text-slate-800 text-sm mt-0.5">{certificate.issuer}</p>
                </div>
                <div>
                  <p className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
                    Lead Instructor
                  </p>
                  <p className="font-bold text-slate-800 text-sm mt-0.5">
                    {certificate.instructorName}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
                    Date Issued
                  </p>
                  <p className="font-bold text-slate-800 text-sm mt-0.5">{issuedDate}</p>
                </div>
              </div>
            </div>
          </div>

          <CertificateActions />

          {/* Cryptographic Proof Details */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4 print:hidden">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <h3 className="font-bold text-slate-800 text-sm flex items-center gap-2">
                <i className="fas fa-lock text-brand-teal"></i>
                Post-Quantum Cryptographic Proof
              </h3>
              <a
                href={`${apiUrl}/certificates/public-keys`}
                target="_blank"
                rel="noreferrer"
                className="text-xs font-semibold text-brand-teal hover:underline"
              >
                Inspect Public JWKS (RFC 9964 AKP + OKP) →
              </a>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-700">NIST FIPS 204 (ML-DSA-65)</span>
                  <span
                    className={`font-semibold ${
                      cryptography.mlDsa65Valid ? "text-emerald-600" : "text-rose-600"
                    }`}
                  >
                    {cryptography.mlDsa65Valid ? "VALID" : "INVALID"}
                  </span>
                </div>
                <p className="text-slate-500">
                  Signature Size: {cryptography.mlDsaSignatureBytes} bytes (Quantum-Resistant Lattice)
                </p>
                <p className="font-mono text-[11px] text-slate-400 break-all">
                  {cryptography.mlDsaSignaturePreview}
                </p>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-700">RFC 8032 (Ed25519 Hybrid)</span>
                  <span
                    className={`font-semibold ${
                      cryptography.ed25519Valid ? "text-emerald-600" : "text-rose-600"
                    }`}
                  >
                    {cryptography.ed25519Valid ? "VALID" : "INVALID"}
                  </span>
                </div>
                <p className="text-slate-500">
                  Signature Size: {cryptography.ed25519SignatureBytes} bytes (Classical Defense-in-Depth)
                </p>
                <p className="font-mono text-[11px] text-slate-400 break-all">
                  {cryptography.ed25519SignaturePreview}
                </p>
              </div>
            </div>
          </div>
        </div>
      </main>
      <div className="print:hidden">
        <Footer />
      </div>
    </>
  );
}

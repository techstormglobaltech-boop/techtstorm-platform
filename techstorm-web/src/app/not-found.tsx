import Link from "next/link";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";

export default function NotFound() {
  return (
    <div className="flex flex-col min-h-screen bg-white">
      {/* Standard Header Navigation */}
      <Navbar />

      {/* Main 404 Section */}
      <main className="flex-grow flex items-center justify-center pt-28 pb-16 px-6">
        <div className="max-w-xl w-full text-center">
          {/* Subtle clean badge */}
          <span className="inline-block text-xs sm:text-sm font-semibold tracking-wider uppercase text-brand-teal bg-teal-50 px-3.5 py-1.5 rounded-full border border-teal-100 mb-6">
            404 error
          </span>

          {/* Heading */}
          <h1 className="text-4xl sm:text-5xl font-bold text-slate-900 tracking-tight mb-4">
            Page not found
          </h1>

          {/* Description */}
          <p className="text-base sm:text-lg text-slate-600 leading-relaxed mb-8 max-w-md mx-auto">
            Sorry, we couldn&apos;t find the page you&apos;re looking for. The link may be broken, or the page might have been moved.
          </p>

          {/* Action Buttons */}
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 mb-12">
            <Link
              href="/"
              className="w-full sm:w-auto inline-flex items-center justify-center px-6 py-3 rounded-lg text-sm font-semibold text-white bg-brand-teal hover:bg-[#00666d] shadow-sm transition-colors"
            >
              Go back home
            </Link>
            <Link
              href="/courses"
              className="w-full sm:w-auto inline-flex items-center justify-center px-6 py-3 rounded-lg text-sm font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 transition-colors"
            >
              Browse courses
            </Link>
          </div>

          {/* Helpful Navigation Links */}
          <div className="border-t border-slate-100 pt-8 text-left">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-4 text-center sm:text-left">
              Helpful Links
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Link
                href="/courses"
                className="p-3 rounded-lg hover:bg-slate-50 border border-transparent hover:border-slate-200 transition-all group"
              >
                <div className="text-sm font-medium text-slate-900 group-hover:text-brand-teal transition-colors flex items-center justify-between">
                  <span>Courses</span>
                  <i className="fa-solid fa-arrow-right text-xs text-slate-400 group-hover:text-brand-teal transition-colors"></i>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">Explore curriculum</p>
              </Link>

              <Link
                href="/about"
                className="p-3 rounded-lg hover:bg-slate-50 border border-transparent hover:border-slate-200 transition-all group"
              >
                <div className="text-sm font-medium text-slate-900 group-hover:text-brand-teal transition-colors flex items-center justify-between">
                  <span>About Us</span>
                  <i className="fa-solid fa-arrow-right text-xs text-slate-400 group-hover:text-brand-teal transition-colors"></i>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">Learn our mission</p>
              </Link>

              <Link
                href="/contact"
                className="p-3 rounded-lg hover:bg-slate-50 border border-transparent hover:border-slate-200 transition-all group"
              >
                <div className="text-sm font-medium text-slate-900 group-hover:text-brand-teal transition-colors flex items-center justify-between">
                  <span>Contact</span>
                  <i className="fa-solid fa-arrow-right text-xs text-slate-400 group-hover:text-brand-teal transition-colors"></i>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">Get in touch</p>
              </Link>
            </div>
          </div>
        </div>
      </main>

      {/* Standard Site Footer */}
      <Footer />
    </div>
  );
}

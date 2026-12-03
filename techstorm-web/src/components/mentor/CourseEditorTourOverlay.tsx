"use client";

import React, { useEffect, useState, useCallback, useRef } from "react";

export interface CourseTourStep {
  id: string;
  targetSelector: string;
  fallbackSelector?: string;
  badge: string;
  icon: string;
  title: string;
  description: string;
  actionTip: string;
  preferredPlacement?: "bottom" | "top" | "left" | "right";
  prepareState?: {
    activeTab?: "details" | "curriculum" | "datasets" | "grading" | "settings";
    isRightSidebarOpen?: boolean;
  };
}

export const MENTOR_TOUR_STORAGE_KEY =
  "techstorm_mentor_studio_tour_v1_completed";

export const MENTOR_TOUR_STEPS: CourseTourStep[] = [
  {
    id: "studio-tabs",
    targetSelector: '[data-tour="studio-tabs-nav"]',
    fallbackSelector: '[data-tour="studio-header-card"]',
    badge: "Studio Workflow",
    icon: "fa-layer-group",
    title: "1. Organized Into 5 Dedicated Studio Workspaces",
    description:
      "Building a modern data science course with live Python labs involves multiple layers. Use this 5-tab navigation rail to effortlessly navigate between General Details, Curriculum & Labs, Datasets & Files, Grading & Rubrics, and Commercial Settings.",
    actionTip: "Tip: You can switch tabs anytime without losing unsaved changes.",
    preferredPlacement: "bottom",
    prepareState: {
      activeTab: "details",
      isRightSidebarOpen: false,
    },
  },
  {
    id: "course-identity",
    targetSelector: '[data-tour="details-identity-card"]',
    fallbackSelector: '[data-tour="studio-main-col"]',
    badge: "General Details",
    icon: "fa-sliders",
    title: "2. Course Identity, Difficulty & Outcomes",
    description:
      "Define your course title, target difficulty level (Beginner to Advanced), industry category, and concise learning outcome badges. These outcomes populate the learner's syllabus snapshot and catalog preview.",
    actionTip: "Tip: Set a punchy tagline to capture student interest on the catalog.",
    preferredPlacement: "bottom",
    prepareState: {
      activeTab: "details",
      isRightSidebarOpen: false,
    },
  },
  {
    id: "curriculum-builder",
    targetSelector: '[data-tour="curriculum-builder-section"]',
    fallbackSelector: '[data-tour="studio-main-col"]',
    badge: "Curriculum Engine",
    icon: "fa-diagram-project",
    title: "3. Structure Modules & Author Interactive Labs",
    description:
      "Build your course syllabus module-by-module. Each lesson can be a Video lecture, Reading material, Quiz, Coding Assignment, or a full-fledged Jupyter Lab running directly in the learner's browser.",
    actionTip: "Tip: Drag the grip handles to seamlessly re-order modules and lessons.",
    preferredPlacement: "bottom",
    prepareState: {
      activeTab: "curriculum",
      isRightSidebarOpen: false,
    },
  },
  {
    id: "datasets-and-files",
    targetSelector: '[data-tour="datasets-workspace-section"]',
    fallbackSelector: '[data-tour="studio-main-col"]',
    badge: "Virtual Workspace",
    icon: "fa-database",
    title: "4. Pre-Mount Datasets (.csv, .json, .py)",
    description:
      "Upload real-world datasets and helper scripts into your course virtual environment. Files are automatically mounted in ./data/ inside the learner's Python 3.11 kernel, complete with live schema inspection and quick-load code.",
    actionTip: "Tip: Click 'Copy Load Code' to immediately test pd.read_csv() in notebook cells.",
    preferredPlacement: "bottom",
    prepareState: {
      activeTab: "datasets",
      isRightSidebarOpen: false,
    },
  },
  {
    id: "grading-and-rubrics",
    targetSelector: '[data-tour="grading-rubrics-section"]',
    fallbackSelector: '[data-tour="studio-main-col"]',
    badge: "Autograder & Rubrics",
    icon: "fa-clipboard-check",
    title: "5. Set Test Assertions & Expected Output Schemas",
    description:
      "Empower learners with instant feedback! Define Python test assertions that check variables and outputs in their live kernel. You can also define expected Pandas DataFrame schemas and qualitative mentor rubrics.",
    actionTip: "Tip: Assign points to each test assertion—learners see live scoring in their bottom dock.",
    preferredPlacement: "bottom",
    prepareState: {
      activeTab: "grading",
      isRightSidebarOpen: false,
    },
  },
  {
    id: "settings-access",
    targetSelector: '[data-tour="settings-access-card"]',
    fallbackSelector: '[data-tour="studio-main-col"]',
    badge: "Access & Pricing",
    icon: "fa-cog",
    title: "6. Configure Pricing, Access & Certificates",
    description:
      "Control enrollment access, set your course price (or make it 100% free), manage student enrollment capacity, and toggle completion certificate generation upon passing.",
    actionTip: "Tip: Free courses receive prominent placement in TechStorm beginner tracks.",
    preferredPlacement: "bottom",
    prepareState: {
      activeTab: "settings",
      isRightSidebarOpen: false,
    },
  },
  {
    id: "readiness-panel",
    targetSelector: '[data-tour="readiness-side-panel"]',
    fallbackSelector: '[data-tour="side-panel-toggle"]',
    badge: "Readiness Meter",
    icon: "fa-circle-check",
    title: "7. Thumbnail, Kernel Stack & 5-Point Readiness",
    description:
      "This collapsible panel tracks your publishing readiness in real-time. It verifies your 16:9 HD thumbnail, confirms Python 3.11 kernel dependencies, and shows which authoring requirements remain.",
    actionTip: "Tip: Once the meter reaches 100%, click 'Publish Course to Catalog' to go live!",
    preferredPlacement: "left",
    prepareState: {
      activeTab: "details",
      isRightSidebarOpen: true,
    },
  },
  {
    id: "preview-and-save",
    targetSelector: '[data-tour="studio-top-actions"]',
    fallbackSelector: '[data-tour="studio-header-card"]',
    badge: "Preview & Save",
    icon: "fa-cloud-upload-alt",
    title: "8. Preview as Learner & Save Changes",
    description:
      "Experience your course exactly as your students will! Click 'Preview as Learner' to test run your labs, videos, and quizzes in the live workbench. When satisfied, click 'Save Changes' to push updates.",
    actionTip: "Tip: You can re-open this Studio Tour anytime by clicking the 'Studio Tour' button.",
    preferredPlacement: "bottom",
    prepareState: {
      activeTab: "details",
      isRightSidebarOpen: true,
    },
  },
];

interface SpotlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

interface CourseEditorTourOverlayProps {
  isOpen: boolean;
  onClose: () => void;
  onPrepareStep: (step: CourseTourStep) => void;
}

export default function CourseEditorTourOverlay({
  isOpen,
  onClose,
  onPrepareStep,
}: CourseEditorTourOverlayProps) {
  const [currentStepIdx, setCurrentStepIdx] = useState(0);
  const [spotlight, setSpotlight] = useState<SpotlightRect | null>(null);
  const [viewport, setViewport] = useState({ width: 1280, height: 800 });
  const [measuredCardHeight, setMeasuredCardHeight] = useState(280);
  const cardRef = useRef<HTMLDivElement | null>(null);

  const activeStep = MENTOR_TOUR_STEPS[currentStepIdx] || MENTOR_TOUR_STEPS[0];

  // Reset to step 0 whenever opened
  useEffect(() => {
    if (isOpen) {
      setCurrentStepIdx(0);
    }
  }, [isOpen]);

  // Keep card height accurately measured on every step change
  useEffect(() => {
    if (isOpen && cardRef.current) {
      const h = cardRef.current.offsetHeight;
      if (h > 0) {
        setMeasuredCardHeight(h);
      }
    }
  }, [isOpen, currentStepIdx]);

  const resolveTargetElement = useCallback(
    (step: CourseTourStep): HTMLElement | null => {
      if (typeof document === "undefined") return null;
      try {
        const primary = document.querySelector(
          step.targetSelector
        ) as HTMLElement | null;
        if (primary && primary.offsetParent !== null) {
          return primary;
        }
        if (step.fallbackSelector) {
          const fallbacks = step.fallbackSelector.split(",").map((s) => s.trim());
          for (const sel of fallbacks) {
            const fallback = document.querySelector(sel) as HTMLElement | null;
            if (fallback && fallback.offsetParent !== null) {
              return fallback;
            }
          }
        }
        return primary;
      } catch {
        return null;
      }
    },
    []
  );

  const updateSpotlightRect = useCallback(() => {
    if (!isOpen || typeof window === "undefined") return;
    setViewport({ width: window.innerWidth, height: window.innerHeight });

    const el = resolveTargetElement(activeStep);
    if (!el) {
      setSpotlight(null);
      return;
    }

    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) {
      setSpotlight(null);
      return;
    }

    const pad = 8;
    const top = Math.max(4, rect.top - pad);
    const left = Math.max(4, rect.left - pad);
    const width = Math.min(window.innerWidth - left - 4, rect.width + pad * 2);
    const height = Math.min(window.innerHeight - top - 4, rect.height + pad * 2);

    setSpotlight({ top, left, width, height });
  }, [isOpen, activeStep, resolveTargetElement]);

  // Prepare studio state & scroll target into view when step changes
  useEffect(() => {
    if (!isOpen) return;

    onPrepareStep(activeStep);

    // Initial check
    const timer1 = window.setTimeout(() => {
      const el = resolveTargetElement(activeStep);
      if (el) {
        el.scrollIntoView({
          behavior: "smooth",
          block: "nearest",
          inline: "nearest",
        });
      }
      updateSpotlightRect();
    }, 80);

    // Mid-scroll adjustment
    const timer2 = window.setTimeout(() => {
      updateSpotlightRect();
    }, 250);

    // Final settlement once smooth scroll completes
    const timer3 = window.setTimeout(() => {
      updateSpotlightRect();
    }, 450);

    return () => {
      window.clearTimeout(timer1);
      window.clearTimeout(timer2);
      window.clearTimeout(timer3);
    };
  }, [isOpen, currentStepIdx, activeStep, onPrepareStep, resolveTargetElement, updateSpotlightRect]);

  // Keep spotlight synced on window resize or scroll
  useEffect(() => {
    if (!isOpen) return;

    const handleLayoutChange = () => {
      updateSpotlightRect();
    };

    window.addEventListener("resize", handleLayoutChange);
    window.addEventListener("scroll", handleLayoutChange, true);

    return () => {
      window.removeEventListener("resize", handleLayoutChange);
      window.removeEventListener("scroll", handleLayoutChange, true);
    };
  }, [isOpen, updateSpotlightRect]);

  const handleFinishOrSkip = useCallback(() => {
    try {
      localStorage.setItem(MENTOR_TOUR_STORAGE_KEY, "true");
    } catch {
      // ignore storage errors
    }
    onClose();
  }, [onClose]);

  const handleNext = useCallback(() => {
    if (currentStepIdx < MENTOR_TOUR_STEPS.length - 1) {
      setCurrentStepIdx((prev) => prev + 1);
    } else {
      handleFinishOrSkip();
    }
  }, [currentStepIdx, handleFinishOrSkip]);

  const handlePrev = useCallback(() => {
    if (currentStepIdx > 0) {
      setCurrentStepIdx((prev) => prev - 1);
    }
  }, [currentStepIdx]);

  // Keyboard navigation (Right/Enter = Next, Left = Back, Escape = Dismiss)
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        handleFinishOrSkip();
      } else if (e.key === "ArrowRight" || e.key === "Enter") {
        e.preventDefault();
        handleNext();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        handlePrev();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, handleFinishOrSkip, handleNext, handlePrev]);

  if (!isOpen) return null;

  // Compute smart popover coordinates that never clip outside the viewport
  const cardWidth = Math.min(410, viewport.width - 32);
  const cardHeight = Math.max(260, measuredCardHeight);
  const margin = 16;

  let popoverTop = Math.max(margin, (viewport.height - cardHeight) / 2);
  let popoverLeft = Math.max(margin, (viewport.width - cardWidth) / 2);

  if (spotlight) {
    const spaceBelow = viewport.height - (spotlight.top + spotlight.height);
    const spaceAbove = spotlight.top;
    const spaceRight = viewport.width - (spotlight.left + spotlight.width);
    const spaceLeft = spotlight.left;

    const preferred = activeStep.preferredPlacement || "bottom";

    if (preferred === "bottom" && spaceBelow >= cardHeight + margin) {
      popoverTop = spotlight.top + spotlight.height + 14;
      popoverLeft = spotlight.left + spotlight.width / 2 - cardWidth / 2;
    } else if (preferred === "top" && spaceAbove >= cardHeight + margin) {
      popoverTop = spotlight.top - cardHeight - 14;
      popoverLeft = spotlight.left + spotlight.width / 2 - cardWidth / 2;
    } else if (preferred === "right" && spaceRight >= cardWidth + margin) {
      popoverTop = spotlight.top;
      popoverLeft = spotlight.left + spotlight.width + 16;
    } else if (preferred === "left" && spaceLeft >= cardWidth + margin) {
      popoverTop = spotlight.top;
      popoverLeft = spotlight.left - cardWidth - 16;
    } else if (spaceBelow >= cardHeight + margin) {
      popoverTop = spotlight.top + spotlight.height + 14;
      popoverLeft = spotlight.left + spotlight.width / 2 - cardWidth / 2;
    } else if (spaceAbove >= cardHeight + margin) {
      popoverTop = spotlight.top - cardHeight - 14;
      popoverLeft = spotlight.left + spotlight.width / 2 - cardWidth / 2;
    } else if (spaceRight >= cardWidth + margin) {
      popoverTop = spotlight.top + 12;
      popoverLeft = spotlight.left + spotlight.width + 16;
    } else if (spaceLeft >= cardWidth + margin) {
      popoverTop = spotlight.top + 12;
      popoverLeft = spotlight.left - cardWidth - 16;
    } else {
      popoverTop =
        spotlight.top > viewport.height / 2
          ? margin + 56
          : viewport.height - cardHeight - margin - 48;
      popoverLeft = viewport.width / 2 - cardWidth / 2;
    }

    // Clamp strictly inside viewport bounds
    popoverLeft = Math.max(
      margin,
      Math.min(viewport.width - cardWidth - margin, popoverLeft)
    );
    popoverTop = Math.max(
      margin,
      Math.min(viewport.height - cardHeight - margin, popoverTop)
    );
  }

  return (
    <div
      className="fixed inset-0 z-[100] select-none"
      role="dialog"
      aria-modal="true"
      aria-label="Course Studio Interactive Walkthrough"
    >
      {/* SVG Backdrop with Crisp Cutout Mask */}
      <svg
        className="fixed inset-0 w-full h-full pointer-events-auto"
        onClick={handleFinishOrSkip}
      >
        <defs>
          <mask id="ts-mentor-tour-mask">
            <rect x="0" y="0" width="100%" height="100%" fill="white" />
            {spotlight && (
              <rect
                x={spotlight.left}
                y={spotlight.top}
                width={spotlight.width}
                height={spotlight.height}
                rx="12"
                ry="12"
                fill="black"
              />
            )}
          </mask>
        </defs>
        <rect
          x="0"
          y="0"
          width="100%"
          height="100%"
          fill="rgba(15, 23, 42, 0.68)"
          mask="url(#ts-mentor-tour-mask)"
        />
      </svg>

      {/* Glowing Animated Highlight Frame Around Target */}
      {spotlight && (
        <div
          className="fixed pointer-events-none rounded-xl border-2 border-brand-teal shadow-[0_0_0_4px_rgba(0,128,128,0.25),0_0_25px_rgba(0,128,128,0.4)] transition-all duration-200 ease-out"
          style={{
            top: `${spotlight.top}px`,
            left: `${spotlight.left}px`,
            width: `${spotlight.width}px`,
            height: `${spotlight.height}px`,
          }}
        >
          <span className="absolute -top-2.5 -right-2.5 w-5 h-5 rounded-full bg-brand-teal text-white flex items-center justify-center text-[10px] font-bold shadow-md ring-2 ring-white">
            {currentStepIdx + 1}
          </span>
        </div>
      )}

      {/* Interactive Walkthrough Card */}
      <div
        ref={cardRef}
        style={{
          top: `${popoverTop}px`,
          left: `${popoverLeft}px`,
          width: `${cardWidth}px`,
        }}
        className="fixed z-[101] bg-white rounded-2xl border border-slate-200/90 shadow-2xl overflow-hidden transition-all duration-200 ease-out"
      >
        {/* Top Accent Header */}
        <div className="px-5 py-3.5 bg-brand-dark text-white flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded-lg bg-brand-teal/20 border border-brand-teal/30 text-brand-teal flex items-center justify-center text-xs">
              <i className={`fas ${activeStep.icon}`}></i>
            </div>
            <span className="text-[11px] font-mono uppercase tracking-wider font-bold text-brand-teal">
              {activeStep.badge}
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="text-[11px] font-mono text-slate-400">
              Step {currentStepIdx + 1} of {MENTOR_TOUR_STEPS.length}
            </span>
            <button
              type="button"
              onClick={handleFinishOrSkip}
              className="w-6 h-6 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 flex items-center justify-center transition-colors"
              title="Close Tour (Esc)"
            >
              <i className="fas fa-times text-xs"></i>
            </button>
          </div>
        </div>

        {/* Body Content */}
        <div className="p-5 space-y-3.5">
          <h3 className="text-sm font-bold text-slate-900 leading-snug">
            {activeStep.title}
          </h3>
          <p className="text-xs text-slate-600 leading-relaxed">
            {activeStep.description}
          </p>

          {/* Action / Shortcut Callout */}
          <div className="px-3 py-2 rounded-xl bg-brand-teal/5 border border-brand-teal/20 flex items-start gap-2 text-[11px] text-brand-dark font-medium leading-relaxed">
            <i className="fas fa-lightbulb text-brand-teal mt-0.5 shrink-0"></i>
            <span>{activeStep.actionTip}</span>
          </div>
        </div>

        {/* Footer Controls & Step Dots */}
        <div className="px-5 py-3 bg-slate-50 border-t border-slate-200/80 flex items-center justify-between gap-2">
          {/* Interactive Progress Dots */}
          <div className="flex items-center gap-1.5">
            {MENTOR_TOUR_STEPS.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setCurrentStepIdx(idx)}
                className={`h-2 rounded-full transition-all ${
                  idx === currentStepIdx
                    ? "w-5 bg-brand-teal"
                    : idx < currentStepIdx
                    ? "w-2 bg-brand-teal/40 hover:bg-brand-teal/60"
                    : "w-2 bg-slate-300 hover:bg-slate-400"
                }`}
                title={s.title}
              />
            ))}
          </div>

          {/* Navigation Buttons */}
          <div className="flex items-center gap-2">
            {currentStepIdx === 0 ? (
              <button
                type="button"
                onClick={handleFinishOrSkip}
                className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-500 hover:text-slate-800 hover:bg-slate-200/60 transition-colors"
              >
                Skip Tour
              </button>
            ) : (
              <button
                type="button"
                onClick={handlePrev}
                className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 transition-colors flex items-center gap-1"
              >
                <i className="fas fa-arrow-left text-[10px]"></i>
                <span>Back</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleNext}
              className="px-3.5 py-1.5 rounded-lg bg-brand-teal hover:bg-[#006066] text-white text-xs font-semibold shadow-xs transition-colors flex items-center gap-1.5"
            >
              <span>
                {currentStepIdx === MENTOR_TOUR_STEPS.length - 1
                  ? "Start Authoring"
                  : "Next"}
              </span>
              <i
                className={`fas ${
                  currentStepIdx === MENTOR_TOUR_STEPS.length - 1
                    ? "fa-check"
                    : "fa-arrow-right"
                } text-[10px]`}
              ></i>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

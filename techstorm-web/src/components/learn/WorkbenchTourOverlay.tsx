"use client";

import React, { useEffect, useState, useCallback, useRef } from "react";

export interface WorkbenchTourStep {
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
    layoutMode?: "lesson" | "split" | "notebook";
    leftTab?: "instructions" | "video" | "quiz" | "rubric";
    sidebarOpen?: boolean;
  };
}

export const WORKBENCH_TOUR_STORAGE_KEY =
  "techstorm_learner_workbench_tour_v1_completed";

export const WORKBENCH_TOUR_STEPS: WorkbenchTourStep[] = [
  {
    id: "workspace-modes",
    targetSelector: '[data-tour="workspace-switcher"]',
    fallbackSelector: '[data-tour="header-navbar"]',
    badge: "Workspace Layout",
    icon: "fa-columns",
    title: "1. Switch Between Lesson, Split & Notebook Views",
    description:
      "Your learning workbench adapts to your focus. Use Split View to read instructions alongside your live notebook, Lesson mode for distraction-free reading, or Notebook mode for full-screen coding.",
    actionTip: "Tip: Split View is the default for interactive Python labs.",
    preferredPlacement: "bottom",
    prepareState: {
      layoutMode: "split",
      leftTab: "instructions",
      sidebarOpen: false,
    },
  },
  {
    id: "left-pane-tabs",
    targetSelector: '[data-tour="left-pane-tabs"]',
    fallbackSelector: '[data-tour="left-guide-pane"]',
    badge: "Curriculum Guide",
    icon: "fa-book-open",
    title: "2. Instructions, Video Walkthroughs & Rubric",
    description:
      "Everything you need to understand the lab lives in this left panel: theoretical concepts, synchronized Video Recaps, knowledge quizzes, and the exact grading Rubric.",
    actionTip:
      "Tip: In Video Recap, clicking any timestamp jumps directly to the matching code cell.",
    preferredPlacement: "bottom",
    prepareState: {
      layoutMode: "split",
      leftTab: "instructions",
      sidebarOpen: false,
    },
  },
  {
    id: "deliverables-and-files",
    targetSelector: '[data-tour="deliverables-section"]',
    fallbackSelector: '[data-tour="left-guide-body"]',
    badge: "Tasks & Mounted Data",
    icon: "fa-list-check",
    title: "3. Lab Deliverables & Mounted Workspace Files",
    description:
      "Follow the numbered Lab Deliverables step by step—each step automatically lights up green when its autograder check passes. Any course datasets (.csv, .json, .py) are pre-mounted in ./data/ right below.",
    actionTip:
      "Tip: Click any Deliverable card to scroll & highlight its target cell in the notebook.",
    preferredPlacement: "right",
    prepareState: {
      layoutMode: "split",
      leftTab: "instructions",
      sidebarOpen: false,
    },
  },
  {
    id: "notebook-toolbar",
    targetSelector: '[data-tour="notebook-toolbar"]',
    fallbackSelector: '[data-tour="notebook-canvas"]',
    badge: "Python 3.12 Kernel",
    icon: "fa-terminal",
    title: "4. Live In-Browser Python 3.12 & Notebook Controls",
    description:
      "A real Python 3.12 data science kernel (with NumPy, Pandas 2.2, and Matplotlib) runs directly in your browser. Use this toolbar to add cells, Run All cells sequentially, restart memory, or import/download .ipynb files.",
    actionTip:
      "Tip: Check the green Python 3.12 indicator on the right to see live kernel status.",
    preferredPlacement: "bottom",
    prepareState: {
      layoutMode: "split",
      leftTab: "instructions",
      sidebarOpen: false,
    },
  },
  {
    id: "code-cell",
    targetSelector: '[data-tour="first-code-cell"]',
    fallbackSelector: '[data-tour="notebook-canvas"]',
    badge: "Interactive Coding",
    icon: "fa-code",
    title: "5. Write & Run Python Code Cells",
    description:
      "Each code cell features a full Monaco Python editor with syntax highlighting and inline output for DataFrames and Matplotlib plots. Cells marked READ-ONLY or Locked are setup/verification cells protected by your mentor.",
    actionTip:
      "Shortcut: Press Shift + Enter to run the active cell and advance to the next cell.",
    preferredPlacement: "left",
    prepareState: {
      layoutMode: "split",
      leftTab: "instructions",
      sidebarOpen: false,
    },
  },
  {
    id: "socratic-ai-tutor",
    targetSelector: '[data-tour="ask-ai-button"]',
    fallbackSelector: '[data-tour="first-code-cell"], [data-tour="notebook-canvas"]',
    badge: "Socratic AI Copilot",
    icon: "fa-robot",
    title: "6. Stuck? Ask the Socratic AI Tutor",
    description:
      "Whenever your code hits an error or you aren't sure how to approach a step, click Ask AI on that cell. The Socratic AI Tutor inspects your code and traceback to give targeted hints without spoiling the answer.",
    actionTip:
      "Tip: If Python throws an exception, click 'Explain Error with AI' right inside the traceback.",
    preferredPlacement: "left",
    prepareState: {
      layoutMode: "split",
      leftTab: "instructions",
      sidebarOpen: false,
    },
  },
  {
    id: "autograder-dock",
    targetSelector: '[data-tour="autograder-footer"]',
    fallbackSelector: '[data-tour="header-actions"]',
    badge: "Automated Grading",
    icon: "fa-vial",
    title: "7. Real-Time Autograder & Instant Verification",
    description:
      "The bottom dock tracks your live lab score and test checkpoints. The autograder inspects variables and printed output in your shared Python kernel—click Run Tests anytime to verify your work.",
    actionTip:
      "Tip: Hover over any red failed test pill in the dock to see the assertion hint.",
    preferredPlacement: "top",
    prepareState: {
      layoutMode: "split",
      leftTab: "instructions",
      sidebarOpen: false,
    },
  },
  {
    id: "submit-and-syllabus",
    targetSelector: '[data-tour="header-actions"]',
    fallbackSelector: '[data-tour="header-navbar"]',
    badge: "Progress & Submission",
    icon: "fa-cloud-upload-alt",
    title: "8. Submit Your Lab & Navigate the Syllabus",
    description:
      "Your notebook edits auto-save locally in your browser. When you're ready to record your official score, click Submit Lab (or Mark Complete), and use the Syllabus button to jump between modules.",
    actionTip:
      "You can replay this walkthrough anytime by clicking the 'Tour' button in the top bar!",
    preferredPlacement: "bottom",
    prepareState: {
      layoutMode: "split",
      leftTab: "instructions",
      sidebarOpen: false,
    },
  },
];

interface SpotlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

interface WorkbenchTourOverlayProps {
  isOpen: boolean;
  onClose: () => void;
  onPrepareStep: (step: WorkbenchTourStep) => void;
}

export default function WorkbenchTourOverlay({
  isOpen,
  onClose,
  onPrepareStep,
}: WorkbenchTourOverlayProps) {
  const [currentStepIdx, setCurrentStepIdx] = useState(0);
  const [spotlight, setSpotlight] = useState<SpotlightRect | null>(null);
  const [viewport, setViewport] = useState({ width: 1280, height: 800 });
  const [measuredCardHeight, setMeasuredCardHeight] = useState(280);
  const cardRef = useRef<HTMLDivElement | null>(null);

  const activeStep = WORKBENCH_TOUR_STEPS[currentStepIdx] || WORKBENCH_TOUR_STEPS[0];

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
    (step: WorkbenchTourStep): HTMLElement | null => {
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

    const pad = 6;
    const top = Math.max(4, rect.top - pad);
    const left = Math.max(4, rect.left - pad);
    const width = Math.min(window.innerWidth - left - 4, rect.width + pad * 2);
    const height = Math.min(window.innerHeight - top - 4, rect.height + pad * 2);

    setSpotlight({ top, left, width, height });
  }, [isOpen, activeStep, resolveTargetElement]);

  // Prepare workbench state & scroll target into view when step changes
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

    // Mid-scroll re-calculation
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

  // Keep spotlight synced on window resize or any scrollable pane scroll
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
      localStorage.setItem(WORKBENCH_TOUR_STORAGE_KEY, "true");
    } catch {
      // ignore storage errors
    }
    onClose();
  }, [onClose]);

  const handleNext = useCallback(() => {
    if (currentStepIdx < WORKBENCH_TOUR_STEPS.length - 1) {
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
  const cardWidth = Math.min(390, viewport.width - 32);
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
      popoverLeft =
        spotlight.left + spotlight.width / 2 - cardWidth / 2;
    } else if (preferred === "top" && spaceAbove >= cardHeight + margin) {
      popoverTop = spotlight.top - cardHeight - 14;
      popoverLeft =
        spotlight.left + spotlight.width / 2 - cardWidth / 2;
    } else if (preferred === "right" && spaceRight >= cardWidth + margin) {
      popoverTop = spotlight.top;
      popoverLeft = spotlight.left + spotlight.width + 16;
    } else if (preferred === "left" && spaceLeft >= cardWidth + margin) {
      popoverTop = spotlight.top;
      popoverLeft = spotlight.left - cardWidth - 16;
    } else if (spaceBelow >= cardHeight + margin) {
      popoverTop = spotlight.top + spotlight.height + 14;
      popoverLeft =
        spotlight.left + spotlight.width / 2 - cardWidth / 2;
    } else if (spaceAbove >= cardHeight + margin) {
      popoverTop = spotlight.top - cardHeight - 14;
      popoverLeft =
        spotlight.left + spotlight.width / 2 - cardWidth / 2;
    } else if (spaceRight >= cardWidth + margin) {
      popoverTop = spotlight.top + 12;
      popoverLeft = spotlight.left + spotlight.width + 16;
    } else if (spaceLeft >= cardWidth + margin) {
      popoverTop = spotlight.top + 12;
      popoverLeft = spotlight.left - cardWidth - 16;
    } else {
      // Fallback: place in bottom-right or top-center away from spotlight center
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
      aria-label="Learner Workbench Interactive Tour"
    >
      {/* SVG Backdrop with Crisp Cutout Mask */}
      <svg
        className="fixed inset-0 w-full h-full pointer-events-auto"
        onClick={handleFinishOrSkip}
      >
        <defs>
          <mask id="ts-workbench-tour-mask">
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
          mask="url(#ts-workbench-tour-mask)"
        />
      </svg>

      {/* Glowing Animated Highlight Frame Around Target */}
      {spotlight && (
        <div
          className="fixed pointer-events-none rounded-xl border-2 border-sky-400 shadow-[0_0_0_4px_rgba(56,189,248,0.25),0_0_25px_rgba(14,165,233,0.4)] transition-all duration-200 ease-out"
          style={{
            top: `${spotlight.top}px`,
            left: `${spotlight.left}px`,
            width: `${spotlight.width}px`,
            height: `${spotlight.height}px`,
          }}
        >
          <span className="absolute -top-2.5 -right-2.5 w-5 h-5 rounded-full bg-sky-500 text-white flex items-center justify-center text-[10px] font-bold shadow-md ring-2 ring-white">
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
        <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded-lg bg-sky-500/20 border border-sky-400/30 text-sky-400 flex items-center justify-center text-xs">
              <i className={`fas ${activeStep.icon}`}></i>
            </div>
            <span className="text-[11px] font-mono uppercase tracking-wider font-bold text-sky-400">
              {activeStep.badge}
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="text-[11px] font-mono text-slate-400">
              Step {currentStepIdx + 1} of {WORKBENCH_TOUR_STEPS.length}
            </span>
            <button
              type="button"
              onClick={handleFinishOrSkip}
              className="w-6 h-6 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 flex items-center justify-center transition-colors"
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
          <div className="px-3 py-2 rounded-xl bg-sky-50/90 border border-sky-200/80 flex items-start gap-2 text-[11px] text-sky-900 font-medium leading-relaxed">
            <i className="fas fa-bolt text-sky-600 mt-0.5 shrink-0"></i>
            <span>{activeStep.actionTip}</span>
          </div>
        </div>

        {/* Footer Controls & Step Dots */}
        <div className="px-5 py-3 bg-slate-50 border-t border-slate-200/80 flex items-center justify-between gap-2">
          {/* Interactive Progress Dots */}
          <div className="flex items-center gap-1.5">
            {WORKBENCH_TOUR_STEPS.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setCurrentStepIdx(idx)}
                className={`h-2 rounded-full transition-all ${
                  idx === currentStepIdx
                    ? "w-5 bg-sky-600"
                    : idx < currentStepIdx
                    ? "w-2 bg-sky-300 hover:bg-sky-400"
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
              className="px-3.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold shadow-xs transition-colors flex items-center gap-1.5"
            >
              <span>
                {currentStepIdx === WORKBENCH_TOUR_STEPS.length - 1
                  ? "Start Coding"
                  : "Next"}
              </span>
              <i
                className={`fas ${
                  currentStepIdx === WORKBENCH_TOUR_STEPS.length - 1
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

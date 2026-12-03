"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { JupyterAutograderTest, JupyterCell } from "@/lib/jupyter-types";

export type KernelStatus = "idle" | "loading" | "ready" | "busy" | "error";

export interface AutograderResult {
  id: string;
  passed: boolean;
  error?: string | null;
}

interface MountedFile {
  filename: string;
  content: string;
}

export function usePythonKernel(mountedFiles: MountedFile[] = []) {
  const [status, setStatus] = useState<KernelStatus>("loading");
  const [statusMessage, setStatusMessage] = useState<string>("Initializing Python 3.12...");
  const [executionCounter, setExecutionCounter] = useState<number>(0);

  const workerRef = useRef<Worker | null>(null);
  const pendingCallbacksRef = useRef<Map<string, (data: any) => void>>(new Map());
  const mountedFilesRef = useRef<MountedFile[]>(mountedFiles);

  useEffect(() => {
    mountedFilesRef.current = mountedFiles;
  }, [mountedFiles]);

  const spawnWorker = useCallback(() => {
    if (typeof window === "undefined") return;

    if (workerRef.current) {
      workerRef.current.terminate();
      workerRef.current = null;
    }

    pendingCallbacksRef.current.clear();
    setStatus("loading");
    setStatusMessage("Booting Python 3.12 Kernel...");

    const worker = new Worker(`/pyodide-worker.js?v=${Date.now()}`);
    workerRef.current = worker;

    worker.onmessage = (event) => {
      const data = event.data;

      if (data.type === "STATUS") {
        setStatus(data.status);
        if (data.message) setStatusMessage(data.message);
        return;
      }

      if (data.id && pendingCallbacksRef.current.has(data.id)) {
        const resolve = pendingCallbacksRef.current.get(data.id)!;
        pendingCallbacksRef.current.delete(data.id);
        resolve(data);
      }

      if (data.status === "ready") {
        setStatus("ready");
        setStatusMessage("Python 3.12 • Ready");
      } else if (data.status === "error") {
        console.error("Pyodide Kernel Worker Error:", data.error || data.message || data);
        setStatus("error");
        setStatusMessage(data.message || data.error || "Kernel Error");
      }
    };

    worker.onerror = (err) => {
      console.error("Pyodide Worker Disconnected/Error:", err);
      setStatus("error");
      setStatusMessage("Kernel Disconnected");
    };

    const initId = `init-${Date.now()}`;
    worker.postMessage({
      id: initId,
      action: "INIT",
      files: mountedFilesRef.current,
    });
  }, []);

  useEffect(() => {
    spawnWorker();
    return () => {
      if (workerRef.current) {
        workerRef.current.terminate();
        workerRef.current = null;
      }
    };
  }, [spawnWorker]);

  const runCell = useCallback(
    (
      code: string,
      cellIndex?: number
    ): Promise<{ output: JupyterCell["output"]; execCount: number }> => {
      return new Promise((resolve) => {
        if (!workerRef.current) {
          spawnWorker();
        }
        const worker = workerRef.current!;
        const reqId = `run-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

        setStatus("busy");
        setStatusMessage("Python 3.11 • Busy");

        pendingCallbacksRef.current.set(reqId, (data) => {
          setExecutionCounter((prev) => {
            const next = prev + 1;
            resolve({
              output: data.output || {
                error: data.error || "Unknown kernel execution error",
              },
              execCount: next,
            });
            return next;
          });
        });

        worker.postMessage({
          id: reqId,
          action: "RUN_CELL",
          code,
          cellIndex: cellIndex || 0,
          files: mountedFilesRef.current,
        });
      });
    },
    [spawnWorker]
  );

  const runAutograder = useCallback(
    (tests: JupyterAutograderTest[]): Promise<AutograderResult[]> => {
      return new Promise((resolve) => {
        if (!workerRef.current || !tests.length) {
          resolve([]);
          return;
        }
        const reqId = `grade-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

        pendingCallbacksRef.current.set(reqId, (data) => {
          resolve(data.results || []);
        });

        workerRef.current.postMessage({
          id: reqId,
          action: "AUTOGRADE",
          tests,
          files: mountedFilesRef.current,
        });
      });
    },
    []
  );

  const resetKernel = useCallback(() => {
    setExecutionCounter(0);
    spawnWorker();
  }, [spawnWorker]);

  return {
    status,
    statusMessage,
    executionCounter,
    runCell,
    runAutograder,
    resetKernel,
  };
}

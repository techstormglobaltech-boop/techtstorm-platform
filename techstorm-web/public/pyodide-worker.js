importScripts("https://cdn.jsdelivr.net/pyodide/v0.26.4/full/pyodide.js");

let pyodide = null;
let initPromise = null;
let isSeabornReady = false;

const PYTHON_HARNESS_SETUP = `
import os
import sys
import io
import base64
import traceback
import builtins

if "." not in sys.path:
    sys.path.insert(0, ".")

class _TechStormCapture:
    def __init__(self):
        self.figures = []
        self.all_stdout = []
        self.cell_outputs = {}

_ts_capture = _TechStormCapture()
last_output = ""
all_output = ""
cell_outputs = _ts_capture.cell_outputs

class _TechStormMockIPython:
    def __init__(self):
        pass
    def run_line_magic(self, magic_name, line=""):
        return None
    def run_cell_magic(self, magic_name, line="", cell=""):
        return None
    def system(self, cmd):
        pass

def _ts_get_ipython():
    return _TechStormMockIPython()

builtins.get_ipython = _ts_get_ipython

if not hasattr(builtins, "display"):
    def _ts_display(*objs, **kwargs):
        for obj in objs:
            if obj is None:
                continue
            if hasattr(obj, "_repr_html_"):
                try:
                    print(repr(obj))
                    continue
                except Exception:
                    pass
            print(repr(obj) if not isinstance(obj, str) else obj)
    builtins.display = _ts_display

_ts_input_queue = []

def _ts_custom_input(prompt=""):
    global _ts_input_queue
    if prompt:
        try:
            sys.stdout.write(str(prompt))
            sys.stdout.flush()
        except Exception:
            pass

    # 1. Check if user or mentor defined simulated inputs in cell scope
    user_inputs = globals().get("_inputs") or globals().get("MOCK_INPUTS") or globals().get("TEST_INPUTS")
    if user_inputs and isinstance(user_inputs, (list, tuple)) and len(user_inputs) > 0:
        val = str(user_inputs.pop(0) if isinstance(user_inputs, list) else user_inputs[0])
        try:
            sys.stdout.write(val + "\\n")
            sys.stdout.flush()
        except Exception:
            pass
        return val

    # 2. Check internal queue (used by autograders)
    if _ts_input_queue:
        val = str(_ts_input_queue.pop(0))
        try:
            sys.stdout.write(val + "\\n")
            sys.stdout.flush()
        except Exception:
            pass
        return val

    # 3. Informative, pedagogical error instead of cryptic OS Errno 29
    raise RuntimeError(
        "Interactive input() is not supported in in-browser notebook cells.\\n"
        "How to fix:\\n"
        "  1. Assign variables directly at the top of your cell: name = 'Alex'\\n"
        "  2. Or simulate inputs by defining: _inputs = ['Alex', '25'] before calling input()."
    )

builtins.input = _ts_custom_input

def _ts_mount_file(rel_path, content):
    clean = str(rel_path or "dataset.csv").replace("\\\\", "/").lstrip("/")
    if not clean:
        return
    folder = os.path.dirname(clean)
    if folder:
        os.makedirs(folder, exist_ok=True)
        if folder not in sys.path:
            sys.path.insert(0, folder)
    with open(clean, "w", encoding="utf-8") as f:
        f.write(content)

    # Also mount convenience copies at root basename and inside data/
    base = os.path.basename(clean)
    if base and base != clean and not os.path.exists(base):
        try:
            with open(base, "w", encoding="utf-8") as f2:
                f2.write(content)
        except Exception:
            pass
    elif base and clean == base:
        try:
            os.makedirs("data", exist_ok=True)
            data_path = os.path.join("data", base)
            if not os.path.exists(data_path):
                with open(data_path, "w", encoding="utf-8") as f3:
                    f3.write(content)
        except Exception:
            pass

def _ts_install_matplotlib_hook():
    try:
        import matplotlib
        matplotlib.use('Agg')
        import matplotlib.pyplot as plt

        def _custom_show(*args, **kwargs):
            for num in plt.get_fignums():
                fig = plt.figure(num)
                buf = io.BytesIO()
                fig.savefig(buf, format='png', bbox_inches='tight', dpi=120, facecolor='white')
                buf.seek(0)
                b64 = base64.b64encode(buf.read()).decode('utf-8')
                _ts_capture.figures.append(b64)
            plt.close('all')

        plt.show = _custom_show
    except Exception:
        pass

def _ts_finalize_figures():
    try:
        import matplotlib.pyplot as plt
        if plt.get_fignums():
            plt.show()
    except Exception:
        pass

def _ts_format_result(val):
    if val is None:
        return {"html": None, "text": None}
    if hasattr(val, "_repr_html_"):
        try:
            html_str = val._repr_html_()
            shape_info = ""
            if hasattr(val, "shape"):
                shape_info = f"<div class='ts-df-footer'>Showing {len(val)} rows × {val.shape[1]} columns (dtype: DataFrame)</div>"
            return {"html": html_str + shape_info, "text": repr(val)}
        except Exception:
            pass
    return {"html": None, "text": repr(val)}

def _ts_run_autograde_check(raw_code, target_idx=0):
    global last_output, all_output, cell_outputs
    NL = chr(10)
    cell_outputs = _ts_capture.cell_outputs
    all_output = NL.join(_ts_capture.all_stdout).strip()

    try:
        t_int = int(target_idx)
    except (ValueError, TypeError):
        t_int = 0

    if t_int > 0:
        # Check both int key and string key
        last_output = str(_ts_capture.cell_outputs.get(t_int) or _ts_capture.cell_outputs.get(str(t_int)) or "").strip()
    else:
        last_output = str(globals().get("last_output", "")).strip()
        if not last_output and all_output:
            last_output = all_output

    code_str = (raw_code or "").strip()
    if not code_str:
        return

    if code_str.startswith("print(") and "assert" not in code_str:
        _exp_buf = io.StringIO()
        _prev_out = sys.stdout
        try:
            sys.stdout = _exp_buf
            exec(code_str, {})
        finally:
            sys.stdout = _prev_out
        expected_out = _exp_buf.getvalue().strip()
        actual_out = last_output if t_int > 0 else (last_output or all_output)
        assert expected_out in actual_out, f"Expected printed output '{expected_out}', but got '{actual_out or '(nothing printed)'}'"
        return

    if "assert " not in code_str and NL not in code_str:
        try:
            val = eval(code_str, globals())
            if isinstance(val, str):
                actual_out = last_output if t_int > 0 else (last_output or all_output)
                assert val in actual_out, f"Expected '{val}' in printed output, but got '{actual_out or '(nothing printed)'}'"
                return
            elif isinstance(val, bool):
                assert val, f"Check failed: {code_str}"
                return
        except AssertionError:
            raise
        except NameError as ne:
            raise AssertionError(f"{ne}. Make sure you have defined this variable and run your cell.")
        except Exception:
            pass

    try:
        exec(code_str, globals())
    except NameError as ne:
        raise AssertionError(f"{ne}. Make sure you have defined this variable in your cell and clicked Run.")

def _ts_clear_last_error():
    for attr in ["last_value", "last_exc", "last_traceback", "last_type"]:
        if hasattr(sys, attr):
            try:
                delattr(sys, attr)
            except Exception:
                setattr(sys, attr, None)

def _ts_format_exc_clean(exc_val=None):
    if exc_val is None:
        exc_val = getattr(sys, "last_exc", None) or getattr(sys, "last_value", None)
    
    if exc_val is None:
        return ""
    
    NL = chr(10)
    try:
        etype = getattr(sys, "last_type", type(exc_val))
        etb = getattr(sys, "last_traceback", getattr(exc_val, "__traceback__", None))

        clean_tb = etb
        while clean_tb:
            fn = clean_tb.tb_frame.f_code.co_filename
            if any(k in fn for k in ["_pyodide", "eval_code_async", "CodeRunner", "_ts_"]):
                clean_tb = clean_tb.tb_next
            else:
                break

        raw_lines = traceback.format_exception(etype, exc_val, clean_tb or etb)
        cleaned = []
        for line in raw_lines:
            if any(k in line for k in ["_pyodide", "eval_code_async", "CodeRunner", "run_async"]):
                continue
            line = line.replace("<string>", "<cell>").replace("<exec>", "<cell>")
            cleaned.append(line)
        
        res = "".join(cleaned).strip()
        if not res.startswith("Traceback (most recent call last):") and "SyntaxError" not in res:
            res = "Traceback (most recent call last):" + NL + res
        return res
    except Exception:
        try:
            return "".join(traceback.format_exception(type(exc_val), exc_val, getattr(exc_val, "__traceback__", None))).strip()
        except Exception:
            return "Traceback (most recent call last):" + NL + '  File "<cell>", line 1' + NL + str(type(exc_val).__name__) + ": " + str(exc_val)
`;

async function ensurePyodide(filesToMount = []) {
  if (!initPromise) {
    initPromise = (async () => {
      try {
        self.postMessage({
          type: "STATUS",
          status: "loading",
          message: "Loading Python 3.12 WebAssembly...",
        });

        pyodide = await loadPyodide({
          indexURL: "https://cdn.jsdelivr.net/pyodide/v0.26.4/full/",
        });

        await pyodide.runPythonAsync(PYTHON_HARNESS_SETUP);

        self.postMessage({
          type: "STATUS",
          status: "loading",
          message: "Loading Data Science Stack (numpy, pandas, matplotlib, seaborn)...",
        });

        // Preload core packages
        await pyodide.loadPackage([
          "numpy",
          "pandas",
          "matplotlib",
          "scipy",
          "micropip",
        ]);

        // Pre-install seaborn via micropip so it's ready out of the box
        try {
          await pyodide.runPythonAsync(`
import micropip
await micropip.install("seaborn")
`);
          isSeabornReady = true;
        } catch (e) {
          console.warn("Seaborn installation notice:", e);
        }

        return pyodide;
      } catch (err) {
        initPromise = null;
        throw err;
      }
    })();
  }

  await initPromise;

  if (Array.isArray(filesToMount)) {
    for (const file of filesToMount) {
      if (file && file.filename && typeof file.content === "string") {
        pyodide.globals.set("_ts_file_path", String(file.filename));
        pyodide.globals.set("_ts_file_content", String(file.content));
        await pyodide.runPythonAsync(
          "_ts_mount_file(_ts_file_path, _ts_file_content)"
        );
      }
    }
  }

  return pyodide;
}

async function ensureSeaborn(py) {
  if (isSeabornReady) return;
  try {
    const isImportable = await py.runPythonAsync(`
import sys
"seaborn" in sys.modules
`);
    if (isImportable) {
      isSeabornReady = true;
      return;
    }
  } catch (e) {
    // continue
  }

  self.postMessage({
    type: "STATUS",
    status: "busy",
    message: "Installing seaborn via micropip...",
  });

  try {
    await py.loadPackage(["numpy", "pandas", "matplotlib", "scipy", "micropip"]);
    await py.runPythonAsync(`
import micropip
await micropip.install("seaborn")
`);
    isSeabornReady = true;
  } catch (err) {
    console.warn("Could not install seaborn:", err);
  }
}

async function transformJupyterCode(rawCode, py) {
  if (!rawCode || typeof rawCode !== "string") {
    return { code: "", preOutput: "" };
  }

  const lines = rawCode.split("\n");
  const transformedLines = [];
  const preOutputs = [];
  let inTripleDouble = false;
  let inTripleSingle = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    // Track multiline strings (docstrings) so we never modify text within them
    const countDouble = (line.match(/"""/g) || []).length;
    const countSingle = (line.match(/'''/g) || []).length;
    if (countDouble % 2 !== 0) inTripleDouble = !inTripleDouble;
    if (countSingle % 2 !== 0) inTripleSingle = !inTripleSingle;

    if (inTripleDouble || inTripleSingle) {
      transformedLines.push(line);
      continue;
    }

    // 1. %matplotlib magic: %matplotlib inline, %matplotlib notebook, %matplotlib widget, %matplotlib
    if (/^%matplotlib(\s+.*)?$/.test(trimmed)) {
      transformedLines.push(`# ${line} (handled natively by TechStorm inline capture)`);
      continue;
    }

    // 2. Package installation: pip install ... or !pip install ... or %pip install ...
    const pipMatch = trimmed.match(/^[%!]?pip\s+install\s+(.+)$/);
    if (pipMatch) {
      const rawPkgArgs = pipMatch[1].trim();
      const pkgs = rawPkgArgs
        .split(/\s+/)
        .filter((arg) => arg && !arg.startsWith("-"))
        .map((p) => p.replace(/['"]/g, ""));

      if (pkgs.length > 0) {
        try {
          self.postMessage({
            type: "STATUS",
            status: "busy",
            message: `Installing ${pkgs.join(", ")} via micropip...`,
          });
          await py.loadPackage("micropip");
          for (const pkg of pkgs) {
            await py.runPythonAsync(`
import micropip
await micropip.install(${JSON.stringify(pkg)})
`);
          }
          preOutputs.push(`Successfully installed: ${pkgs.join(" ")}`);
        } catch (err) {
          const errMsg = err && err.message ? err.message : String(err);
          preOutputs.push(
            `Notice installing ${pkgs.join(" ")}: ${errMsg}\n(Note: In-browser WebAssembly supports pure-Python packages from PyPI and pre-compiled Pyodide packages like scikit-learn, statsmodels, pillow, etc.)`
          );
        }
      }
      transformedLines.push(`# ${line}`);
      continue;
    }

    // 2b. Package list: pip list, !pip list, %pip list
    if (/^[%!]?pip\s+list\s*$/.test(trimmed)) {
      transformedLines.push(
        `import micropip; print("Installed in WebAssembly:", sorted(list(micropip.list().keys())))`
      );
      continue;
    }

    // 3. %time or %timeit line magics
    const timeMatch = trimmed.match(/^%(?:time|timeit)\s+(.+)$/);
    if (timeMatch) {
      transformedLines.push(timeMatch[1]);
      continue;
    }

    // 4. Directory / file inspection magics
    if (/^[%!]pwd\s*$/.test(trimmed)) {
      transformedLines.push(`import os; print(os.getcwd())`);
      continue;
    }
    if (/^[%!]ls(?:\s+.*)?$/.test(trimmed)) {
      transformedLines.push(`import os; print("\\n".join(sorted(os.listdir("."))))`);
      continue;
    }
    const cdMatch = trimmed.match(/^[%!]cd\s+(.+)$/);
    if (cdMatch) {
      const targetDir = cdMatch[1].trim().replace(/['"]/g, "");
      transformedLines.push(`import os; os.chdir(r"${targetDir}")`);
      continue;
    }
    const catMatch = trimmed.match(/^[%!]cat\s+(.+)$/);
    if (catMatch) {
      const targetFile = catMatch[1].trim().replace(/['"]/g, "");
      transformedLines.push(`with open(r"${targetFile}", "r", encoding="utf-8") as _f: print(_f.read())`);
      continue;
    }

    // 5. Harmless config/extension magics: %config, %load_ext, %reload_ext, %autoreload, %precision, %warnings
    if (/^%(?:config|load_ext|reload_ext|autoreload|precision|warnings)(?:\s+.*)?$/.test(trimmed)) {
      transformedLines.push(`# ${line} (IPython configuration)`);
      continue;
    }

    // 6. Cell magics at start of cell (%%time, %%capture, etc.)
    if (i === 0 && /^%%(?:time|capture)(?:\s+.*)?$/.test(trimmed)) {
      transformedLines.push(`# ${line}`);
      continue;
    }

    // 7. Generic fallback for any other line starting with % or !
    if (/^[%!][a-zA-Z_]\w*(?:\s+.*)?$/.test(trimmed)) {
      transformedLines.push(`# ${line} (IPython command ignored in WebAssembly)`);
      continue;
    }

    // Normal Python line
    transformedLines.push(line);
  }

  return {
    code: transformedLines.join("\n"),
    preOutput: preOutputs.length > 0 ? preOutputs.join("\n") + "\n" : "",
  };
}

function cleanPyodideTraceback(err, stderr, pythonTb) {
  // 1. If Python's own standard library formatted the exception cleanly, use it!
  if (pythonTb && typeof pythonTb === "string" && pythonTb.trim() && pythonTb.trim() !== "PythonError") {
    let clean = pythonTb.trim();
    clean = clean.replace(/File ["']<string>["']/g, 'File "<cell>"');
    clean = clean.replace(/File ["']<exec>["']/g, 'File "<cell>"');
    if (!clean.includes("Traceback") && !clean.includes("SyntaxError")) {
      clean = "Traceback (most recent call last):\n" + clean;
    }
    return clean;
  }

  // 2. Extract raw message from JS error object
  let raw = "";
  let errorType = err && err.type ? err.type : null;

  if (err && typeof err === "object") {
    if (err.message && typeof err.message === "string" && err.message.trim() && err.message.trim() !== "PythonError") {
      raw = err.message.trim();
    } else if (err.stack && typeof err.stack === "string" && err.stack.includes("Traceback")) {
      const stackLines = err.stack.split("\n");
      const pythonLines = [];
      for (const line of stackLines) {
        if (line.trim().startsWith("at ") && !line.includes("<exec>") && !line.includes("<cell>")) {
          break;
        }
        pythonLines.push(line);
      }
      raw = pythonLines.join("\n").trim();
    } else if (String(err) && String(err) !== "PythonError" && String(err) !== "Error") {
      raw = String(err).trim();
    }
  } else if (typeof err === "string" && err.trim() !== "PythonError") {
    raw = err.trim();
  }

  // 3. If raw is empty or literally "PythonError", try stderr or construct from errorType
  if (!raw || raw === "PythonError") {
    if (stderr && (stderr.includes("Traceback") || stderr.includes("Error:"))) {
      raw = stderr.trim();
    } else if (errorType && errorType !== "PythonError") {
      const detail = err && err.value ? `: ${err.value}` : ": Cell execution failed.";
      return `Traceback (most recent call last):\n  File "<cell>", line 1, in <module>\n${errorType}${detail}`;
    } else {
      return `Traceback (most recent call last):\n  File "<cell>", line 1, in <module>\nRuntimeError: Python cell execution failed with an unhandled exception.`;
    }
  }

  // 4. Strip leading 'PythonError: ' or 'PythonError\n'
  if (raw.startsWith("PythonError: ")) {
    raw = raw.substring("PythonError: ".length).trim();
  } else if (raw.startsWith("PythonError\n")) {
    raw = raw.substring("PythonError\n".length).trim();
  } else if (raw.startsWith("PythonError")) {
    raw = raw.replace(/^PythonError[:\s]*/, "").trim();
  }

  // 5. Split lines and filter out internal pyodide frames
  const lines = raw.split("\n");
  const filtered = [];
  let skippingInternal = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    // Check for internal Pyodide files or functions
    if (
      line.includes("_pyodide") ||
      line.includes("eval_code_async") ||
      line.includes("CodeRunner") ||
      line.includes("run_async") ||
      line.includes("pyodide.js") ||
      line.includes("_ts_")
    ) {
      skippingInternal = true;
      continue;
    }

    if (
      skippingInternal &&
      (trimmed.startsWith("coroutine =") ||
        trimmed.startsWith("await CodeRunner") ||
        trimmed.startsWith("^^^^"))
    ) {
      continue;
    }

    skippingInternal = false;
    filtered.push(line);
  }

  let cleaned = filtered.join("\n").trim();

  // Replace '<string>' or '<exec>' with '<cell>' for friendly Jupyter feel
  cleaned = cleaned.replace(/File ["']<string>["']/g, 'File "<cell>"');
  cleaned = cleaned.replace(/File ["']<exec>["']/g, 'File "<cell>"');

  // Ensure header starts cleanly
  if (!cleaned.includes("Traceback") && !cleaned.includes("SyntaxError") && cleaned.includes('File "<cell>"')) {
    cleaned = "Traceback (most recent call last):\n" + cleaned;
  }

  return cleaned || `Traceback (most recent call last):\n  File "<cell>", line 1\nPython Error: Cell execution failed.`;
}

self.onmessage = async (event) => {
  const { id, action, code, files, tests, cellIndex } = event.data;

  try {
    if (action === "INIT") {
      await ensurePyodide(files);
      self.postMessage({ id, type: "INIT_DONE", status: "ready" });
      return;
    }

    if (action === "MOUNT_FILES") {
      await ensurePyodide(files);
      self.postMessage({ id, type: "MOUNT_DONE", status: "ready" });
      return;
    }

    if (action === "RUN_CELL") {
      const py = await ensurePyodide(files);

      // 1. Transform IPython / Jupyter magics (%matplotlib inline, !pip install, etc.)
      const { code: transformedCode, preOutput } = await transformJupyterCode(
        code,
        py
      );

      self.postMessage({
        type: "STATUS",
        status: "busy",
        message: "Resolving packages...",
      });

      // 2. Load any built-in packages imported in code
      try {
        await py.loadPackagesFromImports(transformedCode);
      } catch (e) {
        // ignore
      }

      // 3. Ensure seaborn is installed if used
      if (
        transformedCode.includes("seaborn") ||
        transformedCode.includes("sns")
      ) {
        await ensureSeaborn(py);
      }

      // 4. Ensure matplotlib is loaded if used
      if (
        transformedCode.includes("matplotlib") ||
        transformedCode.includes("plt") ||
        transformedCode.includes(".plot(")
      ) {
        try {
          await py.loadPackage(["matplotlib"]);
        } catch (e) {
          // ignore
        }
      }

      self.postMessage({
        type: "STATUS",
        status: "busy",
        message: "Executing Python cell...",
      });

      await py.runPythonAsync(`
_ts_clear_last_error()
_ts_stdout = io.StringIO()
_ts_stderr = io.StringIO()
_ts_old_stdout = sys.stdout
_ts_old_stderr = sys.stderr
sys.stdout = _ts_stdout
sys.stderr = _ts_stderr
_ts_capture.figures = []
_ts_install_matplotlib_hook()
`);

      let evalResult = null;
      let errorTraceback = null;

      try {
        evalResult = await py.runPythonAsync(transformedCode);
        await py.runPythonAsync("_ts_finalize_figures()");
      } catch (err) {
        let pythonTb = null;
        let caughtStderr = "";
        try {
          const tbProxy = await py.runPythonAsync("_ts_format_exc_clean()");
          if (tbProxy && typeof tbProxy === "string" && tbProxy.trim()) {
            pythonTb = tbProxy.trim();
          }
        } catch (e) {
          // ignore
        }
        try {
          const errProxy = await py.runPythonAsync("_ts_stderr.getvalue()");
          if (errProxy && typeof errProxy === "string") {
            caughtStderr = errProxy;
          }
        } catch (e) {
          // ignore
        }
        errorTraceback = cleanPyodideTraceback(err, caughtStderr, pythonTb);
      } finally {
        const idx = typeof cellIndex === "number" && cellIndex > 0 ? cellIndex : 0;
        await py.runPythonAsync(`
sys.stdout = _ts_old_stdout
sys.stderr = _ts_old_stderr
last_output = _ts_stdout.getvalue().strip()
if ${idx} > 0:
    _ts_capture.cell_outputs[${idx}] = last_output
if last_output:
    _ts_capture.all_stdout.append(last_output)
all_output = chr(10).join(_ts_capture.all_stdout)
cell_outputs = _ts_capture.cell_outputs
`);
      }

      const rawStdout = await py.runPythonAsync("_ts_stdout.getvalue()");
      const stdout = (preOutput ? preOutput + (rawStdout || "") : rawStdout) || "";
      const stderr = await py.runPythonAsync("_ts_stderr.getvalue()");

      if (
        errorTraceback === "PythonError" ||
        (!errorTraceback && stderr && (stderr.includes("Traceback") || stderr.includes("Error:")))
      ) {
        let fallbackTb = null;
        try {
          const tbProxy = await py.runPythonAsync("_ts_format_exc_clean()");
          if (tbProxy && typeof tbProxy === "string" && tbProxy.trim()) {
            fallbackTb = tbProxy.trim();
          }
        } catch (e) {
          // ignore
        }
        errorTraceback = cleanPyodideTraceback(null, stderr, fallbackTb);
      }

      const imagesProxy = await py.runPythonAsync("_ts_capture.figures");
      const images =
        imagesProxy && imagesProxy.toJs ? Array.from(imagesProxy.toJs()) : [];
      if (imagesProxy && imagesProxy.destroy) imagesProxy.destroy();

      let html = null;
      let resultText = null;

      if (!errorTraceback && evalResult !== undefined && evalResult !== null) {
        try {
          py.globals.set("_ts_last_val", evalResult);
          const formattedProxy = await py.runPythonAsync(
            "_ts_format_result(_ts_last_val)"
          );
          const formatted = formattedProxy.toJs({
            dict_converter: Object.fromEntries,
          });
          html = formatted.html || null;
          resultText = formatted.text || null;
          formattedProxy.destroy();
        } catch (e) {
          // fallback
        }
        if (evalResult && evalResult.destroy) {
          evalResult.destroy();
        }
      }

      self.postMessage({
        id,
        type: "RUN_RESULT",
        status: "ready",
        output: {
          stdout,
          stderr: stderr || "",
          html,
          images,
          resultText,
          error: errorTraceback,
        },
      });
      return;
    }

    if (action === "AUTOGRADE") {
      const py = await ensurePyodide(files);
      const results = [];

      for (const test of tests || []) {
        try {
          const targetIdx =
            typeof test.targetCellIndex === "number" && test.targetCellIndex > 0
              ? test.targetCellIndex
              : 0;
          const { code: cleanAssertion } = await transformJupyterCode(
            test.assertionCode || "",
            py
          );
          py.globals.set("_ts_raw_assertion", cleanAssertion);
          py.globals.set("_ts_target_idx", targetIdx);
          await py.runPythonAsync(
            "_ts_run_autograde_check(_ts_raw_assertion, _ts_target_idx)"
          );
          results.push({ id: test.id, passed: true, error: null });
        } catch (err) {
          let testTb = null;
          try {
            const tbProxy = await py.runPythonAsync("_ts_format_exc_clean()");
            if (tbProxy && typeof tbProxy === "string" && tbProxy.trim()) {
              testTb = tbProxy.trim();
            }
          } catch (e) {
            // ignore
          }
          const cleanErr = cleanPyodideTraceback(err, "", testTb);
          const nonEmpties = cleanErr.trim().split("\n").filter((l) => l.trim().length > 0);
          const lastLine = nonEmpties[nonEmpties.length - 1] || cleanErr;
          results.push({ id: test.id, passed: false, error: lastLine });
        }
      }

      self.postMessage({
        id,
        type: "AUTOGRADE_RESULT",
        status: "ready",
        results,
      });
      return;
    }
  } catch (err) {
    self.postMessage({
      id,
      type: "WORKER_ERROR",
      status: "error",
      error: err && err.message ? err.message : String(err),
    });
  }
};

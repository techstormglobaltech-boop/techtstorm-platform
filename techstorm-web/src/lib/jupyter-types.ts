export interface JupyterCell {
  id: string;
  type: "code" | "markdown";
  source: string;
  defaultSource?: string;
  readOnly?: boolean; // When true, learners cannot edit or delete this cell
  executionCount?: number | null;
  output?: {
    stdout?: string;
    stderr?: string;
    html?: string; // e.g., Pandas DataFrame _repr_html_()
    images?: string[]; // base64 PNG plots from matplotlib/seaborn
    resultText?: string;
    error?: string;
    errorType?: string;
  } | null;
}

export interface JupyterDeliverable {
  id: string;
  stepNumber: number;
  title: string;
  description: string;
  targetBadge?: string;
  linkedTestId?: string;
}

export interface JupyterSchemaField {
  column: string;
  dtype: string;
  nullsAllowed: string;
}

export interface JupyterAutograderTest {
  id: string;
  label: string;
  points: number;
  assertionCode: string;
  targetCellIndex?: number | null; // null/0 = All Cells (Global), 1 = Cell #1, 2 = Cell #2, etc.
  targetCellId?: string | null;
  hint?: string;
}

export interface JupyterVideoTimestamp {
  id: string;
  time: string;
  seconds: number;
  title: string;
  description: string;
  targetCellIndex: number;
  targetCellId?: string | null;
  cellLabel: string;
}

export interface JupyterRubricItem {
  id: string;
  criterion: string;
  description: string;
  points: number;
}

export interface JupyterMountedFile {
  id?: string;
  folderPath?: string; // e.g. "data", "data/raw", "helpers", "config", or "" for root
  filename: string;
  sizeLabel: string;
  rowCountLabel: string;
  csvContent: string; // Raw text content (.csv, .json, .py, .txt, .sql, etc.)
}

export interface JupyterLabConfig {
  mode: "JUPYTER_LAB";
  kind?: "TECHSTORM_JUPYTER_LAB_V1";
  notebookFilename: string;
  taskBadge: string;
  estimatedMinutes: number;
  difficulty: "Beginner" | "Intermediate" | "Advanced";
  overview: string;
  proTip?: {
    title: string;
    content: string;
  };
  deliverables: JupyterDeliverable[];
  schemaPreview: JupyterSchemaField[];
  dataset?: JupyterMountedFile;
  datasets?: JupyterMountedFile[];
  cells: JupyterCell[];
  autograderTests: JupyterAutograderTest[];
  videoRecap?: {
    durationLabel: string;
    timestamps: JupyterVideoTimestamp[];
    transcript: Array<{ time: string; text: string }>;
  };
  rubric: JupyterRubricItem[];
}

/**
 * Returns the normalized relative path inside the Python virtual workspace,
 * e.g. "data/sales.csv" or "helpers/utils.py" or "sales.csv"
 */
export function getFileVirtualPath(file: JupyterMountedFile): string {
  const cleanName = (file.filename || "dataset.csv")
    .replace(/\\/g, "/")
    .replace(/^\/+/, "");
  if (cleanName.includes("/")) {
    return cleanName;
  }
  const cleanFolder = (file.folderPath ?? "data")
    .replace(/\\/g, "/")
    .replace(/^\/+|\/+$/g, "");
  return cleanFolder ? `${cleanFolder}/${cleanName}` : cleanName;
}

/**
 * Returns a Python load snippet based on the file extension and virtual path
 */
export function getPythonLoadSnippet(file: JupyterMountedFile): string {
  const vPath = getFileVirtualPath(file);
  const lower = vPath.toLowerCase();
  if (lower.endsWith(".csv")) {
    return `pd.read_csv("${vPath}")`;
  }
  if (lower.endsWith(".json")) {
    return `pd.read_json("${vPath}")`;
  }
  if (lower.endsWith(".tsv")) {
    return `pd.read_csv("${vPath}", sep="\\t")`;
  }
  if (lower.endsWith(".py")) {
    const modName = vPath.replace(/\.py$/i, "").replace(/\//g, ".");
    return `import ${modName}`;
  }
  return `open("${vPath}").read()`;
}

/**
 * Returns a deduplicated array of all mounted files for a lab config
 * (merging `datasets` array with legacy `dataset` field).
 */
export function getMountedFilesList(config?: JupyterLabConfig | null): JupyterMountedFile[] {
  if (!config) return [];
  if (Array.isArray(config.datasets) && config.datasets.length > 0) {
    return config.datasets.map((d, idx) => ({
      ...d,
      id: d.id || `file-${idx}-${d.filename}`,
      folderPath: d.folderPath !== undefined ? d.folderPath : "data",
    }));
  }
  if (config.dataset && config.dataset.filename) {
    return [
      {
        ...config.dataset,
        id: config.dataset.id || `file-0-${config.dataset.filename}`,
        folderPath:
          config.dataset.folderPath !== undefined
            ? config.dataset.folderPath
            : "data",
      },
    ];
  }
  return [];
}

export function isJupyterLabLesson(lesson: any): boolean {
  if (!lesson) return false;
  if (lesson.type === "JUPYTER_LAB") return true;
  if (
    typeof lesson.textContent === "string" &&
    lesson.textContent.trim().startsWith("{")
  ) {
    try {
      const parsed = JSON.parse(lesson.textContent);
      return (
        parsed?.mode === "JUPYTER_LAB" ||
        parsed?.kind === "TECHSTORM_JUPYTER_LAB_V1"
      );
    } catch {
      return false;
    }
  }
  return false;
}

export function parseJupyterLabConfig(lesson: any): JupyterLabConfig {
  const base = getDefaultJupyterLabConfig(lesson?.title, lesson?.description);
  if (
    typeof lesson?.textContent === "string" &&
    lesson.textContent.trim().startsWith("{")
  ) {
    try {
      const parsed = JSON.parse(lesson.textContent);
      if (
        parsed?.mode === "JUPYTER_LAB" ||
        parsed?.kind === "TECHSTORM_JUPYTER_LAB_V1"
      ) {
        const merged: JupyterLabConfig = {
          ...base,
          ...parsed,
          mode: "JUPYTER_LAB",
          cells:
            Array.isArray(parsed.cells) && parsed.cells.length > 0
              ? parsed.cells
              : base.cells,
          deliverables: Array.isArray(parsed.deliverables)
            ? parsed.deliverables
            : [],
          autograderTests: Array.isArray(parsed.autograderTests)
            ? parsed.autograderTests
            : [],
          rubric: Array.isArray(parsed.rubric) ? parsed.rubric : [],
        };
        const files = getMountedFilesList(merged);
        merged.datasets = files;
        merged.dataset = files[0] || undefined;
        return merged;
      }
    } catch {
      // Fallback to clean starter config below
    }
  }
  return base;
}

export function getDefaultJupyterLabConfig(
  title = "notebook",
  description?: string
): JupyterLabConfig {
  const safeSlug =
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_|_$/g, "")
      .slice(0, 32) || "notebook";

  return {
    mode: "JUPYTER_LAB",
    kind: "TECHSTORM_JUPYTER_LAB_V1",
    notebookFilename: `${safeSlug}.ipynb`,
    taskBadge: "Interactive Lab",
    estimatedMinutes: 15,
    difficulty: "Beginner",
    overview: description || "",
    deliverables: [],
    schemaPreview: [],
    dataset: undefined,
    datasets: [],
    cells: [
      {
        id: "cell-code-1",
        type: "code",
        source: `# Write your Python code below\n`,
        defaultSource: `# Write your Python code below\n`,
      },
    ],
    autograderTests: [],
    videoRecap: {
      durationLabel: "",
      timestamps: [],
      transcript: [],
    },
    rubric: [],
  };
}

/**
 * Parse a standard Jupyter `.ipynb` JSON file into our JupyterCell[] array
 */
export function parseIpynbJson(ipynbContent: string): JupyterCell[] {
  const parsed = JSON.parse(ipynbContent);
  if (!parsed || !Array.isArray(parsed.cells)) {
    throw new Error("Invalid .ipynb file: missing cells array");
  }

  return parsed.cells.map((cell: any, index: number) => {
    const rawSource = Array.isArray(cell.source)
      ? cell.source.join("")
      : typeof cell.source === "string"
      ? cell.source
      : "";
    const cellType = cell.cell_type === "markdown" ? "markdown" : "code";
    const isLocked =
      cell.metadata?.editable === false || cell.metadata?.readOnly === true;

    return {
      id: cell.id || `cell-${Date.now()}-${index}`,
      type: cellType,
      source: rawSource,
      defaultSource: rawSource,
      readOnly: isLocked,
    };
  });
}

/**
 * Export our JupyterCell[] array to a valid standard `.ipynb` JSON string
 * that can be opened in JupyterLab, VS Code, or Google Colab.
 */
export function exportCellsToIpynb(cells: JupyterCell[]): string {
  const notebook = {
    metadata: {
      kernelspec: {
        display_name: "Python 3 (Pyodide)",
        language: "python",
        name: "python3",
      },
      language_info: {
        name: "python",
        version: "3.11.0",
      },
    },
    nbformat: 4,
    nbformat_minor: 5,
    cells: cells.map((cell) => ({
      id: cell.id,
      cell_type: cell.type,
      metadata: cell.readOnly
        ? { editable: false, deletable: false, readOnly: true }
        : {},
      source: cell.source
        .split("\n")
        .map((line, i, arr) => (i < arr.length - 1 ? `${line}\n` : line)),
      ...(cell.type === "code"
        ? {
            execution_count: cell.executionCount || null,
            outputs: cell.output?.stdout
              ? [
                  {
                    output_type: "stream",
                    name: "stdout",
                    text: [cell.output.stdout],
                  },
                ]
              : [],
          }
        : {}),
    })),
  };

  return JSON.stringify(notebook, null, 2);
}

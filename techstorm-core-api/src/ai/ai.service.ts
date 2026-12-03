import {
  Injectable,
  InternalServerErrorException,
  OnModuleInit,
  OnModuleDestroy,
  Logger,
} from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { firstValueFrom } from 'rxjs';

interface CachedInsight {
  data: any;
  expiresAt: number;
}

@Injectable()
export class AiService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AiService.name);
  private readonly aiUrl: string;
  private readonly aiApiKey: string;
  private keepAliveInterval: NodeJS.Timeout;
  private readonly insightsCache = new Map<string, CachedInsight>();
  private readonly CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour TTL
  private readonly MAX_CACHE_ENTRIES = 100;

  constructor(
    private readonly httpService: HttpService,
    private readonly configService: ConfigService,
  ) {
    this.aiUrl = (
      this.configService.get<string>('AI_ENGINE_URL') || 'http://localhost:8000'
    ).replace(/\/+$/, '');
    this.aiApiKey = (this.configService.get<string>('AI_ENGINE_API_KEY') || '').trim();
  }

  private get requestHeaders(): Record<string, string> {
    return this.aiApiKey ? { 'X-API-Key': this.aiApiKey } : {};
  }

  private setCache(key: string, data: any) {
    if (this.insightsCache.size >= this.MAX_CACHE_ENTRIES) {
      const oldestKey = this.insightsCache.keys().next().value;
      if (oldestKey) {
        this.insightsCache.delete(oldestKey);
      }
    }
    this.insightsCache.set(key, {
      data,
      expiresAt: Date.now() + this.CACHE_TTL_MS,
    });
  }

  private isFallbackPayload(payload: any): boolean {
    if (!payload) return true;
    if (payload.fallback === true) return true;
    const summary = typeof payload.summary === 'string' ? payload.summary.toLowerCase() : '';
    return summary.includes('temporarily unavailable') || summary.includes('currently processing');
  }

  onModuleInit() {
    this.pingAiEngine();

    this.keepAliveInterval = setInterval(() => {
      this.pingAiEngine();
    }, 14 * 60 * 1000);
  }

  onModuleDestroy() {
    if (this.keepAliveInterval) {
      clearInterval(this.keepAliveInterval);
    }
  }

  private pingAiEngine() {
    this.logger.log(`[Keep-Alive] Pinging AI Engine at ${this.aiUrl}...`);
    this.httpService.get(this.aiUrl, { timeout: 5000 }).subscribe({
      next: () => this.logger.debug('AI Engine is active.'),
      error: (err) =>
        this.logger.warn(`AI Engine unreachable/sleeping. Wake-up signal sent. (${err.message})`),
    });
  }

  async generateCourseOutline(topic: string, level: string = 'Beginner') {
    try {
      const response = await firstValueFrom<any>(
        this.httpService.post(
          `${this.aiUrl}/api/v1/course/generate`,
          { topic, level },
          { timeout: 60000, headers: this.requestHeaders },
        ),
      );
      return response.data;
    } catch (error) {
      this.logger.error(`AI Generation Error: ${error.message}`);
      throw new InternalServerErrorException('AI Engine failed to generate outline');
    }
  }

  async generateQuiz(topic: string, difficulty: string = 'Intermediate') {
    try {
      const response = await firstValueFrom<any>(
        this.httpService.post(
          `${this.aiUrl}/api/v1/quiz/generate`,
          { topic, difficulty },
          { timeout: 45000, headers: this.requestHeaders },
        ),
      );
      return response.data;
    } catch (error) {
      this.logger.error(`AI Quiz Error: ${error.message}`);
      throw new InternalServerErrorException('AI Engine failed to generate quiz');
    }
  }

  async generatePlatformInsights(stats: any) {
    const cacheKey = `platform:${JSON.stringify(stats)}`;
    const cached = this.insightsCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data;
    }

    try {
      const response = await firstValueFrom<any>(
        this.httpService.post(`${this.aiUrl}/api/v1/reports/generate-insights`, stats, {
          timeout: 45000,
          headers: this.requestHeaders,
        }),
      );
      if (!this.isFallbackPayload(response.data)) {
        this.setCache(cacheKey, response.data);
      }
      return response.data;
    } catch (error) {
      this.logger.warn(`AI Platform Insights Error: ${error.message}`);
      return {
        fallback: true,
        summary: 'AI insights are temporarily unavailable.',
        insights: ['Maintain student engagement.', 'Review quiz performance.'],
        recommendation: 'Try again later.',
      };
    }
  }

  async generateMentorInsights(stats: any) {
    const cacheKey = `mentor:${JSON.stringify(stats)}`;
    const cached = this.insightsCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data;
    }

    try {
      const response = await firstValueFrom<any>(
        this.httpService.post(`${this.aiUrl}/api/v1/reports/generate-mentor-insights`, stats, {
          timeout: 45000,
          headers: this.requestHeaders,
        }),
      );
      if (!this.isFallbackPayload(response.data)) {
        this.setCache(cacheKey, response.data);
      }
      return response.data;
    } catch (error) {
      this.logger.warn(`AI Mentor Insights Error: ${error.message}`);
      return {
        fallback: true,
        summary: 'Mentor insights are temporarily unavailable.',
        insights: ['Check student progress manually.', 'Focus on active modules.'],
        recommendation: 'Try again later.',
      };
    }
  }

  async generateNewsletter() {
    try {
      const response = await firstValueFrom<any>(
        this.httpService.post(
          `${this.aiUrl}/api/v1/newsletter/generate`,
          {},
          { timeout: 120000, headers: this.requestHeaders },
        ),
      );
      return response.data;
    } catch (error) {
      this.logger.error(`AI Newsletter Error: ${error.message}`);
      throw new InternalServerErrorException('AI Engine failed to generate newsletter');
    }
  }

  async enhanceBlog(outline: string) {
    try {
      const response = await firstValueFrom<any>(
        this.httpService.post(
          `${this.aiUrl}/api/v1/blog/enhance`,
          { outline },
          { timeout: 120000, headers: this.requestHeaders },
        ),
      );
      return response.data;
    } catch (error) {
      this.logger.error(`AI Blog Enhance Error: ${error.message}`);
      throw new InternalServerErrorException('AI Engine failed to enhance blog post');
    }
  }

  async reviewCode(code: string, assignmentDescription: string) {
    try {
      const response = await firstValueFrom<any>(
        this.httpService.post(
          `${this.aiUrl}/api/v1/code-review/socratic`,
          { code, assignmentDescription },
          { timeout: 60000, headers: this.requestHeaders },
        ),
      );
      return response.data;
    } catch (error) {
      this.logger.error(`AI Code Review Error: ${error.message}`);
      throw new InternalServerErrorException('AI Engine failed to review code');
    }
  }

  async generateJupyterLab(
    title: string,
    description: string = '',
    difficulty: string = 'Beginner',
  ) {
    try {
      const response = await firstValueFrom<any>(
        this.httpService.post(
          `${this.aiUrl}/api/v1/course/generate-lab`,
          { title, description, difficulty },
          { timeout: 60000, headers: this.requestHeaders },
        ),
      );
      return response.data;
    } catch (error) {
      this.logger.warn(`AI Lab Generation failed, serving starter template: ${error.message}`);
      const slug = (title || 'interactive_lab')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '');
      const datasetFile = `${slug || 'lab'}_data.csv`;
      const ts = Date.now();
      return {
        kind: 'TECHSTORM_JUPYTER_LAB_V1',
        notebookFilename: `${slug || 'starter_lab'}.ipynb`,
        estimatedMinutes: 20,
        difficulty: difficulty || 'Beginner',
        overview:
          description ||
          `### ${title}\nIn this interactive lab, you will load the mounted dataset from \`data/${datasetFile}\`, perform transformations in Python 3.12, and verify your output against the automated grading checks.`,
        deliverables: [
          {
            id: `step-${ts}-1`,
            stepNumber: 1,
            title: 'Load the Mounted Dataset',
            description: `Use pandas to load 'data/${datasetFile}' into a DataFrame named df.`,
            targetBadge: 'Target: Cell [2]',
          },
          {
            id: `step-${ts}-2`,
            stepNumber: 2,
            title: 'Compute Summary Result',
            description: 'Inspect the dataset and print the total row count using print(len(df)).',
            targetBadge: 'Target: Cell [3]',
          },
        ],
        datasets: [
          {
            folderPath: 'data',
            filename: datasetFile,
            sizeLabel: '0.4 KB',
            rowCountLabel: '4 rows • 3 columns',
            csvContent:
              'id,category,score\n1,Foundations,88\n2,Analytics,94\n3,Automation,91\n4,Optimization,97',
          },
        ],
        cells: [
          {
            id: `cell-${ts}-1`,
            type: 'markdown',
            source: `### ${title}\n${description || 'Complete the code cells below and run the automated tests to verify your work.'}`,
            defaultSource: `### ${title}\n${description || 'Complete the code cells below and run the automated tests to verify your work.'}`,
          },
          {
            id: `cell-${ts}-2`,
            type: 'code',
            source: `import pandas as pd\n\n# Step 1: Load the mounted dataset from the virtual 'data/' folder\ndf = pd.read_csv("data/${datasetFile}")\ndf.head()`,
            defaultSource: `import pandas as pd\n\n# Step 1: Load the mounted dataset from the virtual 'data/' folder\ndf = pd.read_csv("data/${datasetFile}")\ndf.head()`,
          },
          {
            id: `cell-${ts}-3`,
            type: 'code',
            source: `# Step 2: Print the number of rows in df\nprint(len(df))`,
            defaultSource: `# Step 2: Print the number of rows in df\nprint(len(df))`,
          },
        ],
        autograderTests: [
          {
            id: `test-${ts}-1`,
            label: 'Test 1.1: DataFrame Loaded',
            points: 50,
            targetCellIndex: 2,
            assertionCode: `assert "df" in globals() and len(df) > 0, "Load 'data/${datasetFile}' into a variable named df"`,
            hint: `Use df = pd.read_csv("data/${datasetFile}") in Cell [2].`,
          },
          {
            id: `test-${ts}-2`,
            label: 'Test 1.2: Printed Row Count',
            points: 50,
            targetCellIndex: 3,
            assertionCode: `assert "4" in last_output, f"Expected Cell [3] to print 4, but got '{last_output}'"`,
            hint: 'Call print(len(df)) in Cell [3].',
          },
        ],
        rubric: [
          {
            id: `rub-${ts}-1`,
            criterion: 'Data Loading & Workspace Paths',
            description: 'Loads files cleanly from the virtual data/ directory into Pandas.',
            points: 50,
          },
          {
            id: `rub-${ts}-2`,
            criterion: 'Output Verification',
            description: 'Produces accurate output verified by the automated test suite.',
            points: 50,
          },
        ],
      };
    }
  }
}

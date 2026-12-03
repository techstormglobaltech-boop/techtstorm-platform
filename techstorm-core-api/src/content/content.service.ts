import {
  Injectable,
  ForbiddenException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AiService } from '../ai/ai.service';

@Injectable()
export class ContentService {
  constructor(
    private prisma: PrismaService,
    private aiService: AiService,
  ) {}

  // MODULES
  async createModule(userId: string, role: string, courseId: string, title: string) {
    await this.validateOwnership(userId, role, courseId);

    const lastModule = await this.prisma.module.findFirst({
      where: { courseId },
      orderBy: { position: 'desc' },
    });

    return this.prisma.module.create({
      data: {
        title,
        courseId,
        position: lastModule ? lastModule.position + 1 : 0,
      },
    });
  }

  async deleteModule(userId: string, role: string, moduleId: string) {
    const mod = await this.prisma.module.findUnique({
      where: { id: moduleId },
      include: { course: true },
    });
    if (!mod) throw new NotFoundException('Module not found');
    if (role !== 'ADMIN' && mod.course.instructorId !== userId) {
      throw new ForbiddenException();
    }

    return this.prisma.module.delete({ where: { id: moduleId } });
  }

  async reorderModules(userId: string, role: string, courseId: string, orderedModuleIds: string[]) {
    await this.validateOwnership(userId, role, courseId);
    if (!Array.isArray(orderedModuleIds)) {
      throw new BadRequestException('orderedModuleIds must be an array');
    }

    // Scope every update by both id AND courseId to prevent cross-course IDOR
    return this.prisma.$transaction(
      orderedModuleIds.map((id, index) =>
        this.prisma.module.updateMany({
          where: { id, courseId },
          data: { position: index },
        }),
      ),
    );
  }

  // LESSONS
  async createLesson(
    userId: string,
    role: string,
    moduleId: string,
    title: string,
    type: any = 'VIDEO',
    textContent: string = null,
  ) {
    const mod = await this.prisma.module.findUnique({
      where: { id: moduleId },
      include: { course: true },
    });
    if (!mod) throw new NotFoundException('Module not found');
    if (role !== 'ADMIN' && mod.course.instructorId !== userId) {
      throw new ForbiddenException();
    }

    const lastLesson = await this.prisma.lesson.findFirst({
      where: { moduleId },
      orderBy: { position: 'desc' },
    });

    const isJupyterLab =
      type === 'JUPYTER_LAB' ||
      (typeof textContent === 'string' &&
        (textContent.includes('"JUPYTER_LAB"') ||
          textContent.includes('"TECHSTORM_JUPYTER_LAB_V1"')));
    const normalizedType = type === 'JUPYTER_LAB' ? 'ASSIGNMENT' : type;

    const lesson = await this.prisma.lesson.create({
      data: {
        title,
        moduleId,
        position: lastLesson ? lastLesson.position + 1 : 0,
        type: normalizedType,
        textContent,
      },
    });

    if (isJupyterLab) {
      await this.prisma.assignment.create({
        data: {
          lessonId: lesson.id,
          title: `${title} (Jupyter Lab)`,
          description: `Complete the interactive Jupyter Notebook lab cells and pass the automated grader checks for ${title}.`,
        },
      });
    }

    return lesson;
  }

  async updateLesson(userId: string, role: string, lessonId: string, data: any) {
    const lesson = await this.prisma.lesson.findUnique({
      where: { id: lessonId },
      include: { module: { include: { course: true } }, assignments: true },
    });
    if (!lesson) throw new NotFoundException('Lesson not found');
    if (role !== 'ADMIN' && lesson.module.course.instructorId !== userId) {
      throw new ForbiddenException();
    }

    const updated = await this.prisma.lesson.update({
      where: { id: lessonId },
      data: {
        ...(data.title !== undefined && { title: data.title }),
        ...(data.description !== undefined && { description: data.description }),
        ...(data.videoType !== undefined && { videoType: data.videoType }),
        ...(data.videoUrl !== undefined && { videoUrl: data.videoUrl }),
        textContent: data.textContent !== undefined ? data.textContent : lesson.textContent,
        ...(data.isFree !== undefined && { isFree: Boolean(data.isFree) }),
        ...(data.duration !== undefined && {
          duration: data.duration ? parseInt(data.duration, 10) : null,
        }),
      },
    });

    if (
      typeof data.textContent === 'string' &&
      (data.textContent.includes('"JUPYTER_LAB"') ||
        data.textContent.includes('"TECHSTORM_JUPYTER_LAB_V1"')) &&
      (!lesson.assignments || lesson.assignments.length === 0)
    ) {
      await this.prisma.assignment.create({
        data: {
          lessonId: lesson.id,
          title: `${updated.title} (Jupyter Lab)`,
          description:
            updated.description ||
            `Complete the interactive Jupyter Notebook lab for ${updated.title}.`,
        },
      });
    }

    return updated;
  }

  async addAttachment(userId: string, role: string, lessonId: string, fileData: any) {
    await this.validateLessonOwnership(userId, role, lessonId);
    return this.prisma.lessonAttachment.create({
      data: {
        lessonId,
        name: fileData.name,
        url: fileData.url,
        type: fileData.type,
        size: fileData.size,
      },
    });
  }

  async deleteAttachment(userId: string, role: string, attachmentId: string) {
    const attachment = await this.prisma.lessonAttachment.findUnique({
      where: { id: attachmentId },
      include: { lesson: { include: { module: { include: { course: true } } } } },
    });
    if (!attachment) throw new NotFoundException('Attachment not found');
    if (role !== 'ADMIN' && attachment.lesson.module.course.instructorId !== userId) {
      throw new ForbiddenException();
    }
    return this.prisma.lessonAttachment.delete({ where: { id: attachmentId } });
  }

  async deleteLesson(userId: string, role: string, lessonId: string) {
    const lesson = await this.prisma.lesson.findUnique({
      where: { id: lessonId },
      include: { module: { include: { course: true } } },
    });
    if (!lesson) throw new NotFoundException('Lesson not found');
    if (role !== 'ADMIN' && lesson.module.course.instructorId !== userId) {
      throw new ForbiddenException();
    }

    return this.prisma.lesson.delete({ where: { id: lessonId } });
  }

  // QUIZZES
  async saveQuiz(
    userId: string,
    role: string,
    lessonId: string,
    data: { title: string; id?: string },
  ) {
    await this.validateLessonOwnership(userId, role, lessonId);

    if (data.id) {
      const existing = await this.prisma.quiz.findFirst({
        where: { id: data.id, lessonId },
      });
      if (!existing) {
        throw new ForbiddenException('Quiz does not belong to this lesson.');
      }
      return this.prisma.quiz.update({
        where: { id: existing.id },
        data: { title: data.title },
      });
    }

    return this.prisma.quiz.create({
      data: { title: data.title, lessonId },
    });
  }

  async generateAiQuiz(userId: string, role: string, lessonId: string) {
    await this.validateLessonOwnership(userId, role, lessonId);
    const lesson = await this.prisma.lesson.findUnique({ where: { id: lessonId } });
    if (!lesson) throw new NotFoundException('Lesson not found');

    const aiQuiz = await this.aiService.generateQuiz(lesson.title);

    return this.prisma.$transaction(async (tx) => {
      const existingQuiz = await tx.quiz.findFirst({ where: { lessonId } });
      const quiz = existingQuiz
        ? await tx.quiz.update({ where: { id: existingQuiz.id }, data: { title: aiQuiz.title } })
        : await tx.quiz.create({ data: { title: aiQuiz.title, lessonId } });

      for (const aiQ of aiQuiz.questions || []) {
        await tx.question.create({
          data: {
            quizId: quiz.id,
            text: aiQ.text,
            correctAnswer: aiQ.correct_answer,
            options: {
              create: (aiQ.options || []).map((opt: string) => ({ text: opt })),
            },
          },
        });
      }

      return quiz;
    });
  }

  // QUESTIONS
  async addQuestion(userId: string, role: string, quizId: string, data: any) {
    const quiz = await this.prisma.quiz.findUnique({
      where: { id: quizId },
      include: { lesson: { include: { module: { include: { course: true } } } } },
    });
    if (!quiz) throw new NotFoundException('Quiz not found');
    if (role !== 'ADMIN' && quiz.lesson.module.course.instructorId !== userId) {
      throw new ForbiddenException();
    }

    return this.prisma.question.create({
      data: {
        quizId,
        text: data.text,
        correctAnswer: data.correctAnswer,
        options: {
          create: (data.options || []).map((opt: string) => ({ text: opt })),
        },
      },
    });
  }

  async deleteQuestion(userId: string, role: string, questionId: string) {
    const question = await this.prisma.question.findUnique({
      where: { id: questionId },
      include: {
        quiz: { include: { lesson: { include: { module: { include: { course: true } } } } } },
      },
    });
    if (!question) throw new NotFoundException('Question not found');
    if (role !== 'ADMIN' && question.quiz.lesson.module.course.instructorId !== userId) {
      throw new ForbiddenException();
    }

    return this.prisma.question.delete({ where: { id: questionId } });
  }

  // ASSIGNMENTS
  async saveAssignment(
    userId: string,
    role: string,
    lessonId: string,
    data: { title: string; description: string; id?: string },
  ) {
    await this.validateLessonOwnership(userId, role, lessonId);

    if (data.id) {
      const existing = await this.prisma.assignment.findFirst({
        where: { id: data.id, lessonId },
      });
      if (!existing) {
        throw new ForbiddenException('Assignment does not belong to this lesson.');
      }
      return this.prisma.assignment.update({
        where: { id: existing.id },
        data: { title: data.title, description: data.description },
      });
    }

    return this.prisma.assignment.create({
      data: { title: data.title, description: data.description, lessonId },
    });
  }

  // Helpers
  private async validateOwnership(userId: string, role: string, courseId: string) {
    const course = await this.prisma.course.findUnique({ where: { id: courseId } });
    if (!course) throw new NotFoundException('Course not found');
    if (role !== 'ADMIN' && course.instructorId !== userId) {
      throw new ForbiddenException();
    }
  }

  private async validateLessonOwnership(userId: string, role: string, lessonId: string) {
    const lesson = await this.prisma.lesson.findUnique({
      where: { id: lessonId },
      include: { module: { include: { course: true } } },
    });
    if (!lesson) throw new NotFoundException('Lesson not found');
    if (role !== 'ADMIN' && lesson.module.course.instructorId !== userId) {
      throw new ForbiddenException();
    }
  }
}

import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AiService } from '../ai/ai.service';
import { MailService } from '../mail/mail.service';
import { ConfigService } from '@nestjs/config';
import { CourseStatus } from '@prisma/client';
import { resolveFrontendUrl } from '../auth/jwt-secret.util';

@Injectable()
export class CourseService {
  private readonly logger = new Logger(CourseService.name);

  constructor(
    private prisma: PrismaService,
    private aiService: AiService,
    private mailService: MailService,
    private configService: ConfigService,
  ) {}

  async findAll(userId: string, role: string) {
    const isAdmin = role === 'ADMIN';
    return this.prisma.course.findMany({
      where: isAdmin ? {} : { instructorId: userId },
      orderBy: { createdAt: 'desc' },
      include: {
        instructor: {
          select: { name: true, email: true },
        },
        _count: {
          select: {
            modules: true,
            enrollments: true,
          },
        },
      },
    });
  }

  async findOneForEdit(id: string, userId: string, role?: string) {
    const course = await this.prisma.course.findUnique({
      where: { id },
      include: {
        modules: {
          orderBy: { position: 'asc' },
          include: {
            lessons: {
              orderBy: { position: 'asc' },
              include: {
                quizzes: {
                  include: {
                    questions: {
                      include: {
                        options: true,
                      },
                    },
                  },
                },
                assignments: true,
                attachments: true,
              },
            },
          },
        },
      },
    });

    if (!course) throw new NotFoundException('Course not found');
    if (role !== 'ADMIN' && course.instructorId !== userId) {
      throw new ForbiddenException('You do not have permission to edit this course.');
    }

    return course;
  }

  async create(userId: string, title: string) {
    if (!title || !title.trim()) {
      throw new BadRequestException('Course title is required.');
    }
    return this.prisma.course.create({
      data: {
        title: title.trim(),
        instructorId: userId,
        status: CourseStatus.DRAFT,
      },
    });
  }

  async generateWithAi(userId: string, topic: string, level: string) {
    const outline = await this.aiService.generateCourseOutline(topic, level);

    return this.prisma.$transaction(
      async (tx) => {
        return tx.course.create({
          data: {
            title: outline.title,
            description: outline.description,
            instructorId: userId,
            status: CourseStatus.DRAFT,
            modules: {
              create: outline.modules.map((mod: any, index: number) => ({
                title: mod.title,
                position: index,
                lessons: {
                  create: mod.lessons.map((lesson: any, lIndex: number) => ({
                    title: lesson.title,
                    description: lesson.description,
                    position: lIndex,
                    type:
                      lesson.jupyter_lab && typeof lesson.jupyter_lab === 'object'
                        ? 'ASSIGNMENT'
                        : lesson.type || (lesson.assignment ? 'ASSIGNMENT' : 'VIDEO'),
                    textContent:
                      lesson.jupyter_lab && typeof lesson.jupyter_lab === 'object'
                        ? JSON.stringify({ ...lesson.jupyter_lab, kind: 'TECHSTORM_JUPYTER_LAB_V1' })
                        : lesson.textContent || null,
                    videoUrl: lesson.video_url || null,
                    quizzes: lesson.quiz
                      ? {
                          create: {
                            title: lesson.quiz.title,
                            questions: {
                              create: lesson.quiz.questions.map((q: any) => ({
                                text: q.text,
                                correctAnswer: q.correct_answer,
                                options: {
                                  create: q.options.map((opt: string) => ({
                                    text: opt,
                                  })),
                                },
                              })),
                            },
                          },
                        }
                      : undefined,
                    assignments:
                      lesson.assignment ||
                      (lesson.jupyter_lab && typeof lesson.jupyter_lab === 'object')
                        ? {
                            create: {
                              title: lesson.assignment?.title || `${lesson.title} — Lab Submission`,
                              description:
                                lesson.assignment?.description ||
                                lesson.description ||
                                'Complete the interactive JupyterLab notebook and pass all autograder checks.',
                            },
                          }
                        : undefined,
                  })),
                },
              })),
            },
          },
        });
      },
      {
        maxWait: 10000,
        timeout: 20000,
      },
    );
  }

  async update(id: string, userId: string, data: any, role?: string) {
    const course = await this.prisma.course.findUnique({ where: { id } });
    if (!course) throw new NotFoundException('Course not found');
    if (role !== 'ADMIN' && course.instructorId !== userId) {
      throw new ForbiddenException('You do not have permission to update this course.');
    }

    const parsedPrice =
      data.price !== undefined && data.price !== '' && data.price !== null
        ? parseFloat(data.price)
        : null;

    return this.prisma.course.update({
      where: { id },
      data: {
        ...(data.title !== undefined && { title: data.title }),
        ...(data.description !== undefined && { description: data.description }),
        ...(data.image !== undefined && { image: data.image }),
        ...(data.price !== undefined && {
          price: Number.isFinite(parsedPrice) ? parsedPrice : null,
        }),
        ...(data.category !== undefined && { category: data.category }),
        ...(data.status && { status: data.status }),
      },
    });
  }

  async toggleStatus(id: string, userId: string, role?: string) {
    const course = await this.prisma.course.findUnique({ where: { id } });
    if (!course) throw new NotFoundException('Course not found');
    if (role !== 'ADMIN' && course.instructorId !== userId) {
      throw new ForbiddenException('You do not have permission to modify this course.');
    }

    const newStatus =
      course.status === CourseStatus.PUBLISHED ? CourseStatus.DRAFT : CourseStatus.PUBLISHED;
    return this.prisma.course.update({
      where: { id },
      data: { status: newStatus },
    });
  }

  async remove(id: string, userId: string, role?: string) {
    const course = await this.prisma.course.findUnique({ where: { id } });
    if (!course) throw new NotFoundException('Course not found');
    if (role !== 'ADMIN' && course.instructorId !== userId) {
      throw new ForbiddenException('You do not have permission to delete this course.');
    }
    return this.prisma.course.delete({ where: { id } });
  }

  async getSubmissions(courseId: string, userId: string, role?: string) {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: { instructorId: true },
    });
    if (!course) throw new NotFoundException('Course not found');
    if (role !== 'ADMIN' && course.instructorId !== userId) {
      throw new ForbiddenException('You do not have permission to view submissions for this course.');
    }

    const submissions = await this.prisma.assignmentSubmission.findMany({
      where: {
        assignment: {
          lesson: {
            module: {
              courseId,
            },
          },
        },
      },
      include: {
        user: { select: { name: true, email: true } },
        assignment: {
          select: {
            id: true,
            title: true,
            lesson: {
              select: {
                id: true,
                title: true,
                module: {
                  select: {
                    id: true,
                    title: true,
                    position: true,
                  },
                },
              },
            },
          },
        },
      },
      orderBy: { submittedAt: 'desc' },
    });

    return submissions.filter((sub) => {
      try {
        const parsed = JSON.parse(sub.content);
        if (parsed?.isDraft === true) {
          return false;
        }
      } catch {}
      return true;
    });
  }

  async gradeSubmission(
    submissionId: string,
    userId: string,
    role: string,
    data: { grade: string; feedback: string },
  ) {
    const submission = await this.prisma.assignmentSubmission.findUnique({
      where: { id: submissionId },
      include: {
        assignment: {
          select: {
            lesson: {
              select: {
                module: {
                  select: {
                    course: { select: { instructorId: true } },
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!submission) throw new NotFoundException('Submission not found');

    const instructorId = submission.assignment.lesson.module.course.instructorId;
    if (role !== 'ADMIN' && instructorId !== userId) {
      throw new ForbiddenException('You do not have permission to grade this submission.');
    }

    return this.prisma.assignmentSubmission.update({
      where: { id: submissionId },
      data: {
        grade: data.grade,
        feedback: data.feedback,
        status: 'GRADED',
      },
    });
  }

  async getStudentsForMentor(mentorId: string) {
    const enrollments = await this.prisma.enrollment.findMany({
      where: {
        course: {
          instructorId: mentorId,
          status: 'PUBLISHED',
        },
      },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            image: true,
            createdAt: true,
          },
        },
        course: {
          select: {
            id: true,
            title: true,
          },
        },
      },
    });

    if (enrollments.length === 0) {
      return [];
    }

    const courseIds = Array.from(new Set(enrollments.map((e) => e.courseId)));
    const studentIds = Array.from(new Set(enrollments.map((e) => e.user.id)));

    // Bulk-fetch all lessons, progress, quiz attempts, and submissions in 4 parallel queries (O(1) round-trips)
    const [lessons, completedProgress, allQuizAttempts, allSubmissions] = await Promise.all([
      this.prisma.lesson.findMany({
        where: { module: { courseId: { in: courseIds } } },
        select: { id: true, module: { select: { courseId: true } } },
      }),
      this.prisma.lessonProgress.findMany({
        where: {
          userId: { in: studentIds },
          isCompleted: true,
          lesson: { module: { courseId: { in: courseIds } } },
        },
        select: {
          userId: true,
          lesson: { select: { module: { select: { courseId: true } } } },
        },
      }),
      this.prisma.quizAttempt.findMany({
        where: {
          userId: { in: studentIds },
          quiz: { lesson: { module: { courseId: { in: courseIds } } } },
        },
        include: {
          quiz: {
            select: {
              title: true,
              lesson: { select: { module: { select: { courseId: true } } } },
            },
          },
        },
      }),
      this.prisma.assignmentSubmission.findMany({
        where: {
          userId: { in: studentIds },
          assignment: { lesson: { module: { courseId: { in: courseIds } } } },
        },
        include: {
          assignment: {
            select: {
              id: true,
              title: true,
              lesson: {
                select: {
                  title: true,
                  module: { select: { title: true, courseId: true } },
                },
              },
            },
          },
        },
      }),
    ]);

    const totalLessonsByCourse = new Map<string, number>();
    for (const lesson of lessons) {
      const cid = lesson.module.courseId;
      totalLessonsByCourse.set(cid, (totalLessonsByCourse.get(cid) || 0) + 1);
    }

    const completedByPair = new Map<string, number>();
    for (const prog of completedProgress) {
      const key = `${prog.userId}:${prog.lesson.module.courseId}`;
      completedByPair.set(key, (completedByPair.get(key) || 0) + 1);
    }

    const quizAttemptsByPair = new Map<string, any[]>();
    for (const attempt of allQuizAttempts) {
      const key = `${attempt.userId}:${attempt.quiz.lesson.module.courseId}`;
      const list = quizAttemptsByPair.get(key) || [];
      list.push(attempt);
      quizAttemptsByPair.set(key, list);
    }

    const submissionsByPair = new Map<string, any[]>();
    for (const sub of allSubmissions) {
      const key = `${sub.userId}:${sub.assignment.lesson.module.courseId}`;
      const list = submissionsByPair.get(key) || [];
      list.push(sub);
      submissionsByPair.set(key, list);
    }

    const studentMap = new Map<string, any>();

    for (const enrollment of enrollments) {
      const studentId = enrollment.user.id;
      if (!studentMap.has(studentId)) {
        studentMap.set(studentId, {
          ...enrollment.user,
          enrolledCourses: [],
        });
      }

      const pairKey = `${studentId}:${enrollment.courseId}`;
      const totalLessons = totalLessonsByCourse.get(enrollment.courseId) || 0;
      const completedLessons = completedByPair.get(pairKey) || 0;
      const progress =
        totalLessons === 0 ? 0 : Math.min(100, Math.round((completedLessons / totalLessons) * 100));

      studentMap.get(studentId).enrolledCourses.push({
        id: enrollment.course.id,
        title: enrollment.course.title,
        enrolledAt: enrollment.enrolledAt,
        enrollmentId: enrollment.id,
        status: enrollment.status,
        paymentReference: enrollment.paymentReference,
        progress,
        quizAttempts: quizAttemptsByPair.get(pairKey) || [],
        submissions: submissionsByPair.get(pairKey) || [],
      });
    }

    return Array.from(studentMap.values());
  }

  async getPendingEnrollmentsForMentor(mentorId: string) {
    return this.prisma.enrollment.findMany({
      where: {
        course: {
          instructorId: mentorId,
        },
        status: 'PENDING',
      },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            image: true,
          },
        },
        course: {
          select: {
            id: true,
            title: true,
            price: true,
            image: true,
          },
        },
      },
      orderBy: { enrolledAt: 'desc' },
    });
  }

  async updateEnrollmentStatus(
    userId: string,
    userRole: string,
    enrollmentId: string,
    status: 'APPROVED' | 'REJECTED',
  ) {
    if (status !== 'APPROVED' && status !== 'REJECTED') {
      throw new BadRequestException('Invalid enrollment status.');
    }

    const enrollment = await this.prisma.enrollment.findUnique({
      where: { id: enrollmentId },
      include: {
        course: true,
        user: { select: { id: true, name: true, email: true } },
      },
    });

    if (!enrollment) {
      throw new NotFoundException('Enrollment not found');
    }

    const isPrivileged = userRole === 'ADMIN' || enrollment.course.instructorId === userId;
    if (!isPrivileged) {
      throw new ForbiddenException('You do not have permission to manage this enrollment.');
    }

    const updated = await this.prisma.enrollment.update({
      where: { id: enrollmentId },
      data: { status },
    });

    const frontendUrl = resolveFrontendUrl(this.configService);

    if (status === 'APPROVED' && enrollment.user?.email) {
      const courseLink = `${frontendUrl}/learn/${enrollment.courseId}`;
      this.mailService
        .sendEnrollmentApprovedEmail(enrollment.user.email, enrollment.course.title, courseLink)
        .catch((err) => this.logger.error('Failed to send approval email', err));
    } else if (status === 'REJECTED' && enrollment.user?.email) {
      const coursePageLink = `${frontendUrl}/courses/${enrollment.courseId}`;
      this.mailService
        .sendEnrollmentRejectedEmail(enrollment.user.email, enrollment.course.title, coursePageLink)
        .catch((err) => this.logger.error('Failed to send rejection email', err));
    }

    return updated;
  }
}

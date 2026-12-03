import {
  Injectable,
  ForbiddenException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from '../mail/mail.service';

const MAX_RECURRING_MEETINGS = 52;

@Injectable()
export class MeetingsService {
  constructor(
    private prisma: PrismaService,
    private mailService: MailService,
  ) {}

  async create(userId: string, role: string, data: any) {
    if (role !== 'MENTOR' && role !== 'ADMIN') throw new ForbiddenException();

    const course = await this.prisma.course.findUnique({
      where: { id: data.courseId },
      select: { instructorId: true },
    });
    if (!course) throw new NotFoundException('Course not found');
    if (role !== 'ADMIN' && course.instructorId !== userId) {
      throw new ForbiddenException('You can only schedule meetings for courses you instruct.');
    }

    const start = new Date(data.startTime);
    if (isNaN(start.getTime())) {
      throw new BadRequestException('Invalid startTime.');
    }

    if (!data.isRecurring) {
      return this.prisma.meeting.create({
        data: {
          title: data.title,
          description: data.description,
          startTime: start,
          link: data.link,
          courseId: data.courseId,
          mentorId: userId,
        },
      });
    }

    const end = new Date(data.endDate);
    if (isNaN(end.getTime()) || end < start) {
      throw new BadRequestException('Invalid endDate for recurring meetings.');
    }

    const maxEnd = new Date(start.getTime() + 365 * 24 * 60 * 60 * 1000);
    if (end > maxEnd) {
      throw new BadRequestException('Recurring series cannot span more than 1 year.');
    }

    const selectedDays = Array.isArray(data.daysOfWeek) ? data.daysOfWeek.map(Number) : [];
    const meetingsToCreate: any[] = [];
    const current = new Date(start);

    while (current <= end && meetingsToCreate.length < MAX_RECURRING_MEETINGS) {
      if (selectedDays.includes(current.getDay())) {
        meetingsToCreate.push({
          title: data.title,
          description: data.description,
          startTime: new Date(current),
          link: data.link,
          courseId: data.courseId,
          mentorId: userId,
        });
      }
      current.setDate(current.getDate() + 1);
    }

    if (meetingsToCreate.length === 0) {
      throw new BadRequestException('No matching dates found in the recurring schedule.');
    }

    return this.prisma.meeting.createMany({ data: meetingsToCreate });
  }

  async findMentorMeetings(userId: string) {
    return this.prisma.meeting.findMany({
      where: {
        mentorId: userId,
        startTime: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
      },
      include: {
        course: { select: { title: true } },
        mentee: { select: { name: true, image: true, email: true } },
      },
      orderBy: { startTime: 'asc' },
    });
  }

  async findMenteeMeetings(userId: string) {
    return this.prisma.meeting.findMany({
      where: {
        OR: [
          { course: { enrollments: { some: { userId, status: 'APPROVED' } } }, menteeId: null },
          { menteeId: userId },
        ],
        startTime: { gte: new Date(Date.now() - 60 * 60 * 1000) },
      },
      include: {
        course: { select: { title: true } },
        mentor: { select: { name: true } },
      },
      orderBy: { startTime: 'asc' },
    });
  }

  async requestSession(userId: string, data: any) {
    const course = await this.prisma.course.findUnique({
      where: { id: data.courseId },
      select: { instructorId: true },
    });
    if (!course) throw new NotFoundException('Course not found');

    const enrollment = await this.prisma.enrollment.findUnique({
      where: {
        userId_courseId: { userId, courseId: data.courseId },
      },
    });

    if (!enrollment || enrollment.status !== 'APPROVED') {
      throw new ForbiddenException(
        'You must have an approved enrollment in this course to request a session.',
      );
    }

    return this.prisma.meeting.create({
      data: {
        title: data.title,
        description: data.description,
        startTime: new Date(data.startTime),
        courseId: data.courseId,
        mentorId: course.instructorId,
        menteeId: userId,
        status: 'REQUESTED',
        link: '',
      },
    });
  }

  async updateStatus(userId: string, meetingId: string, status: string, link?: string) {
    const meeting = await this.prisma.meeting.update({
      where: { id: meetingId, mentorId: userId },
      data: { status: status as any, link },
      include: {
        mentee: { select: { id: true, name: true, email: true, image: true } },
      },
    });

    if (status === 'SCHEDULED' && meeting.mentee?.email) {
      await this.mailService.sendMeetingScheduledEmail(
        meeting.mentee.email,
        meeting.title,
        meeting.startTime,
        meeting.link,
      );
    }

    return meeting;
  }

  async remove(userId: string, role: string, id: string) {
    const meeting = await this.prisma.meeting.findUnique({ where: { id } });
    if (!meeting) throw new NotFoundException('Meeting not found');
    if (meeting.mentorId !== userId && role !== 'ADMIN') throw new ForbiddenException();
    return this.prisma.meeting.delete({ where: { id } });
  }
}

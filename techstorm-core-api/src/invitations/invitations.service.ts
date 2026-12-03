import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import * as crypto from 'crypto';
import { ConfigService } from '@nestjs/config';
import { resolveFrontendUrl } from '../auth/jwt-secret.util';

@Injectable()
export class InvitationsService {
  constructor(
    private prisma: PrismaService,
    private mailService: MailService,
    private configService: ConfigService,
  ) {}

  async inviteStudent(userId: string, role: string, courseId: string, email: string) {
    const normalizedEmail = (email || '').trim().toLowerCase();
    if (!normalizedEmail) {
      throw new BadRequestException('A valid student email is required.');
    }

    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: { title: true, instructorId: true },
    });

    if (!course) throw new NotFoundException('Course not found');
    if (role !== 'ADMIN' && course.instructorId !== userId) {
      throw new ForbiddenException('You can only invite students to courses you instruct.');
    }

    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    await this.prisma.courseInvitation.create({
      data: {
        email: normalizedEmail,
        token,
        courseId,
        expiresAt,
      },
    });

    const webUrl = resolveFrontendUrl(this.configService);
    const inviteLink = `${webUrl}/invite/accept?token=${token}`;

    return this.mailService.sendInvitationEmail(normalizedEmail, course.title, inviteLink);
  }

  async acceptInvitation(userId: string, userEmail: string, token: string) {
    if (!token) throw new BadRequestException('Missing invitation token.');

    const invitation = await this.prisma.courseInvitation.findUnique({
      where: { token },
      include: { course: true },
    });

    if (!invitation) throw new BadRequestException('Invalid invitation link.');
    if (invitation.expiresAt < new Date()) throw new BadRequestException('Invitation has expired.');

    if (invitation.email.trim().toLowerCase() !== (userEmail || '').trim().toLowerCase()) {
      throw new ForbiddenException(
        'This invitation was issued for a different email address. Please sign in with the invited account.',
      );
    }

    await this.prisma.$transaction([
      this.prisma.enrollment.upsert({
        where: {
          userId_courseId: {
            userId,
            courseId: invitation.courseId,
          },
        },
        update: { status: 'APPROVED' },
        create: {
          userId,
          courseId: invitation.courseId,
          status: 'APPROVED',
        },
      }),
      this.prisma.courseInvitation.delete({ where: { id: invitation.id } }),
    ]);

    return { success: true, courseId: invitation.courseId };
  }
}

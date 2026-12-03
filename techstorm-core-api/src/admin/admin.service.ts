import {
  Injectable,
  ForbiddenException,
  ConflictException,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { UserRole, UserStatus } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import * as crypto from 'crypto';
import { resolveFrontendUrl } from '../auth/jwt-secret.util';

const SAFE_ADMIN_USER_SELECT = {
  id: true,
  name: true,
  email: true,
  role: true,
  status: true,
  image: true,
  createdAt: true,
  updatedAt: true,
} as const;

@Injectable()
export class AdminService {
  private readonly logger = new Logger(AdminService.name);

  constructor(
    private prisma: PrismaService,
    private mailService: MailService,
    private jwtService: JwtService,
    private configService: ConfigService,
  ) {}

  async createUser(adminRole: string, data: any) {
    if (adminRole !== 'ADMIN') throw new ForbiddenException();

    const normalizedEmail = (data?.email || '').trim().toLowerCase();
    if (!normalizedEmail) throw new BadRequestException('Valid email is required');
    if (!Object.values(UserRole).includes(data?.role)) {
      throw new BadRequestException('Invalid role specified');
    }

    const existing = await this.prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (existing) throw new ConflictException('Email already exists');

    const dummyPassword = crypto.randomBytes(32).toString('hex');
    const hashedPassword = await bcrypt.hash(dummyPassword, 10);

    const user = await this.prisma.user.create({
      data: {
        name: data.name,
        email: normalizedEmail,
        password: hashedPassword,
        role: data.role,
        emailVerified: null,
      },
    });

    const payload = { sub: user.id, email: user.email, role: user.role, type: 'staff_invite' };
    const token = this.jwtService.sign(payload, { expiresIn: '48h' });

    const frontendUrl = resolveFrontendUrl(this.configService);
    const setupLink = `${frontendUrl}/auth/setup-account?token=${token}`;

    this.mailService
      .sendStaffInvitationEmail(user.email, user.role, setupLink)
      .catch((err) => this.logger.error(`Background Email Error (${user.email})`, err));

    return { message: `Invitation sent to ${user.email}` };
  }

  async getUsers(adminRole: string, roleFilter?: string) {
    if (adminRole !== 'ADMIN') throw new ForbiddenException();

    const validRole =
      roleFilter && Object.values(UserRole).includes(roleFilter as UserRole)
        ? (roleFilter as UserRole)
        : undefined;

    return this.prisma.user.findMany({
      where: validRole ? { role: validRole } : {},
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        status: true,
        createdAt: true,
        _count: {
          select: {
            coursesTeaching: true,
            enrollments: true,
          },
        },
      },
    });
  }

  async updateUser(role: string, id: string, data: any) {
    if (role !== 'ADMIN') throw new ForbiddenException();

    const updateData: Record<string, any> = {};
    if (data?.name !== undefined) updateData.name = data.name;
    if (data?.role !== undefined) {
      if (!Object.values(UserRole).includes(data.role)) {
        throw new BadRequestException('Invalid role');
      }
      updateData.role = data.role;
    }
    if (data?.status !== undefined) {
      if (!Object.values(UserStatus).includes(data.status)) {
        throw new BadRequestException('Invalid user status');
      }
      updateData.status = data.status;
    }

    return this.prisma.user.update({
      where: { id },
      data: updateData,
      select: SAFE_ADMIN_USER_SELECT,
    });
  }

  async deleteUser(role: string, id: string) {
    if (role !== 'ADMIN') throw new ForbiddenException();
    return this.prisma.user.delete({
      where: { id },
      select: SAFE_ADMIN_USER_SELECT,
    });
  }

  async getSettings() {
    return this.prisma.globalSetting.findUnique({ where: { id: 'system_settings' } });
  }

  async updateSettings(role: string, data: any) {
    if (role !== 'ADMIN') throw new ForbiddenException();
    const safeData: Record<string, any> = {};
    if (typeof data?.maintenanceMode === 'boolean') {
      safeData.maintenanceMode = data.maintenanceMode;
    }
    if (typeof data?.platformName === 'string') {
      safeData.platformName = data.platformName;
    }
    if (typeof data?.supportEmail === 'string') {
      safeData.supportEmail = data.supportEmail;
    }

    return this.prisma.globalSetting.upsert({
      where: { id: 'system_settings' },
      update: safeData,
      create: { id: 'system_settings', ...safeData },
    });
  }

  async createTeamMember(role: string, data: any) {
    if (role !== 'ADMIN') throw new ForbiddenException();
    return this.prisma.teamMember.create({
      data: {
        name: data.name,
        role: data.role,
        bio: data.bio ?? null,
        image: data.image,
        order: typeof data.order === 'number' ? data.order : 0,
        linkedinUrl: data.linkedinUrl ?? null,
        twitterUrl: data.twitterUrl ?? null,
        youtubeUrl: data.youtubeUrl ?? null,
      },
    });
  }

  async updateTeamMember(role: string, id: string, data: any) {
    if (role !== 'ADMIN') throw new ForbiddenException();
    const safeData: Record<string, any> = {};
    for (const key of [
      'name',
      'role',
      'bio',
      'image',
      'order',
      'linkedinUrl',
      'twitterUrl',
      'youtubeUrl',
    ]) {
      if (data?.[key] !== undefined) {
        safeData[key] = data[key];
      }
    }
    return this.prisma.teamMember.update({ where: { id }, data: safeData });
  }

  async deleteTeamMember(role: string, id: string) {
    if (role !== 'ADMIN') throw new ForbiddenException();
    return this.prisma.teamMember.delete({ where: { id } });
  }
}

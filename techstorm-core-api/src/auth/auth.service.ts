import {
  Injectable,
  UnauthorizedException,
  ConflictException,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { JwtService } from '@nestjs/jwt';
import { RegisterDto, LoginDto } from './dto/auth.dto';
import * as bcrypt from 'bcryptjs';
import { MailService } from '../mail/mail.service';
import { ConfigService } from '@nestjs/config';
import { resolveFrontendUrl } from './jwt-secret.util';

const SAFE_USER_SELECT = {
  id: true,
  email: true,
  name: true,
  role: true,
  status: true,
  image: true,
  title: true,
  bio: true,
  linkedinUrl: true,
  githubUrl: true,
  twitterUrl: true,
  createdAt: true,
  updatedAt: true,
} as const;

@Injectable()
export class AuthService {
  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
    private mailService: MailService,
    private configService: ConfigService,
  ) {}

  async register(dto: RegisterDto) {
    const normalizedEmail = dto.email.trim().toLowerCase();
    const existingUser = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (existingUser) {
      throw new ConflictException('Email already in use');
    }

    const hashedPassword = await bcrypt.hash(dto.password, 10);

    const user = await this.prisma.user.create({
      data: {
        email: normalizedEmail,
        password: hashedPassword,
        name: dto.name,
        emailVerified: null,
        role: 'MENTEE',
      },
    });

    const payload = { email: user.email, sub: user.id, type: 'email_verify' };
    const verificationToken = this.jwtService.sign(payload, { expiresIn: '1d' });

    const frontendUrl = resolveFrontendUrl(this.configService);
    const verificationLink = `${frontendUrl}/auth/verify?token=${verificationToken}`;

    await this.mailService.sendVerificationEmail(user.email, verificationLink);

    return {
      message: 'Registration successful. Please check your email to verify your account.',
      email: user.email,
    };
  }

  async verifyEmail(token: string) {
    try {
      const payload = this.jwtService.verify(token);
      const user = await this.prisma.user.findUnique({ where: { id: payload.sub } });

      if (!user) throw new UnauthorizedException('Invalid token');
      if (user.status === 'SUSPENDED') {
        throw new UnauthorizedException('Your account has been suspended.');
      }
      if (user.emailVerified) return { message: 'Email already verified' };

      const updatedUser = await this.prisma.user.update({
        where: { id: user.id },
        data: { emailVerified: new Date() },
      });

      await this.mailService.sendWelcomeEmail(updatedUser.email, updatedUser.name || 'Student');

      const authPayload = { sub: updatedUser.id, email: updatedUser.email, role: updatedUser.role };
      return {
        access_token: this.jwtService.sign(authPayload),
        user: {
          id: updatedUser.id,
          email: updatedUser.email,
          name: updatedUser.name,
          role: updatedUser.role,
          image: updatedUser.image,
        },
      };
    } catch (error) {
      if (error instanceof UnauthorizedException) throw error;
      throw new BadRequestException('Invalid or expired verification token');
    }
  }

  async verifyInviteToken(token: string) {
    if (!token) {
      throw new BadRequestException('Missing invitation token');
    }
    try {
      const payload = this.jwtService.verify(token);
      if (payload.type !== 'staff_invite' || !payload.sub) {
        throw new BadRequestException('Invalid invitation token');
      }
      const user = await this.prisma.user.findUnique({
        where: { id: payload.sub },
        select: { id: true, email: true, role: true, status: true },
      });
      if (!user || user.status === 'SUSPENDED') {
        throw new UnauthorizedException('Invalid invitation account');
      }
      return { valid: true, userId: user.id, role: user.role };
    } catch (error) {
      if (error instanceof UnauthorizedException || error instanceof BadRequestException) {
        throw error;
      }
      throw new BadRequestException('Invalid or expired invitation token');
    }
  }

  async setupAccount(token: string, password: string, name?: string, profileData?: any) {
    if (!password || password.length < 6) {
      throw new BadRequestException('Password must be at least 6 characters.');
    }
    try {
      const payload = this.jwtService.verify(token);
      if (payload.type !== 'staff_invite') throw new BadRequestException('Invalid invitation token');

      const user = await this.prisma.user.findUnique({ where: { id: payload.sub } });
      if (!user) throw new NotFoundException('User not found');
      if (user.status === 'SUSPENDED') {
        throw new UnauthorizedException('Your account has been suspended.');
      }

      const hashedPassword = await bcrypt.hash(password, 10);

      const updatedUser = await this.prisma.user.update({
        where: { id: user.id },
        data: {
          password: hashedPassword,
          emailVerified: new Date(),
          ...(name && { name }),
          ...(profileData?.image && { image: profileData.image }),
          ...(profileData?.title && { title: profileData.title }),
          ...(profileData?.bio && { bio: profileData.bio }),
          ...(profileData?.linkedinUrl && { linkedinUrl: profileData.linkedinUrl }),
          ...(profileData?.githubUrl && { githubUrl: profileData.githubUrl }),
          ...(profileData?.twitterUrl && { twitterUrl: profileData.twitterUrl }),
        },
      });

      const authPayload = { sub: updatedUser.id, email: updatedUser.email, role: updatedUser.role };
      return {
        access_token: this.jwtService.sign(authPayload),
        user: {
          id: updatedUser.id,
          email: updatedUser.email,
          name: updatedUser.name,
          role: updatedUser.role,
          image: updatedUser.image,
        },
      };
    } catch (error) {
      if (
        error instanceof UnauthorizedException ||
        error instanceof NotFoundException ||
        error instanceof BadRequestException
      ) {
        throw error;
      }
      throw new BadRequestException('Invalid or expired invitation token');
    }
  }

  async login(dto: LoginDto) {
    const normalizedEmail = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (!user || !user.password) {
      throw new UnauthorizedException('Invalid credentials');
    }

    if (user.status === 'SUSPENDED') {
      throw new UnauthorizedException('Your account has been suspended. Please contact support.');
    }

    if (!user.emailVerified) {
      throw new UnauthorizedException('Please verify your email before logging in.');
    }

    const isPasswordValid = await bcrypt.compare(dto.password, user.password);
    if (!isPasswordValid) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const payload = { sub: user.id, email: user.email, role: user.role };

    return {
      access_token: this.jwtService.sign(payload),
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        image: user.image,
      },
    };
  }

  async updateProfile(userId: string, data: any) {
    return this.prisma.user.update({
      where: { id: userId },
      data: {
        ...(data.name !== undefined && { name: data.name }),
        ...(data.image !== undefined && { image: data.image }),
      },
      select: SAFE_USER_SELECT,
    });
  }

  async updatePassword(userId: string, data: any) {
    if (!data?.current || !data?.new || typeof data.new !== 'string' || data.new.length < 6) {
      throw new BadRequestException('New password must be at least 6 characters.');
    }
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || !user.password) throw new UnauthorizedException('User not found');

    const match = await bcrypt.compare(data.current, user.password);
    if (!match) throw new UnauthorizedException('Incorrect current password');

    const hashedPassword = await bcrypt.hash(data.new, 10);
    await this.prisma.user.update({
      where: { id: userId },
      data: { password: hashedPassword },
    });

    return { success: true, message: 'Password updated successfully.' };
  }

  async forgotPassword(email: string) {
    const normalizedEmail = (email || '').trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (!user || user.status === 'SUSPENDED') {
      return {
        message: 'If an account with that email exists, we have sent a password reset link.',
      };
    }

    const payload = { sub: user.id, email: user.email, type: 'password_reset' };
    const token = this.jwtService.sign(payload, { expiresIn: '1h' });

    const frontendUrl = resolveFrontendUrl(this.configService);
    const resetLink = `${frontendUrl}/reset-password?token=${token}`;

    await this.mailService.sendPasswordResetEmail(user.email, resetLink);

    return {
      message: 'If an account with that email exists, we have sent a password reset link.',
    };
  }

  async resetPassword(token: string, newPassword: string) {
    if (!newPassword || newPassword.length < 6) {
      throw new BadRequestException('New password must be at least 6 characters.');
    }
    try {
      const payload = this.jwtService.verify(token);
      if (payload.type !== 'password_reset') throw new BadRequestException('Invalid token type');

      const user = await this.prisma.user.findUnique({ where: { id: payload.sub } });
      if (!user) throw new NotFoundException('User not found');

      const hashedPassword = await bcrypt.hash(newPassword, 10);

      await this.prisma.user.update({
        where: { id: user.id },
        data: { password: hashedPassword },
      });

      return { message: 'Password has been reset successfully.' };
    } catch (error) {
      if (error instanceof NotFoundException || error instanceof BadRequestException) {
        throw error;
      }
      throw new BadRequestException('Invalid or expired password reset token');
    }
  }
}

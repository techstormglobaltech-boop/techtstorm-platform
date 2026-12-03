import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class UsersService {
  constructor(private prisma: PrismaService) {}

  async getProfile(userId: string) {
    return this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        image: true,
        role: true,
        title: true,
        bio: true,
        linkedinUrl: true,
        githubUrl: true,
        twitterUrl: true,
        createdAt: true,
      },
    });
  }

  async updateProfile(userId: string, data: any) {
    return this.prisma.user.update({
      where: { id: userId },
      data: {
        ...(data.name !== undefined && { name: data.name }),
        ...(data.image !== undefined && { image: data.image }),
        ...(data.title !== undefined && { title: data.title }),
        ...(data.bio !== undefined && { bio: data.bio }),
        ...(data.linkedinUrl !== undefined && { linkedinUrl: data.linkedinUrl }),
        ...(data.githubUrl !== undefined && { githubUrl: data.githubUrl }),
        ...(data.twitterUrl !== undefined && { twitterUrl: data.twitterUrl }),
      },
      select: {
        id: true,
        name: true,
        email: true,
        image: true,
        role: true,
        title: true,
        bio: true,
        linkedinUrl: true,
        githubUrl: true,
        twitterUrl: true,
        createdAt: true,
      },
    });
  }

  async getMentors() {
    return this.prisma.user.findMany({
      where: { role: 'MENTOR' },
      select: {
        id: true,
        name: true,
        image: true,
        title: true,
        bio: true,
        linkedinUrl: true,
        githubUrl: true,
        twitterUrl: true,
      },
      orderBy: { createdAt: 'asc' },
    });
  }
}

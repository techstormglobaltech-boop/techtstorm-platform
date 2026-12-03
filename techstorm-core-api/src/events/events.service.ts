import { Injectable, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class EventsService {
  constructor(private prisma: PrismaService) {}

  async findAll() {
    return this.prisma.event.findMany({ orderBy: { date: 'asc' } });
  }

  async findUpcoming() {
    return this.prisma.event.findMany({
      where: { date: { gte: new Date() } },
      orderBy: { date: 'asc' },
    });
  }

  async create(data: any, role: string) {
    if (role !== 'ADMIN') throw new ForbiddenException();
    return this.prisma.event.create({
      data: {
        title: data.title,
        description: data.description,
        date: new Date(data.date),
        location: data.location,
        image: data.image ?? null,
        isVirtual: Boolean(data.isVirtual),
      },
    });
  }

  async update(id: string, data: any, role: string) {
    if (role !== 'ADMIN') throw new ForbiddenException();
    const safeData: Record<string, any> = {};
    if (data.title !== undefined) safeData.title = data.title;
    if (data.description !== undefined) safeData.description = data.description;
    if (data.date !== undefined) safeData.date = new Date(data.date);
    if (data.location !== undefined) safeData.location = data.location;
    if (data.image !== undefined) safeData.image = data.image;
    if (data.isVirtual !== undefined) safeData.isVirtual = Boolean(data.isVirtual);

    return this.prisma.event.update({
      where: { id },
      data: safeData,
    });
  }

  async remove(id: string, role: string) {
    if (role !== 'ADMIN') throw new ForbiddenException();
    return this.prisma.event.delete({ where: { id } });
  }
}

import { Controller, Get, Post, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { UserRole } from '@prisma/client';
import { NewslettersService } from './newsletters.service';
import { Roles } from '../auth/decorators/roles.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';

@Controller('newsletters')
export class NewslettersController {
  constructor(private readonly newslettersService: NewslettersService) {}

  @Get()
  getAll() {
    return this.newslettersService.getAll();
  }

  @Get('latest')
  getLatest() {
    return this.newslettersService.getLatest();
  }

  @Post('trigger')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles(UserRole.ADMIN)
  triggerGeneration() {
    return this.newslettersService.generateNewsletterNow();
  }
}

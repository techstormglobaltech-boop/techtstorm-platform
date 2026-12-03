import { Controller, Get, Param, Patch, Body, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { UserRole } from '@prisma/client';
import { LegalService } from './legal.service';
import { Roles } from '../auth/decorators/roles.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';

@Controller('legal')
export class LegalController {
  constructor(private readonly legalService: LegalService) {}

  @Get(':type')
  getDocument(@Param('type') type: string) {
    return this.legalService.getDocument(type);
  }

  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles(UserRole.ADMIN)
  @Patch(':type')
  updateDocument(@Param('type') type: string, @Body() data: { title: string; content: string }) {
    return this.legalService.updateDocument(type, data);
  }
}

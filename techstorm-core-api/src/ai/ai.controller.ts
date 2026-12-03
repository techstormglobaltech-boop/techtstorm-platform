import { Controller, Post, Body, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { UserRole } from '@prisma/client';
import { AiService } from './ai.service';
import { Roles } from '../auth/decorators/roles.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';

@Controller('ai')
@UseGuards(AuthGuard('jwt'), RolesGuard)
export class AiController {
  constructor(private readonly aiService: AiService) {}

  @Post('code-review')
  async reviewCode(@Body() body: { code: string; assignmentDescription: string }) {
    return this.aiService.reviewCode(body.code, body.assignmentDescription);
  }

  @Post('generate-lab')
  @Roles(UserRole.MENTOR, UserRole.ADMIN)
  async generateJupyterLab(
    @Body() body: { title: string; description?: string; difficulty?: string },
  ) {
    return this.aiService.generateJupyterLab(body.title, body.description, body.difficulty);
  }
}

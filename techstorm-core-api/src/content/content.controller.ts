import { Controller, Post, Patch, Delete, Body, Param, UseGuards, Request } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { UserRole } from '@prisma/client';
import { ContentService } from './content.service';
import { Roles } from '../auth/decorators/roles.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';

@Controller('content')
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Roles(UserRole.MENTOR, UserRole.ADMIN)
export class ContentController {
  constructor(private readonly contentService: ContentService) {}

  // MODULES
  @Post('modules')
  createModule(@Request() req, @Body() body: { courseId: string; title: string }) {
    return this.contentService.createModule(
      req.user.userId,
      req.user.role,
      body.courseId,
      body.title,
    );
  }

  @Delete('modules/:id')
  deleteModule(@Request() req, @Param('id') id: string) {
    return this.contentService.deleteModule(req.user.userId, req.user.role, id);
  }

  @Patch('modules/reorder')
  reorderModules(@Request() req, @Body() body: { courseId: string; orderedModuleIds: string[] }) {
    return this.contentService.reorderModules(
      req.user.userId,
      req.user.role,
      body.courseId,
      body.orderedModuleIds,
    );
  }

  // LESSONS
  @Post('lessons')
  createLesson(
    @Request() req,
    @Body() body: { moduleId: string; title: string; courseId: string; type?: any; textContent?: string },
  ) {
    return this.contentService.createLesson(
      req.user.userId,
      req.user.role,
      body.moduleId,
      body.title,
      body.type,
      body.textContent,
    );
  }

  @Patch('lessons/:id')
  updateLesson(@Request() req, @Param('id') id: string, @Body() body: any) {
    return this.contentService.updateLesson(req.user.userId, req.user.role, id, body);
  }

  @Post('lessons/:id/attachments')
  addAttachment(@Request() req, @Param('id') id: string, @Body() body: any) {
    return this.contentService.addAttachment(req.user.userId, req.user.role, id, body);
  }

  @Delete('attachments/:id')
  deleteAttachment(@Request() req, @Param('id') id: string) {
    return this.contentService.deleteAttachment(req.user.userId, req.user.role, id);
  }

  @Delete('lessons/:id')
  deleteLesson(@Request() req, @Param('id') id: string) {
    return this.contentService.deleteLesson(req.user.userId, req.user.role, id);
  }

  // QUIZZES
  @Post('quizzes')
  saveQuiz(@Request() req, @Body() body: { lessonId: string; data: any; courseId: string }) {
    return this.contentService.saveQuiz(req.user.userId, req.user.role, body.lessonId, body.data);
  }

  @Post('quizzes/generate-ai')
  generateAiQuiz(
    @Request() req,
    @Body() body: { lessonId: string; lessonTitle: string; courseId: string },
  ) {
    return this.contentService.generateAiQuiz(req.user.userId, req.user.role, body.lessonId);
  }

  // QUESTIONS
  @Post('questions')
  addQuestion(@Request() req, @Body() body: { quizId: string; data: any; courseId: string }) {
    return this.contentService.addQuestion(req.user.userId, req.user.role, body.quizId, body.data);
  }

  @Delete('questions/:id')
  deleteQuestion(@Request() req, @Param('id') id: string) {
    return this.contentService.deleteQuestion(req.user.userId, req.user.role, id);
  }

  // ASSIGNMENTS
  @Post('assignments')
  saveAssignment(@Request() req, @Body() body: { lessonId: string; data: any; courseId: string }) {
    return this.contentService.saveAssignment(
      req.user.userId,
      req.user.role,
      body.lessonId,
      body.data,
    );
  }
}

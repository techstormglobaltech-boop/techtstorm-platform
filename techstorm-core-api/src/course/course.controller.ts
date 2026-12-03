import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  UseGuards,
  Request,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { UserRole } from '@prisma/client';
import { CourseService } from './course.service';
import { Roles } from '../auth/decorators/roles.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';

@Controller('courses')
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Roles(UserRole.MENTOR, UserRole.ADMIN)
export class CourseController {
  constructor(private readonly courseService: CourseService) {}

  @Get()
  findAll(@Request() req) {
    return this.courseService.findAll(req.user.userId, req.user.role);
  }

  @Get(':id/edit')
  findOneForEdit(@Param('id') id: string, @Request() req) {
    return this.courseService.findOneForEdit(id, req.user.userId, req.user.role);
  }

  @Post()
  create(@Request() req, @Body('title') title: string) {
    return this.courseService.create(req.user.userId, title);
  }

  @Post('generate-ai')
  generateWithAi(@Request() req, @Body() body: { topic: string; level: string }) {
    return this.courseService.generateWithAi(req.user.userId, body.topic, body.level);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Request() req, @Body() data: any) {
    return this.courseService.update(id, req.user.userId, data, req.user.role);
  }

  @Post(':id/toggle-status')
  toggleStatus(@Param('id') id: string, @Request() req) {
    return this.courseService.toggleStatus(id, req.user.userId, req.user.role);
  }

  @Delete(':id')
  remove(@Param('id') id: string, @Request() req) {
    return this.courseService.remove(id, req.user.userId, req.user.role);
  }

  @Get(':id/submissions')
  getSubmissions(@Param('id') courseId: string, @Request() req) {
    return this.courseService.getSubmissions(courseId, req.user.userId, req.user.role);
  }

  @Post('submissions/:id/grade')
  gradeSubmission(
    @Param('id') submissionId: string,
    @Request() req,
    @Body() data: { grade: string; feedback: string },
  ) {
    return this.courseService.gradeSubmission(submissionId, req.user.userId, req.user.role, data);
  }

  @Get('mentor/students')
  getStudentsForMentor(@Request() req) {
    return this.courseService.getStudentsForMentor(req.user.userId);
  }

  @Get('mentor/enrollments/pending')
  getPendingEnrollments(@Request() req) {
    return this.courseService.getPendingEnrollmentsForMentor(req.user.userId);
  }

  @Patch('mentor/enrollments/:id/status')
  updateEnrollmentStatus(
    @Request() req,
    @Param('id') enrollmentId: string,
    @Body('status') status: 'APPROVED' | 'REJECTED',
  ) {
    return this.courseService.updateEnrollmentStatus(
      req.user.userId,
      req.user.role,
      enrollmentId,
      status,
    );
  }
}

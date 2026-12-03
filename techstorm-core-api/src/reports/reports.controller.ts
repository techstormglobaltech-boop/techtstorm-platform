import { Controller, Get, UseGuards, Request } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { UserRole } from '@prisma/client';
import { ReportsService } from './reports.service';
import { Roles } from '../auth/decorators/roles.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';

@Controller('reports')
@UseGuards(AuthGuard('jwt'), RolesGuard)
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('platform')
  @Roles(UserRole.ADMIN)
  getPlatformReports(@Request() req) {
    return this.reportsService.getPlatformReports(req.user.role);
  }

  @Get('admin-dashboard')
  @Roles(UserRole.ADMIN)
  getAdminStats(@Request() req) {
    return this.reportsService.getAdminDashboardStats(req.user.role);
  }

  @Get('mentor-dashboard')
  @Roles(UserRole.MENTOR, UserRole.ADMIN)
  getMentorStats(@Request() req) {
    return this.reportsService.getMentorStats(req.user.userId);
  }
}

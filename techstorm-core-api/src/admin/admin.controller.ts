import {
  Controller,
  Get,
  Patch,
  Post,
  Delete,
  Body,
  Param,
  UseGuards,
  Request,
  Query,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { UserRole } from '@prisma/client';
import { AdminService } from './admin.service';
import { Roles } from '../auth/decorators/roles.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';

@Controller('admin')
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Roles(UserRole.ADMIN)
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get('users')
  getUsers(@Request() req, @Query('role') role?: string) {
    return this.adminService.getUsers(req.user.role, role);
  }

  @Post('users')
  createUser(@Request() req, @Body() data: any) {
    return this.adminService.createUser(req.user.role, data);
  }

  @Patch('users/:id')
  updateUser(@Request() req, @Param('id') id: string, @Body() data: any) {
    return this.adminService.updateUser(req.user.role, id, data);
  }

  @Delete('users/:id')
  deleteUser(@Request() req, @Param('id') id: string) {
    return this.adminService.deleteUser(req.user.role, id);
  }

  @Get('settings')
  getSettings() {
    return this.adminService.getSettings();
  }

  @Post('settings')
  updateSettings(@Request() req, @Body() data: any) {
    return this.adminService.updateSettings(req.user.role, data);
  }

  @Post('team')
  createTeamMember(@Request() req, @Body() data: any) {
    return this.adminService.createTeamMember(req.user.role, data);
  }

  @Patch('team/:id')
  updateTeamMember(@Request() req, @Param('id') id: string, @Body() data: any) {
    return this.adminService.updateTeamMember(req.user.role, id, data);
  }

  @Delete('team/:id')
  deleteTeamMember(@Request() req, @Param('id') id: string) {
    return this.adminService.deleteTeamMember(req.user.role, id);
  }
}

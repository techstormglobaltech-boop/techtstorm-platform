import { Controller, Post, Body, UseGuards, Request } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { UserRole } from '@prisma/client';
import { InvitationsService } from './invitations.service';
import { Roles } from '../auth/decorators/roles.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';

@Controller('invitations')
@UseGuards(AuthGuard('jwt'), RolesGuard)
export class InvitationsController {
  constructor(private readonly invitationsService: InvitationsService) {}

  @Post('invite')
  @Roles(UserRole.MENTOR, UserRole.ADMIN)
  invite(@Request() req, @Body() body: { courseId: string; email: string }) {
    return this.invitationsService.inviteStudent(
      req.user.userId,
      req.user.role,
      body.courseId,
      body.email,
    );
  }

  @Post('accept')
  accept(@Request() req, @Body('token') token: string) {
    return this.invitationsService.acceptInvitation(req.user.userId, req.user.email, token);
  }
}

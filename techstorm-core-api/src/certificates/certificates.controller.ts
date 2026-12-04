import { Controller, Get, Post, Param, UseGuards, Request } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { CertificatesService } from './certificates.service';

@Controller('certificates')
export class CertificatesController {
  constructor(private readonly certificatesService: CertificatesService) {}

  @Get('public-keys')
  getPublicJwks() {
    return this.certificatesService.getPublicJwks();
  }

  @Get('verify/:certificateNumber')
  verifyCertificate(@Param('certificateNumber') certificateNumber: string) {
    return this.certificatesService.verifyByNumber(certificateNumber);
  }

  @UseGuards(AuthGuard('jwt'))
  @Get('my')
  getMyCertificates(@Request() req) {
    return this.certificatesService.getMyCertificates(req.user.userId);
  }

  @UseGuards(AuthGuard('jwt'))
  @Post('courses/:courseId/issue')
  issueCertificate(@Request() req, @Param('courseId') courseId: string) {
    return this.certificatesService.issueForCourse(req.user.userId, req.user.role, courseId);
  }
}

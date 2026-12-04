import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import * as crypto from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { PqcCryptoService } from './pqc-crypto.service';

@Injectable()
export class CertificatesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pqcCrypto: PqcCryptoService,
  ) {}

  getPublicJwks() {
    return this.pqcCrypto.getPublicJwks();
  }

  async getMyCertificates(userId: string) {
    return this.prisma.courseCertificate.findMany({
      where: { userId },
      include: {
        course: { select: { id: true, title: true, image: true, category: true } },
      },
      orderBy: { issuedAt: 'desc' },
    });
  }

  async issueForCourse(userId: string, role: string, courseId: string) {
    const existing = await this.prisma.courseCertificate.findUnique({
      where: { userId_courseId: { userId, courseId } },
      include: {
        course: { select: { id: true, title: true, instructor: { select: { name: true } } } },
        user: { select: { id: true, name: true, email: true } },
      },
    });
    if (existing) {
      return existing;
    }

    const [course, user] = await Promise.all([
      this.prisma.course.findUnique({
        where: { id: courseId },
        include: {
          instructor: { select: { name: true } },
          modules: {
            include: {
              lessons: { select: { id: true } },
            },
          },
        },
      }),
      this.prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, name: true, email: true },
      }),
    ]);

    if (!course) throw new NotFoundException('Course not found.');
    if (!user) throw new NotFoundException('User not found.');

    const isPrivileged = role === 'ADMIN' || course.instructorId === userId;

    if (!isPrivileged) {
      const enrollment = await this.prisma.enrollment.findUnique({
        where: { userId_courseId: { userId, courseId } },
      });
      if (!enrollment || enrollment.status !== 'APPROVED') {
        throw new ForbiddenException('You must be actively enrolled to claim a certificate.');
      }

      const lessonIds = course.modules.flatMap((m) => m.lessons.map((l) => l.id));
      if (lessonIds.length === 0) {
        throw new BadRequestException('This course has no published lessons yet.');
      }

      const completedCount = await this.prisma.lessonProgress.count({
        where: {
          userId,
          isCompleted: true,
          lessonId: { in: lessonIds },
        },
      });

      if (completedCount < lessonIds.length) {
        throw new ForbiddenException(
          `Complete all lessons (${completedCount}/${lessonIds.length}) before claiming your certificate.`,
        );
      }
    }

    const issuedAt = new Date();
    const year = issuedAt.getUTCFullYear();
    const randomSuffix = crypto.randomBytes(4).toString('hex').toUpperCase();
    const certificateNumber = `TSG-${year}-${randomSuffix}`;

    const canonicalPayload = {
      version: '1.0',
      issuer: 'TechStorm Global',
      certificateNumber,
      courseId: course.id,
      courseTitle: course.title,
      instructorName: course.instructor?.name || 'TechStorm Global Faculty',
      recipientId: user.id,
      recipientName: user.name || user.email,
      issuedAt: issuedAt.toISOString(),
    };

    const payloadJson = JSON.stringify(canonicalPayload);
    const sig = this.pqcCrypto.signPayload(payloadJson);

    return this.prisma.courseCertificate.create({
      data: {
        certificateNumber,
        userId,
        courseId,
        issuedAt,
        algorithm: sig.algorithm,
        keyId: sig.keyId,
        payloadJson,
        mlDsaSignature: sig.mlDsaSignature,
        ed25519Signature: sig.ed25519Signature,
      },
      include: {
        course: { select: { id: true, title: true, instructor: { select: { name: true } } } },
        user: { select: { id: true, name: true, email: true } },
      },
    });
  }

  async verifyByNumber(certificateNumber: string) {
    const cert = await this.prisma.courseCertificate.findUnique({
      where: { certificateNumber: certificateNumber.trim().toUpperCase() },
    });

    if (!cert) {
      throw new NotFoundException('Certificate not found.');
    }

    const verification = this.pqcCrypto.verifyPayload(
      cert.payloadJson,
      cert.mlDsaSignature,
      cert.ed25519Signature,
    );

    let payload: any = null;
    try {
      payload = JSON.parse(cert.payloadJson);
    } catch {
      payload = null;
    }

    return {
      valid: verification.valid,
      certificate: payload,
      cryptography: {
        algorithm: cert.algorithm,
        standard: 'NIST FIPS 204 (ML-DSA-65) + RFC 8032 (Ed25519) Hybrid',
        keyId: cert.keyId,
        mlDsa65Valid: verification.mlDsa65Valid,
        ed25519Valid: verification.ed25519Valid,
        mlDsaSignaturePreview: `${cert.mlDsaSignature.slice(0, 32)}...${cert.mlDsaSignature.slice(-16)}`,
        ed25519SignaturePreview: `${cert.ed25519Signature.slice(0, 24)}...`,
        mlDsaSignatureBytes: Buffer.from(cert.mlDsaSignature, 'base64url').length,
        ed25519SignatureBytes: Buffer.from(cert.ed25519Signature, 'base64url').length,
      },
    };
  }
}

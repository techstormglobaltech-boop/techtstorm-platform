import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Resend } from 'resend';

function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeHref(url: string): string {
  const trimmed = String(url ?? '').trim();
  if (/^https?:\/\//i.test(trimmed)) {
    return escapeHtml(trimmed);
  }
  return '#';
}

@Injectable()
export class MailService {
  private resend: Resend;
  private readonly logger = new Logger(MailService.name);
  private readonly fromEmail: string;

  constructor(private configService: ConfigService) {
    const apiKey = this.configService.get<string>('RESEND_API_KEY');
    this.fromEmail =
      this.configService.get<string>('MAIL_FROM_EMAIL') || 'TechStorm <info@techstormglobal.com>';

    if (apiKey) {
      this.resend = new Resend(apiKey);
      this.logger.log(`MailService initialized (From: ${this.fromEmail})`);
    } else {
      this.logger.warn('RESEND_API_KEY is missing. Emails will be simulated.');
    }
  }

  private async send(to: string, subject: string, html: string) {
    if (!this.resend) {
      this.logger.log(`Simulation: Sending "${subject}" to ${to}`);
      return { success: true };
    }

    try {
      this.logger.log(`Sending email to ${to}`);
      const data = await this.resend.emails.send({
        from: this.fromEmail,
        to,
        subject,
        html,
      });
      this.logger.log(`Email sent successfully. ID: ${data.data?.id}`);
      return { success: true };
    } catch (error) {
      this.logger.error(`Failed to send email to ${to}`, error);
      return { error: 'Failed to send email' };
    }
  }

  async sendInvitationEmail(email: string, courseTitle: string, inviteLink: string) {
    const safeTitle = escapeHtml(courseTitle);
    const safeLink = sanitizeHref(inviteLink);
    const subject = `Invitation to join ${courseTitle}`;
    const html = `
      <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 12px;">
        <h2 style="color: #008080;">Welcome to TechStorm Global</h2>
        <p>You have been invited to enroll in the course: <strong>${safeTitle}</strong>.</p>
        <p>Click the button below to accept your invitation and start learning:</p>
        <a href="${safeLink}" style="display: inline-block; background-color: #008080; color: white; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: bold; margin-top: 20px;">Accept Invitation</a>
        <p style="margin-top: 30px; font-size: 12px; color: #64748b;">If you didn't expect this invitation, you can safely ignore this email.</p>
      </div>
    `;
    return this.send(email, subject, html);
  }

  async sendWelcomeEmail(email: string, name: string) {
    const safeName = escapeHtml(name);
    const subject = 'Welcome to TechStorm Global!';
    const html = `
      <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <h2 style="color: #008080;">Hi ${safeName},</h2>
        <p>We're thrilled to have you on board! TechStorm Global is your gateway to mastering AI and technology.</p>
        <p>Explore our courses or connect with a mentor to get started.</p>
      </div>
    `;
    return this.send(email, subject, html);
  }

  async sendVerificationEmail(email: string, verificationLink: string) {
    const safeLink = sanitizeHref(verificationLink);
    const subject = 'Verify your TechStorm Global account';
    const html = `
      <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 12px;">
        <h2 style="color: #008080;">Verify your email</h2>
        <p>Thanks for signing up for TechStorm Global! Please verify your email address to get started.</p>
        <a href="${safeLink}" style="display: inline-block; background-color: #008080; color: white; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: bold; margin-top: 20px;">Verify Email</a>
        <p style="margin-top: 30px; font-size: 12px; color: #64748b;">If you didn't create an account, you can safely ignore this email.</p>
      </div>
    `;
    return this.send(email, subject, html);
  }

  async sendStaffInvitationEmail(email: string, role: string, setupLink: string) {
    const safeRole = escapeHtml(role);
    const safeLink = sanitizeHref(setupLink);
    const subject = `Invitation to join TechStorm Global as ${role}`;
    const html = `
      <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 12px;">
        <h2 style="color: #008080;">Join the Team</h2>
        <p>You have been invited to join TechStorm Global as a <strong>${safeRole}</strong>.</p>
        <p>Please click the button below to set up your account and password:</p>
        <a href="${safeLink}" style="display: inline-block; background-color: #008080; color: white; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: bold; margin-top: 20px;">Accept Invitation</a>
        <p style="margin-top: 30px; font-size: 12px; color: #64748b;">This link will expire in 48 hours.</p>
      </div>
    `;
    return this.send(email, subject, html);
  }

  async sendMeetingScheduledEmail(email: string, meetingTitle: string, date: Date, link?: string) {
    const safeTitle = escapeHtml(meetingTitle);
    const safeDate = escapeHtml(new Date(date).toLocaleString());
    const safeLink = link ? sanitizeHref(link) : '';
    const subject = `Meeting Scheduled: ${meetingTitle}`;
    const html = `
      <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <h2 style="color: #008080;">Meeting Confirmed</h2>
        <p>Your meeting <strong>${safeTitle}</strong> has been scheduled.</p>
        <p><strong>Time:</strong> ${safeDate}</p>
        ${safeLink && safeLink !== '#' ? `<p><strong>Link:</strong> <a href="${safeLink}">${safeLink}</a></p>` : ''}
      </div>
    `;
    return this.send(email, subject, html);
  }

  async sendPasswordResetEmail(email: string, resetLink: string) {
    const safeLink = sanitizeHref(resetLink);
    const subject = 'Reset your TechStorm Global password';
    const html = `
      <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 12px;">
        <h2 style="color: #008080;">Reset Password Request</h2>
        <p>We received a request to reset your password for your TechStorm Global account.</p>
        <p>Click the button below to reset your password:</p>
        <a href="${safeLink}" style="display: inline-block; background-color: #008080; color: white; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: bold; margin-top: 20px;">Reset Password</a>
        <p style="margin-top: 30px; font-size: 12px; color: #64748b;">If you didn't request a password reset, you can safely ignore this email. The link will expire in 1 hour.</p>
      </div>
    `;
    return this.send(email, subject, html);
  }

  async sendEnrollmentApprovedEmail(email: string, courseTitle: string, courseLink: string) {
    const safeTitle = escapeHtml(courseTitle);
    const safeLink = sanitizeHref(courseLink);
    const subject = `Enrollment Approved: ${courseTitle}`;
    const html = `
      <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 12px;">
        <h2 style="color: #008080;">Enrollment Approved!</h2>
        <p>Your enrollment in <strong>${safeTitle}</strong> has been approved by your instructor.</p>
        <p>You now have full access to all lessons, quizzes, assignments, and curriculum materials.</p>
        <a href="${safeLink}" style="display: inline-block; background-color: #008080; color: white; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: bold; margin-top: 20px;">Go to Course</a>
        <p style="margin-top: 30px; font-size: 12px; color: #64748b;">Happy learning from the TechStorm Global Team!</p>
      </div>
    `;
    return this.send(email, subject, html);
  }

  async sendEnrollmentRequestEmail(
    mentorEmail: string,
    mentorName: string,
    studentName: string,
    courseTitle: string,
    paymentRef?: string,
  ) {
    const safeMentor = escapeHtml(mentorName);
    const safeStudent = escapeHtml(studentName);
    const safeTitle = escapeHtml(courseTitle);
    const safeRef = paymentRef ? escapeHtml(paymentRef) : '';
    const subject = `New Enrollment Request: ${courseTitle}`;
    const html = `
      <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 12px;">
        <h2 style="color: #008080;">New Enrollment Request</h2>
        <p>Hi ${safeMentor},</p>
        <p><strong>${safeStudent}</strong> has requested to enroll in your course <strong>${safeTitle}</strong>.</p>
        ${safeRef ? `<p><strong>Payment Reference / Transaction ID:</strong> ${safeRef}</p>` : ''}
        <p>Please review and approve their access from your Instructor Dashboard under Students.</p>
      </div>
    `;
    return this.send(mentorEmail, subject, html);
  }

  async sendEnrollmentRejectedEmail(email: string, courseTitle: string, coursePageLink: string) {
    const safeTitle = escapeHtml(courseTitle);
    const safeLink = sanitizeHref(coursePageLink);
    const subject = `Update on your Enrollment Request: ${courseTitle}`;
    const html = `
      <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 12px;">
        <h2 style="color: #0f172a;">Enrollment Request Declined</h2>
        <p>Your recent request to enroll in <strong>${safeTitle}</strong> could not be verified by the instructor.</p>
        <p>If you made a payment, please double-check your Mobile Money / Transaction Reference ID and submit a new request on the course page:</p>
        <a href="${safeLink}" style="display: inline-block; background-color: #008080; color: white; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: bold; margin-top: 20px;">Review & Re-apply</a>
        <p style="margin-top: 30px; font-size: 12px; color: #64748b;">Need help? Reply to this email or contact TechStorm Global Support.</p>
      </div>
    `;
    return this.send(email, subject, html);
  }
}

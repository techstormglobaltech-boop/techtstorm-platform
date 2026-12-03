import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AiService } from '../ai/ai.service';

@Injectable()
export class BlogService {
  constructor(
    private prisma: PrismaService,
    private aiService: AiService,
  ) {}

  async getPublishedPosts() {
    return this.prisma.blogPost.findMany({
      where: { isPublished: true },
      orderBy: { publishedAt: 'desc' },
      include: { author: { select: { name: true, image: true, title: true } } },
    });
  }

  async getPostBySlug(slug: string) {
    const post = await this.prisma.blogPost.findFirst({
      where: { slug, isPublished: true },
      include: {
        author: {
          select: {
            name: true,
            image: true,
            title: true,
            bio: true,
            twitterUrl: true,
            linkedinUrl: true,
          },
        },
      },
    });
    if (!post) throw new NotFoundException('Blog post not found');
    return post;
  }

  async getAllPosts() {
    return this.prisma.blogPost.findMany({
      orderBy: { createdAt: 'desc' },
      include: { author: { select: { name: true } } },
    });
  }

  async createPost(data: any, authorId: string) {
    if (!data?.title || typeof data.title !== 'string') {
      throw new BadRequestException('Title is required');
    }

    let slug = data.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)+/g, '');
    if (!slug) slug = `post-${Date.now()}`;

    const existing = await this.prisma.blogPost.findUnique({ where: { slug } });
    if (existing) {
      slug = `${slug}-${Date.now()}`;
    }

    const isPublished = Boolean(data.isPublished);
    return this.prisma.blogPost.create({
      data: {
        title: data.title,
        excerpt: data.excerpt ?? null,
        content: data.content ?? '',
        coverImage: data.coverImage ?? null,
        tags: Array.isArray(data.tags) ? data.tags.filter((t: any) => typeof t === 'string') : [],
        readTime: typeof data.readTime === 'number' ? data.readTime : 5,
        isPublished,
        slug,
        authorId,
        publishedAt: isPublished ? new Date() : null,
      },
    });
  }

  async updatePost(id: string, data: any) {
    const post = await this.prisma.blogPost.findUnique({ where: { id } });
    if (!post) throw new NotFoundException('Post not found');

    const updateData: any = {};
    if (data.title !== undefined) updateData.title = data.title;
    if (data.excerpt !== undefined) updateData.excerpt = data.excerpt;
    if (data.content !== undefined) updateData.content = data.content;
    if (data.coverImage !== undefined) updateData.coverImage = data.coverImage;
    if (Array.isArray(data.tags)) {
      updateData.tags = data.tags.filter((t: any) => typeof t === 'string');
    }
    if (typeof data.readTime === 'number') updateData.readTime = data.readTime;
    if (typeof data.isPublished === 'boolean') {
      updateData.isPublished = data.isPublished;
      if (data.isPublished && !post.isPublished) {
        updateData.publishedAt = new Date();
      } else if (!data.isPublished) {
        updateData.publishedAt = null;
      }
    }

    return this.prisma.blogPost.update({
      where: { id },
      data: updateData,
    });
  }

  async deletePost(id: string) {
    return this.prisma.blogPost.delete({ where: { id } });
  }

  async draftWithAi(outline: string) {
    return this.aiService.enhanceBlog(outline);
  }
}

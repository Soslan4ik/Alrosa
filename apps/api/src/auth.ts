import {
  CanActivate,
  Controller,
  ExecutionContext,
  ForbiddenException,
  Get,
  Injectable,
  Post,
  Body,
  Req,
  Res,
  SetMetadata,
  UnauthorizedException,
  BadRequestException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { randomBytes, scryptSync, timingSafeEqual, createHmac } from 'node:crypto';
import type { Request, Response } from 'express';
import { Database, audit } from './db';
import { LoginSchema, parse } from './inputs';
export type Role = 'ADMIN' | 'ECONOMIST' | 'APPROVER';
export interface Actor {
  id: string;
  email: string;
  name: string;
  role: Role;
}
export interface AuthRequest extends Request {
  actor: Actor;
}
export const Public = () => SetMetadata('public', true);
export const Roles = (...roles: Role[]) => SetMetadata('roles', roles);
export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`;
}
export function checkPassword(password: string, hash: string): boolean {
  const [salt, encoded] = hash.split(':');
  if (!salt || !encoded) return false;
  const actual = scryptSync(password, salt, 64);
  const expected = Buffer.from(encoded, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
const sessionHash = (token: string): string =>
  createHmac('sha256', process.env.SESSION_SECRET!).update(token).digest('hex');
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly db: Database,
    private readonly reflector: Reflector,
  ) {}
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthRequest>();
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.header('x-alrosa-request') !== '1')
      throw new ForbiddenException('Отсутствует защитный заголовок запроса.');
    if (this.reflector.getAllAndOverride<boolean>('public', [context.getHandler(), context.getClass()]))
      return true;
    const token: unknown = req.cookies?.alrosa_session;
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token))
      throw new UnauthorizedException('Войдите в приложение.');
    const session = await this.db.session.findUnique({
      where: { tokenHash: sessionHash(token) },
      include: { user: true },
    });
    if (!session || session.expiresAt < new Date() || !session.user.active)
      throw new UnauthorizedException('Сеанс завершён. Войдите снова.');
    const { id, name, email, role } = session.user;
    req.actor = { id, name, email, role };
    const roles = this.reflector.getAllAndOverride<Role[]>('roles', [
      context.getHandler(),
      context.getClass(),
    ]);
    if (roles && role !== 'ADMIN' && !roles.includes(role))
      throw new ForbiddenException('Недостаточно прав для операции.');
    return true;
  }
}
@Controller('auth')
export class AuthController {
  private readonly attempts = new Map<string, { count: number; until: number }>();
  constructor(private readonly db: Database) {}
  @Public()
  @Post('login')
  async login(
    @Body() body: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Actor> {
    const input = parse(LoginSchema, body);
    const ip = req.ip ?? 'local';
    const now = Date.now();
    if (this.attempts.size > 1000)
      for (const [key, entry] of this.attempts) if (entry.until < now) this.attempts.delete(key);
    const previous = this.attempts.get(ip);
    const entry = previous && previous.until > now ? previous : { count: 0, until: now + 15 * 60_000 };
    if (entry.count >= 15)
      throw new BadRequestException('Слишком много попыток входа. Повторите через 15 минут.');
    entry.count++;
    this.attempts.set(ip, entry);
    const user = await this.db.user.findUnique({ where: { email: input.email } });
    const valid = checkPassword(
      input.password,
      user?.passwordHash ?? '0123456789abcdef0123456789abcdef:' + '00'.repeat(64),
    );
    if (!user || !user.active || !valid) throw new UnauthorizedException('Неверный email или пароль.');
    this.attempts.delete(ip);
    const token = randomBytes(32).toString('hex');
    const expiresAt = new Date(now + 8 * 60 * 60_000);
    await this.db.atomic(async (tx) => {
      await tx.session.deleteMany({ where: { expiresAt: { lt: new Date() } } });
      await tx.session.create({ data: { tokenHash: sessionHash(token), userId: user.id, expiresAt } });
      await audit(tx, user.id, 'LOGIN', user.id, {});
    });
    res.cookie('alrosa_session', token, {
      httpOnly: true,
      sameSite: 'strict',
      secure: process.env.COOKIE_SECURE === 'true',
      expires: expiresAt,
      path: '/api',
    });
    return { id: user.id, email: user.email, name: user.name, role: user.role };
  }
  @Get('me') me(@Req() req: AuthRequest): Actor {
    return req.actor;
  }
  @Post('logout') async logout(
    @Req() req: AuthRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ ok: true }> {
    await this.db.session.deleteMany({
      where: { tokenHash: sessionHash(req.cookies.alrosa_session as string) },
    });
    res.clearCookie('alrosa_session', { path: '/api' });
    return { ok: true };
  }
}

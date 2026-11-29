import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { Prisma } from './generated/prisma/client';
import type { Response } from 'express';
@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger('API');
  catch(error: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    if (error instanceof HttpException) {
      res.status(error.getStatus()).json(error.getResponse());
      return;
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2002') {
        res.status(409).json({ message: 'Такая запись уже существует. Повтор не добавлен.' });
        return;
      }
      if (error.code === 'P2003' || error.code === 'P2025') {
        res.status(400).json({ message: 'Связанная запись не найдена или используется другими данными.' });
        return;
      }
      if (error.code === 'P2034') {
        res.status(409).json({ message: 'Данные изменились параллельно. Повторите операцию.' });
        return;
      }
    }
    this.logger.error(error instanceof Error ? error.stack : String(error));
    res.status(500).json({ message: 'Внутренняя ошибка. Подробности сохранены в журнале сервера.' });
  }
}

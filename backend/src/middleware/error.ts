import { Prisma } from '@prisma/client';
import type { NextFunction, Request, Response } from 'express';
import { unwrapAppError } from '../lib/errors.js';
import { isProd } from '../env.js';

/** Холболт, дараалал, transaction эсвэл query-ийн хугацаа хэтэрсэн. Prisma raw query-д тусдаа кодгүй. */
function isDatabaseBusy(error: Prisma.PrismaClientKnownRequestError): boolean {
  return (
    ['P1001', 'P1002', 'P1008', 'P1017', 'P2024', 'P2028'].includes(error.code) ||
    (error.code === 'P2010' && /timed out/i.test(error.message))
  );
}

/** Express, body-parser-ийн 4xx алдаа (`status` талбартай). Бусад нь null. */
function requestErrorStatus(error: unknown): number | null {
  const status = error instanceof Error && 'status' in error ? Number(error.status) : 0;
  return status >= 400 && status < 500 ? status : null;
}

/** Талбар бүрд нь багтсан ч үржүүлж, нийлүүлсний дараа INTEGER-т багтаагүй тоо. */
function isTooLargeForDatabase(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2020', 'P2033'].includes(error.code)) return true;
  return error instanceof Error && error.name.startsWith('PrismaClient') && /INT4|integer out of range|fit integer/i.test(error.message);
}

export function notFoundHandler(req: Request, res: Response): void {
  res.status(404).json({
    error: { code: 'NOT_FOUND', message: `${req.method} ${req.path} — ийм зам байхгүй.` },
  });
}

export function errorHandler(
  error: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  const appError = unwrapAppError(error);
  if (appError) {
    res.status(appError.status).json({
      error: { code: appError.code, message: appError.message, details: appError.details },
    });
    return;
  }

  const status = requestErrorStatus(error);
  if (status === 413) {
    res.status(413).json({
      error: { code: 'PAYLOAD_TOO_LARGE', message: 'Зураг хэт том байна (дээд тал нь 5MB).' },
    });
    return;
  }
  if (status) {
    // Эвдэрхий JSON, эвдэрхий хаяг, танихгүй шахалт: илгээгчийн алдаа тул серверийн алдаа гэж бүртгэхгүй.
    res.status(status).json({
      error: { code: 'BAD_REQUEST', message: 'Илгээсэн өгөгдөл эвдэрхий байна. Хуудсаа шинэчлээд дахин оролдоно уу.' },
    });
    return;
  }
  if (isTooLargeForDatabase(error)) {
    res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'Тоо хэт их байна. Дүн, тоо ширхэгээ шалгана уу.' } });
    return;
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2025') {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Олдсонгүй.' } });
      return;
    }
    if (error.code === 'P2002') {
      res.status(409).json({
        error: { code: 'CONFLICT', message: 'Давхардсан утга байна.', details: error.meta },
      });
      return;
    }
    if (error.code === 'P2003') {
      res.status(409).json({
        error: { code: 'CONFLICT', message: 'Холбоотой өгөгдөл байгаа тул гүйцэтгэх боломжгүй.' },
      });
      return;
    }
    if (isDatabaseBusy(error)) {
      console.warn('[db] хугацаа хэтэрлээ', error.code);
      res.status(503).json({
        error: {
          code: 'TIMEOUT',
          message: 'Хадгалалт хугацаа хэтэрлээ. Дахин оролдоно уу.',
        },
      });
      return;
    }
  }

  console.error('[error]', error);
  res.status(500).json({
    error: {
      code: 'INTERNAL',
      message: 'Дотоод алдаа гарлаа.',
      details: isProd ? undefined : String(error instanceof Error ? error.stack : error),
    },
  });
}

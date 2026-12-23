import { registerHooks } from "node:module";

/** Next-ийн адил өргөтгөлгүй харьцангуй import-ыг .ts файлаар шийднэ (зөвхөн тестэд). */
registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context);
    } catch (error) {
      if (specifier.startsWith(".") && !/\.[a-z]+$/.test(specifier)) return next(`${specifier}.ts`, context);
      throw error;
    }
  },
});

import { registerHooks } from "node:module";

/** Next-ийн адил өргөтгөлгүй харьцангуй import, `@/` замыг .ts файлаар шийднэ (зөвхөн тестэд). */
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("@/")) return next(new URL(`../../${specifier.slice(2)}.ts`, import.meta.url).href, context);
    try {
      return next(specifier, context);
    } catch (error) {
      if (specifier.startsWith(".") && !/\.[a-z]+$/.test(specifier)) return next(`${specifier}.ts`, context);
      throw error;
    }
  },
});

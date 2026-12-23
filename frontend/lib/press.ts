/**
 * Дарсны дараах хариуны нэг дүрэм (docs/DESIGN.md): дарсан товч тэр дороо түгжигдэж, удвал
 * эргэлдэгчээ гаргаж, анивчихгүй. React-аас хамааралгүй тул тестлэгдэнэ.
 */
export const SHOW_AFTER_MS = 200;
export const MIN_SHOWN_MS = 400;
export const DONE_MS = 1_000;
export const SLOW_AFTER_MS = 5_000;

/** busy — түгжигдсэн, эргэлдэгч гараагүй. waiting — эргэлдэж байна. done — 1 секунд «Хадгаллаа». */
export type PressPhase = "idle" | "busy" | "waiting" | "done";

const isPromise = (value: unknown): value is PromiseLike<unknown> =>
  typeof (value as PromiseLike<unknown> | null)?.then === "function";

export function createPress(listener: (phase: PressPhase) => void) {
  let notify = listener;
  let phase: PressPhase = "idle";
  let timer: ReturnType<typeof setTimeout> | undefined;
  let shownAt = 0;

  const go = (next: PressPhase) => {
    clearTimeout(timer);
    phase = next;
    notify(next);
  };
  const end = (done: boolean) => {
    if (!done) return go("idle");
    go("done");
    timer = setTimeout(() => go("idle"), DONE_MS);
  };
  const settle = (done: boolean) => {
    if (phase !== "waiting") return end(done);
    clearTimeout(timer);
    timer = setTimeout(() => end(done), Math.max(0, MIN_SHOWN_MS - (Date.now() - shownAt)));
  };

  return {
    /** Өмнөх даралт дуусаагүй бол handler-ийг дуудахгүй. Promise<true> ирвэл «Боллоо» гэж хэлнэ. */
    run(handler: () => unknown): PromiseLike<void> | undefined {
      if (phase === "busy" || phase === "waiting") return undefined;
      const result = handler();
      if (!isPromise(result)) return undefined;
      go("busy");
      timer = setTimeout(() => {
        shownAt = Date.now();
        go("waiting");
      }, SHOW_AFTER_MS);
      // Алдааг залгихгүй: handler өөрөө бариагүй бол хөтчийн алдааны бүртгэлд үлдэнэ.
      return result.then(
        (value) => settle(value === true),
        (error) => {
          settle(false);
          throw error;
        },
      );
    },
    /** Товч дэлгэцээс алга болсны дараа төлөв бичихгүй. React хоёр удаа холбож болно. */
    resume(next: (phase: PressPhase) => void): () => void {
      notify = next;
      return () => {
        notify = () => undefined;
      };
    },
  };
}

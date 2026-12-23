import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ["**/*.tsx"],
    ignores: ["components/ui/**"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "JSXOpeningElement[name.name='button']",
          message: "components/ui-ийн Button, IconButton, LinkButton, Pressable хэрэглэнэ: хүлээх төлөв, давхар даралт тэнд шийдэгдсэн.",
        },
        {
          selector: "JSXAttribute[name.name=/^on(Click|Yes|Retry)$/] UnaryExpression[operator='void']",
          message: "Promise-оо буцаана: onClick={save}. void гэвэл товч хүлээхээ мэдэхгүй.",
        },
        {
          selector: "CallExpression[callee.object.name='window'][callee.property.name=/^(confirm|alert|prompt)$/]",
          message: "Хуудсан дээрээ асууна: components/ui-ийн Confirm, AskButton.",
        },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;

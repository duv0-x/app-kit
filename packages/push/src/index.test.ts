import { expect, test } from "vitest";
import { PACKAGE_NAME } from "./index";

test("exports its package name", () => {
  expect(PACKAGE_NAME).toBe("@app-kit/push");
});

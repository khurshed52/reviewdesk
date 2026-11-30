import "dotenv/config";
import { test, expect } from "@playwright/test";
import { encode } from "@auth/core/jwt";
import { randomUUID } from "node:crypto";
import { prisma } from "../../src/lib/prisma";

test("business save updates rows without a second RSC refresh", async ({ page, context }) => {
  const suffix = randomUUID();
  const user = await prisma.user.create({ data: {
    email: `refresh-${suffix}@example.test`, role: "MERCHANT",
    merchant: { create: { name: "Refresh test" } },
  } });
  try {
    const name = "authjs.session-token";
    await context.addCookies([{ name, value: await encode({ token: { sub: user.id },
      secret: process.env.AUTH_SECRET!, salt: name }),
      url: test.info().project.use.baseURL as string, httpOnly: true, sameSite: "Lax" }]);
    for (let i = 0; i < 2; i++) {
      const start = performance.now();
      await page.goto("/businesses");
      await expect(page.getByRole("button", { name: "Add business", exact: true })).toBeVisible();
      console.log(`Businesses navigation ${i + 1}: ${Math.round(performance.now() - start)}ms`);
    }
    await page.getByRole("button", { name: "Add business", exact: true }).click();
    await page.getByLabel("Business Name", { exact: true }).fill(`Refresh ${suffix}`);
    await page.getByLabel("Category", { exact: true }).click();
    await page.getByLabel("Category", { exact: true }).press("ArrowDown");
    await page.getByLabel("Category", { exact: true }).press("Enter");
    await page.waitForLoadState("networkidle");
    const refreshes: string[] = [];
    page.on("request", request => {
      if (request.method() === "GET" && new URL(request.url()).pathname === "/businesses" &&
          request.headers().rsc === "1") refreshes.push(request.url());
    });
    const start = performance.now();
    await page.getByRole("button", { name: "Save business", exact: true }).click();
    await expect(page.getByRole("link", { name: `Refresh ${suffix}`, exact: true })).toBeVisible({ timeout: 30000 });
    await page.waitForLoadState("networkidle");
    console.log(`Business save and updated UI: ${Math.round(performance.now() - start)}ms`);
    expect(refreshes).toEqual([]);
  } finally {
    await context.clearCookies();
    await prisma.user.delete({ where: { id: user.id } });
    await prisma.$disconnect();
  }
});

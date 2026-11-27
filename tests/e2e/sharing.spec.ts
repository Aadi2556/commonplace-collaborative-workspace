import { randomBytes, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import type { PrismaClient } from "@prisma/client";
import { expect, test, type BrowserContext } from "@playwright/test";

const baseURL = "http://localhost:3000";
const sessionCookieName = "authjs.session-token";
let prisma: PrismaClient | null = null;
let documentId = "";
let workspaceId = "";
let createdUserIds: string[] = [];
let ownerSessionToken = "";
let recipientSessionToken = "";
let outsiderSessionToken = "";
let recipientEmail = "";
let initialTitle = "";

test.beforeAll(async () => {
  process.loadEnvFile(resolve(process.cwd(), "packages", "db", ".env"));
  ({ prisma } = await import("@workspace/db"));
  await prisma.$connect();

  const suffix = randomUUID();
  recipientEmail = `e2e-recipient-${suffix}@example.test`;
  initialTitle = `Sharing test ${suffix}`;

  const owner = await prisma.user.create({
    data: { name: "E2E Owner", email: `e2e-owner-${suffix}@example.test` },
  });
  createdUserIds.push(owner.id);
  const recipient = await prisma.user.create({
    data: { name: "E2E Recipient", email: recipientEmail },
  });
  createdUserIds.push(recipient.id);
  const outsider = await prisma.user.create({
    data: { name: "E2E Outsider", email: `e2e-outsider-${suffix}@example.test` },
  });
  createdUserIds.push(outsider.id);

  const workspace = await prisma.workspace.create({
    data: {
      name: `E2E Workspace ${suffix}`,
      ownerId: owner.id,
      members: { create: { userId: owner.id, role: "OWNER" } },
    },
  });
  workspaceId = workspace.id;
  const document = await prisma.document.create({
    data: { workspaceId, title: initialTitle },
  });
  documentId = document.id;

  const expires = new Date(Date.now() + 60 * 60 * 1000);
  const [ownerSession, recipientSession, outsiderSession] = await Promise.all([
    createSession(owner.id, expires),
    createSession(recipient.id, expires),
    createSession(outsider.id, expires),
  ]);
  ownerSessionToken = ownerSession;
  recipientSessionToken = recipientSession;
  outsiderSessionToken = outsiderSession;
});

test.afterAll(async () => {
  if (!prisma) return;
  try {
    if (createdUserIds.length > 0) {
      await prisma.session.deleteMany({
        where: { userId: { in: createdUserIds } },
      });
    }
    if (workspaceId) {
      await prisma.workspace.deleteMany({ where: { id: workspaceId } });
    }
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }
  } finally {
    await prisma.$disconnect();
  }
});

test("sharing roles, rename, and revoked access work across browser sessions", async ({
  browser,
}) => {
  test.setTimeout(60_000);
  if (!documentId) throw new Error("The e2e document fixture was not created.");

  const ownerContext = await createAuthenticatedContext(browser, ownerSessionToken);
  const recipientContext = await createAuthenticatedContext(
    browser,
    recipientSessionToken,
  );
  const outsiderContext = await createAuthenticatedContext(
    browser,
    outsiderSessionToken,
  );
  const ownerPage = await ownerContext.newPage();
  const recipientPage = await recipientContext.newPage();
  const outsiderPage = await outsiderContext.newPage();
  const documentPath = `/workspaces/${workspaceId}/documents/${documentId}`;

  try {
    await ownerPage.goto(documentPath);
    await expect(ownerPage.getByLabel("Document title")).toHaveValue(initialTitle);
    const editor = ownerPage.locator(".tiptap-editor[contenteditable='true']");
    await editor.fill("Locally persisted draft");
    await expect(editor).toContainText("Locally persisted draft");
    await ownerPage.reload();
    await expect(
      ownerPage.locator(".tiptap-editor[contenteditable='true']"),
    ).toContainText("Locally persisted draft");

    await ownerPage.getByLabel("Person's email").fill(recipientEmail);
    await ownerPage.getByLabel("Share role").selectOption("VIEWER");
    await ownerPage.getByRole("button", { name: "Share", exact: true }).click();
    await expect(
      ownerPage.locator(".share-row").getByText("viewer", { exact: false }),
    ).toBeVisible();

    await recipientPage.goto("/");
    await recipientPage.getByRole("link", { name: initialTitle }).click();
    const recipientTitle = recipientPage.getByLabel("Document title");
    await expect(recipientTitle).toHaveAttribute("readonly", "");
    await expect(
      recipientPage.getByRole("button", { name: "Rename" }),
    ).toHaveCount(0);
    const tokenUrl = `${baseURL}/api/realtime-token?documentId=${documentId}`;
    expect((await recipientContext.request.get(tokenUrl)).status()).toBe(200);

    const shareRole = ownerPage.getByLabel("Share role");
    await ownerPage.getByLabel("Person's email").fill(recipientEmail);
    await shareRole.selectOption("EDITOR");
    await expect(shareRole).toHaveValue("EDITOR");
    await ownerPage.getByRole("button", { name: "Share", exact: true }).click();
    if (!prisma) throw new Error("The test database is not initialized.");
    await expect.poll(async () => {
      const updatedShare = await prisma?.documentShare.findFirst({
        where: {
          documentId,
          user: { email: recipientEmail },
        },
        select: { role: true },
      });
      return updatedShare?.role;
    }).toBe("EDITOR");
    await expect(
      ownerPage.locator(".share-row").getByText("editor", { exact: false }),
    ).toBeVisible();
    await recipientPage.reload();
    await expect(recipientTitle).toBeEditable();
    await expect(
      recipientPage.getByRole("button", { name: "Rename" }),
    ).toBeVisible();

    const renamedTitle = `${initialTitle} renamed`;
    await recipientPage.getByLabel("Document title").fill(renamedTitle);
    await recipientPage.getByRole("button", { name: "Rename" }).click();
    await expect(recipientPage).toHaveURL(`${baseURL}/`);
    await expect(
      recipientPage.getByRole("link", { name: renamedTitle }),
    ).toBeVisible();

    await ownerPage.getByRole("button", { name: "Remove", exact: true }).click();
    expect((await recipientContext.request.get(tokenUrl)).status()).toBe(404);
    await recipientPage.goto(documentPath);
    await expect(recipientPage).toHaveURL(`${baseURL}/`);
    await expect(
      recipientPage.getByRole("link", { name: renamedTitle }),
    ).toHaveCount(0);

    await outsiderPage.goto(documentPath);
    await expect(outsiderPage).toHaveURL(`${baseURL}/`);
    expect((await outsiderContext.request.get(tokenUrl)).status()).toBe(404);

    ownerPage.once("dialog", (dialog) => dialog.accept());
    await ownerPage.getByRole("button", { name: "Delete document" }).click();
    await expect(ownerPage).toHaveURL(`${baseURL}/`);
    await expect(
      ownerPage.getByRole("link", { name: initialTitle }),
    ).toHaveCount(0);
  } finally {
    await Promise.all([
      ownerContext.close(),
      recipientContext.close(),
      outsiderContext.close(),
    ]);
  }
});

async function createSession(userId: string, expires: Date): Promise<string> {
  const sessionToken = randomBytes(32).toString("base64url");
  if (!prisma) throw new Error("The test database is not initialized.");
  await prisma.session.create({
    data: { sessionToken, userId, expires },
  });
  return sessionToken;
}

async function createAuthenticatedContext(
  browser: import("@playwright/test").Browser,
  sessionToken: string,
): Promise<BrowserContext> {
  const context = await browser.newContext();
  await context.addCookies([
    {
      name: sessionCookieName,
      value: sessionToken,
      url: baseURL,
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
  return context;
}

import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Server } from "@hocuspocus/server";
import { Database } from "@hocuspocus/extension-database";
import { jwtVerify } from "jose";
import { canEditDocument, canViewDocument } from "@workspace/shared";

// Load DATABASE_URL from packages/db/.env for local development only.
// In production (Railway) the variables come from the platform instead.
const envPath = fileURLToPath(
  new URL("../../../packages/db/.env", import.meta.url),
);
if (existsSync(envPath)) {
  process.loadEnvFile(envPath);
}

// Imported after the env file is loaded so Prisma sees DATABASE_URL.
const { prisma } = await import("@workspace/db");

const tokenSecret = process.env.REALTIME_TOKEN_SECRET;
if (!tokenSecret) {
  throw new Error("REALTIME_TOKEN_SECRET must be set for the realtime server.");
}
const tokenSecretBytes = new TextEncoder().encode(tokenSecret);

// Railway provides PORT; locally we fall back to 1234.
const port = Number(process.env.PORT ?? 1234);

type RealtimeContext = { userId: string };

async function getDocumentAccess(documentId: string, userId: string) {
  const document = await prisma.document.findUnique({
    where: { id: documentId },
    select: {
      workspace: {
        select: {
          members: {
            where: { userId },
            select: { role: true },
          },
        },
      },
      shares: {
        where: { userId },
        select: { role: true },
      },
    },
  });
  if (!document) return null;

  const workspaceRole = document.workspace.members[0]?.role;
  const documentRole = document.shares[0]?.role;
  return {
    canView: canViewDocument(workspaceRole, documentRole),
    canEdit: canEditDocument(workspaceRole, documentRole),
  };
}

const server = new Server<RealtimeContext>({
  port,
  // Wait 2s after the last edit before saving, and never wait longer than 10s.
  debounce: 2000,
  maxDebounce: 10000,
  extensions: [
    new Database({
      async fetch({ documentName }) {
        const doc = await prisma.document.findUnique({
          where: { id: documentName },
          select: { yjsState: true },
        });
        console.log(
          `fetch ${documentName}: ${doc?.yjsState ? "found saved state" : "no saved state"}`,
        );
        return doc?.yjsState ?? null;
      },
      async store({ documentName, state }) {
        await prisma.document.update({
          where: { id: documentName },
          data: { yjsState: new Uint8Array(state) },
        });
        console.log(`stored ${documentName} (${state.length} bytes)`);
      },
    }),
  ],
  async onAuthenticate({ token, documentName, connectionConfig, context }) {
    const { payload } = await jwtVerify(token, tokenSecretBytes, {
      algorithms: ["HS256"],
      issuer: "commonplace-web",
      audience: "commonplace-realtime",
    });
    if (typeof payload.sub !== "string" || payload.documentId !== documentName) {
      throw new Error("Invalid realtime credentials.");
    }

    const access = await getDocumentAccess(documentName, payload.sub);
    if (!access?.canView) {
      throw new Error("You do not have access to this document.");
    }
    context.userId = payload.sub;
    connectionConfig.readOnly = !access.canEdit;
  },
  async beforeHandleMessage({ documentName, context, connection }) {
    const access = await getDocumentAccess(documentName, context.userId);
    if (!access?.canView) {
      throw new Error("Document access was revoked.");
    }
    connection.readOnly = !access.canEdit;
  },
  async onConnect({ documentName }) {
    console.log(`client connected to ${documentName}`);
  },
  async onDisconnect({ documentName }) {
    console.log(`client disconnected from ${documentName}`);
  },
});

server.listen();
"use server";

import { auth } from "@/auth";
import { prisma } from "@workspace/db";
import {
  canEditDocument,
  canEditWorkspace,
  CreateDocumentSchema,
  CreateWorkspaceSchema,
  DocumentTitleSchema,
  ShareDocumentSchema,
} from "@workspace/shared";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

async function requireUserId(): Promise<string> {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  return session.user.id;
}

export async function createWorkspace(formData: FormData): Promise<void> {
  const userId = await requireUserId();
  const parsed = CreateWorkspaceSchema.safeParse({
    name: formData.get("name"),
  });
  if (!parsed.success) {
    throw new Error("Workspace name must be between 1 and 80 characters.");
  }

  await prisma.workspace.create({
    data: {
      name: parsed.data.name,
      ownerId: userId,
      members: { create: { userId, role: "OWNER" } },
    },
  });
  revalidatePath("/");
}

export async function createDocument(formData: FormData): Promise<void> {
  const userId = await requireUserId();
  const parsed = CreateDocumentSchema.safeParse({
    workspaceId: formData.get("workspaceId"),
    title: formData.get("title"),
  });
  if (!parsed.success) {
    throw new Error("A valid workspace and document title are required.");
  }

  const membership = await prisma.membership.findUnique({
    where: {
      userId_workspaceId: {
        userId,
        workspaceId: parsed.data.workspaceId,
      },
    },
    select: { role: true },
  });
  if (!membership || !canEditWorkspace(membership.role)) {
    throw new Error("You do not have permission to add documents to this workspace.");
  }

  const document = await prisma.document.create({
    data: {
      workspaceId: parsed.data.workspaceId,
      title: parsed.data.title,
    },
  });
  revalidatePath("/");
  redirect(`/workspaces/${parsed.data.workspaceId}/documents/${document.id}`);
}

export async function renameDocument(formData: FormData): Promise<void> {
  const userId = await requireUserId();
  const documentId = formData.get("documentId");
  const title = formData.get("title");

  if (typeof documentId !== "string") {
    throw new Error("A valid document is required.");
  }
  const parsedTitle = DocumentTitleSchema.safeParse(title);
  if (!parsedTitle.success) {
    throw new Error("Document title must be between 1 and 160 characters.");
  }

  const document = await prisma.document.findUnique({
    where: { id: documentId },
    include: {
      workspace: {
        include: {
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

  if (!document) {
    throw new Error("Document not found.");
  }

  const workspaceRole = document.workspace.members[0]?.role;
  const documentRole = document.shares[0]?.role;
  if (!canEditDocument(workspaceRole, documentRole)) {
    throw new Error("You do not have permission to edit this document.");
  }

  await prisma.document.update({
    where: { id: documentId },
    data: { title: parsedTitle.data },
  });
  revalidatePath(`/workspaces/${document.workspaceId}/documents/${documentId}`);
  revalidatePath("/");
  redirect("/");
}

export async function deleteDocument(formData: FormData): Promise<void> {
  const userId = await requireUserId();
  const documentId = formData.get("documentId");
  if (typeof documentId !== "string" || !documentId) {
    throw new Error("A valid document is required.");
  }

  const document = await prisma.document.findUnique({
    where: { id: documentId },
    select: {
      workspaceId: true,
      workspace: {
        select: {
          members: {
            where: { userId },
            select: { role: true },
          },
        },
      },
    },
  });
  if (!document) {
    throw new Error("Document not found.");
  }

  const workspaceRole = document.workspace.members[0]?.role;
  if (!workspaceRole || !canEditWorkspace(workspaceRole)) {
    throw new Error("Only workspace editors can delete documents.");
  }

  await prisma.document.delete({ where: { id: documentId } });
  revalidatePath("/");
  redirect("/");
}

export async function shareDocument(formData: FormData): Promise<void> {
  const ownerId = await requireUserId();
  const parsed = ShareDocumentSchema.safeParse({
    documentId: formData.get("documentId"),
    email: formData.get("email"),
    role: formData.get("role"),
  });
  if (!parsed.success) {
    throw new Error("A valid email address, document, and role are required.");
  }

  const document = await prisma.document.findFirst({
    where: {
      id: parsed.data.documentId,
      workspace: { members: { some: { userId: ownerId, role: "OWNER" } } },
    },
    select: { id: true, workspaceId: true },
  });
  if (!document) {
    throw new Error("Only a workspace owner can manage document sharing.");
  }

  const sharedUser = await prisma.user.findFirst({
    where: { email: { equals: parsed.data.email, mode: "insensitive" } },
    select: { id: true },
  });
  if (!sharedUser) {
    throw new Error("That person must sign in before you can share a document with them.");
  }
  if (sharedUser.id === ownerId) {
    throw new Error("You already have access to this document.");
  }

  await prisma.documentShare.upsert({
    where: {
      documentId_userId: {
        documentId: document.id,
        userId: sharedUser.id,
      },
    },
    create: {
      documentId: document.id,
      userId: sharedUser.id,
      role: parsed.data.role,
    },
    update: { role: parsed.data.role },
  });
  revalidatePath(`/workspaces/${document.workspaceId}/documents/${document.id}`);
  revalidatePath("/");
}

export async function revokeDocumentShare(formData: FormData): Promise<void> {
  const ownerId = await requireUserId();
  const documentId = formData.get("documentId");
  const shareId = formData.get("shareId");
  if (
    typeof documentId !== "string" ||
    !documentId ||
    typeof shareId !== "string" ||
    !shareId
  ) {
    throw new Error("A valid document share is required.");
  }

  const document = await prisma.document.findFirst({
    where: {
      id: documentId,
      workspace: { members: { some: { userId: ownerId, role: "OWNER" } } },
    },
    select: { id: true, workspaceId: true },
  });
  if (!document) {
    throw new Error("Only a workspace owner can manage document sharing.");
  }

  const deleted = await prisma.documentShare.deleteMany({
    where: { id: shareId, documentId: document.id },
  });
  if (deleted.count === 0) {
    throw new Error("Document share not found.");
  }
  revalidatePath(`/workspaces/${document.workspaceId}/documents/${document.id}`);
  revalidatePath("/");
}

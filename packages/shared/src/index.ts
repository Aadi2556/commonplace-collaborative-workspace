import { z } from "zod";

export const WorkspaceRoleSchema = z.enum(["OWNER", "EDITOR", "VIEWER"]);
export type WorkspaceRole = z.infer<typeof WorkspaceRoleSchema>;

export const DocumentRoleSchema = z.enum(["EDITOR", "VIEWER"]);
export type DocumentRole = z.infer<typeof DocumentRoleSchema>;

export const CreateWorkspaceSchema = z.object({
  name: z.string().trim().min(1).max(80),
});

export const CreateDocumentSchema = z.object({
  workspaceId: z.string().min(1),
  title: z.string().trim().min(1).max(160).default("Untitled document"),
});

export const DocumentTitleSchema = z.string().trim().min(1).max(160);

export const ShareDocumentSchema = z.object({
  documentId: z.string().min(1),
  email: z.string().trim().email().max(254).transform((email) => email.toLowerCase()),
  role: DocumentRoleSchema,
});

export function canEditWorkspace(role: WorkspaceRole): boolean {
  return role === "OWNER" || role === "EDITOR";
}

export function canViewDocument(
  workspaceRole: WorkspaceRole | undefined,
  documentRole: DocumentRole | undefined,
): boolean {
  return workspaceRole !== undefined || documentRole !== undefined;
}

export function canEditDocument(
  workspaceRole: WorkspaceRole | undefined,
  documentRole: DocumentRole | undefined,
): boolean {
  return (
    (workspaceRole !== undefined && canEditWorkspace(workspaceRole)) ||
    documentRole === "EDITOR"
  );
}

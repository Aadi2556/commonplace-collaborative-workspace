import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@workspace/db";
import { canEditDocument, canEditWorkspace, canViewDocument } from "@workspace/shared";
import Editor from "@/components/editor/Editor";
import {
  deleteDocument,
  renameDocument,
  revokeDocumentShare,
  shareDocument,
} from "@/app/workspace-actions";
import DeleteDocumentForm from "@/components/documents/DeleteDocumentForm";

export default async function DocumentPage({
  params,
}: {
  params: Promise<{ workspaceId: string; documentId: string }>;
}) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const { workspaceId, documentId } = await params;
  const document = await prisma.document.findFirst({
    where: {
      id: documentId,
      workspaceId,
    },
    include: {
      workspace: {
        include: {
          members: {
            where: { userId: session.user.id },
            select: { role: true },
          },
        },
      },
      shares: {
        include: {
          user: { select: { name: true, email: true } },
        },
      },
    },
  });

  if (!document) redirect("/");

  const workspaceRole = document.workspace.members[0]?.role;
  const documentRole = document.shares.find(
    (share) => share.userId === session.user.id,
  )?.role;
  const canView = canViewDocument(workspaceRole, documentRole);
  const canEdit = canEditDocument(workspaceRole, documentRole);
  const canDelete = workspaceRole !== undefined && canEditWorkspace(workspaceRole);
  const canManageShares = workspaceRole === "OWNER";

  if (!canView) redirect("/");

  return (
    <main className="shell">
      <header className="topbar">
        <Link className="brand" href="/">Commonplace</Link>
        <Link className="back-link" href="/">Back to workspace</Link>
      </header>

      <section className="content">
        <section className="editor-card">
          <div className="document-heading">
            <h1 className="visually-hidden">{document.title}</h1>
            <form action={renameDocument} className="document-title-form">
              <input type="hidden" name="documentId" value={document.id} />
              <input
                className="title-input"
                name="title"
                aria-label="Document title"
                defaultValue={document.title}
                maxLength={160}
                readOnly={!canEdit}
                required
              />
              {canEdit && <button type="submit">Rename</button>}
            </form>
            {canDelete && (
              <DeleteDocumentForm
                action={deleteDocument}
                documentId={document.id}
                title={document.title}
              />
            )}
          </div>
          {canManageShares && (
            <section className="share-panel">
              <h2>Share document</h2>
              <p className="subtle">
                People must sign in once before you can share with them.
              </p>
              <form action={shareDocument} className="share-form">
                <input type="hidden" name="documentId" value={document.id} />
                <input
                  type="email"
                  name="email"
                  aria-label="Person's email"
                  placeholder="name@example.com"
                  required
                />
                <select name="role" aria-label="Share role" defaultValue="VIEWER">
                  <option value="EDITOR">Editor</option>
                  <option value="VIEWER">Viewer</option>
                </select>
                <button type="submit">Share</button>
              </form>
              <div className="share-list">
                {document.shares
                  .filter((share) => share.userId !== null)
                  .map((share) => (
                    <div className="share-row" key={share.id}>
                      <span>
                        {share.user?.name ?? share.user?.email ?? "Workspace member"}
                        <span className="subtle"> · {share.role.toLowerCase()}</span>
                      </span>
                      <form action={revokeDocumentShare}>
                        <input type="hidden" name="documentId" value={document.id} />
                        <input type="hidden" name="shareId" value={share.id} />
                        <button className="signout" type="submit">Remove</button>
                      </form>
                    </div>
                  ))}
              </div>
            </section>
          )}
          <Editor
            key={`${document.id}:${session.user.id}`}
            documentId={document.id}
            editable={Boolean(canEdit)}
            userId={session.user.id}
            userName={session.user.name ?? session.user.email ?? "Anonymous"}
          />
        </section>
      </section>
    </main>
  );
}
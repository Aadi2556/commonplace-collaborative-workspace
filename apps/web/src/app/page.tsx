import { redirect } from "next/navigation";
import Link from "next/link";
import { auth, signOut } from "@/auth";
import { prisma } from "@workspace/db";
import { canEditWorkspace } from "@workspace/shared";
import { createDocument, createWorkspace } from "./workspace-actions";

export default async function HomePage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const [workspaces, sharedDocuments] = await Promise.all([
    prisma.workspace.findMany({
      where: { members: { some: { userId: session.user.id } } },
      include: {
        documents: { orderBy: { updatedAt: "desc" } },
        members: { where: { userId: session.user.id }, select: { role: true } },
      },
      orderBy: { updatedAt: "desc" },
    }),
    prisma.document.findMany({
      where: {
        shares: { some: { userId: session.user.id } },
        workspace: { members: { none: { userId: session.user.id } } },
      },
      include: {
        workspace: { select: { id: true, name: true } },
        shares: {
          where: { userId: session.user.id },
          select: { role: true },
        },
      },
      orderBy: { updatedAt: "desc" },
    }),
  ]);

  return (
    <main className="shell">
      <header className="topbar">
        <Link className="brand" href="/">Commonplace</Link>
        <div className="row">
          <span className="subtle">{session.user.name ?? session.user.email}</span>
          <form action={async () => {
            "use server";
            await signOut({ redirectTo: "/login" });
          }}>
            <button className="signout" type="submit">Sign out</button>
          </form>
        </div>
      </header>

      <section className="content">
        <h1>Your workspace</h1>
        <p className="intro">A calm place to write and work together.</p>

        {workspaces.length === 0 ? (
          <section className="panel">
            <h2>Create your first workspace</h2>
            <form action={createWorkspace} className="form-row">
              <input aria-label="Workspace name" name="name" maxLength={80} placeholder="e.g. Product team" required />
              <button type="submit">Create workspace</button>
            </form>
          </section>
        ) : (
          <>
            <form action={createWorkspace} className="form-row">
              <input aria-label="Workspace name" name="name" maxLength={80} placeholder="New workspace name" required />
              <button type="submit">Create workspace</button>
            </form>
            {workspaces.map((workspace) => {
              const role = workspace.members[0]?.role ?? "VIEWER";
              return (
                <section className="workspace-card" key={workspace.id}>
                  <div className="row">
                    <h2>{workspace.name}</h2>
                    <span className="subtle">{role.toLowerCase()}</span>
                  </div>
                  <div className="document-list">
                    {workspace.documents.map((document) => (
                      <div className="document-row" key={document.id}>
                        <Link
                          className="document-link"
                          href={`/workspaces/${workspace.id}/documents/${document.id}`}
                        >
                          {document.title}
                        </Link>
                        <span className="subtle">
                          {document.updatedAt.toLocaleDateString()}
                        </span>
                      </div>
                    ))}
                    {workspace.documents.length === 0 && (
                      <p className="subtle">No documents yet.</p>
                    )}
                  </div>
                  {canEditWorkspace(role) && (
                    <form action={createDocument} className="form-row">
                      <input type="hidden" name="workspaceId" value={workspace.id} />
                      <input aria-label={`Document title in ${workspace.name}`} name="title" maxLength={160} placeholder="Document title" required />
                      <button type="submit">Add document</button>
                    </form>
                  )}
                </section>
              );
            })}
          </>
        )}
        {sharedDocuments.length > 0 && (
          <section className="workspace-card">
            <h2>Shared with you</h2>
            <div className="document-list">
              {sharedDocuments.map((document) => (
                <div className="document-row" key={document.id}>
                  <Link
                    className="document-link"
                    href={`/workspaces/${document.workspace.id}/documents/${document.id}`}
                  >
                    {document.title}
                  </Link>
                  <span className="subtle">
                    {document.workspace.name} · {document.shares[0]?.role.toLowerCase()}
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}
      </section>
    </main>
  );
}

import { NextResponse } from "next/server";
import { SignJWT } from "jose";
import { auth } from "@/auth";
import { prisma } from "@workspace/db";
import { canViewDocument } from "@workspace/shared";

export async function GET(request: Request) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const documentId = new URL(request.url).searchParams.get("documentId");
  if (!documentId) {
    return NextResponse.json({ error: "Missing documentId" }, { status: 400 });
  }

  const document = await prisma.document.findUnique({
    where: { id: documentId },
    select: {
      workspace: {
        select: {
          members: {
            where: { userId: session.user.id },
            select: { role: true },
          },
        },
      },
      shares: {
        where: { userId: session.user.id },
        select: { role: true },
      },
    },
  });
  if (
    !document ||
    !canViewDocument(
      document.workspace.members[0]?.role,
      document.shares[0]?.role,
    )
  ) {
    return NextResponse.json({ error: "Document not found" }, { status: 404 });
  }

  const secret = process.env.REALTIME_TOKEN_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "Server misconfigured" }, { status: 500 });
  }

  // Short-lived token tied to one user and one document.
  // Roles are NOT put in the token: the realtime server looks them up itself.
  const token = await new SignJWT({ documentId })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer("commonplace-web")
    .setAudience("commonplace-realtime")
    .setSubject(session.user.id)
    .setIssuedAt()
    .setExpirationTime("2m")
    .sign(new TextEncoder().encode(secret));

  return NextResponse.json({ token });
}